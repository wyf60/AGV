import { Injectable, Logger, Inject, Optional, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Project,
  ProjectStatus,
  Character,
  CharacterAppearance,
  Scene,
  Location,
  SceneAsset,
  Prop,
  PropAsset,
  Episode,
  StoryboardShot,
  AssetStatus,
  CharacterType,
  ChatMessage,
  StoryBible,
  VisualStylePreset,
  AssetLibraryItemType,
  AssetLibraryScope,
  AssetLibrarySource,
} from '../../entities';
import { ProjectService } from '../project/project.service';
import { WsService } from '../ws/ws.service';
import { ModaiService } from '../ai-api/modai.service';
import { LlmService } from '../ai-api/llm.service';
import { FfmpegService } from '../ai-api/ffmpeg.service';
import { FileService } from '../file/file.service';
import { IndexttsService } from '../ai-api/indextts.service';
import { ScreenwriterAgent, SCRIPT_FORMAT_GUIDE } from '../screenwriter-agent/screenwriter.agent';
import type { ParsedEpisode } from '../screenwriter-agent/screenwriter.types';
import { StoryBibleService } from '../screenwriter-agent/story-bible.service';
import { AssetsService } from '../assets/assets.service';
import * as path from 'path';
import * as os from 'os';
import * as fs from 'fs/promises';

export interface PipelineProgress {
  projectId: string;
  currentStage: string;
  stages: PipelineStage[];
}

export interface PipelineStage {
  id: string;
  label: string;
  status: 'done' | 'running' | 'pending' | 'failed';
  detail?: string;
}

const PIPELINE_STAGES: { id: string; label: string }[] = [
  { id: 'bible', label: '编剧老赵·起草创作圣经' },
  { id: 'outline', label: '编剧老赵·规划全剧大纲' },
  { id: 'script', label: '编剧老赵·剧本创作' },
  { id: 'structurize', label: '剧本结构化分析' },
  { id: 'characters', label: '角色提取与分析' },
  { id: 'scenes', label: '场景提取' },
  { id: 'props', label: '道具提取' },
  { id: 'voice', label: '音色自动匹配' },
  { id: 'char-images', label: '角色形象生成' },
  { id: 'scene-images', label: '场景图生成' },
  { id: 'prop-images', label: '道具图生成' },
  { id: 'storyboard', label: '分镜智能拆解' },
  { id: 'shot-images', label: '分镜画面生成' },
  { id: 'video-gen', label: '视频片段生成' },
  { id: 'compose', label: '自动剪辑合成' },
];

// 全景图渲染规范（独立于场景描述，用户在编辑器中可见、可改）
// 关键术语必须严格使用 equirectangular projection / 360-degree / 2:1 aspect ratio，
// 否则 GPT-Image-2 等模型生成的不是真正等距柱状投影，畸变严重。
export const PANORAMA_SPEC = `基于参考图生成 360° 等距柱状投影（equirectangular projection）全景图，2:1 画幅（aspect ratio 2:1）。要求：左右边缘必须无缝衔接（seamless），放入 360° 全景查看器中能正确环绕浏览（wraps correctly when viewed in 360 panorama VR viewer）；光影色调与参考图完全统一，视角连续自然，无鱼眼畸变，无违和边缘，8K 细节，整体协调。`;

@Injectable()
export class AIPipelineService {
  private readonly logger = new Logger(AIPipelineService.name);
  private readonly pipelineState = new Map<string, Map<string, PipelineStage>>();
  private readonly cancelledProjects = new Set<string>();
  private readonly outputDir: string;

  private readonly projectLocks = new Map<string, Promise<any>>();

  private async withProjectLock<T>(projectId: string, label: string, fn: () => Promise<T>): Promise<T> {
    while (this.projectLocks.has(projectId)) {
      this.logger.warn(`[${projectId}] ${label}: waiting for previous operation to finish...`);
      try { await this.projectLocks.get(projectId); } catch {}
    }
    const promise = fn();
    this.projectLocks.set(projectId, promise);
    try {
      return await promise;
    } finally {
      if (this.projectLocks.get(projectId) === promise) {
        this.projectLocks.delete(projectId);
      }
    }
  }

  // Semaphore to limit concurrent image generation (API limit is 5)
  private imageGenRunning = 0;
  private readonly imageGenMax = 3;
  private readonly imageGenQueue: Array<{ resolve: () => void }> = [];

  private async acquireImageSlot(): Promise<void> {
    if (this.imageGenRunning < this.imageGenMax) {
      this.imageGenRunning++;
      return;
    }
    return new Promise((resolve) => {
      this.imageGenQueue.push({ resolve });
    });
  }

  private releaseImageSlot(): void {
    if (this.imageGenQueue.length > 0) {
      const next = this.imageGenQueue.shift()!;
      next.resolve();
    } else {
      this.imageGenRunning--;
    }
  }

  constructor(
    private readonly projectService: ProjectService,
    private readonly wsService: WsService,
    private readonly modai: ModaiService,
    private readonly llm: LlmService,
    private readonly ffmpeg: FfmpegService,
    private readonly fileService: FileService,
    private readonly indextts: IndexttsService,
    private readonly screenwriter: ScreenwriterAgent,
    private readonly bibleService: StoryBibleService,
    private readonly assetsService: AssetsService,
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    @InjectRepository(Character) private characterRepo: Repository<Character>,
    @InjectRepository(CharacterAppearance) private appearanceRepo: Repository<CharacterAppearance>,
    @InjectRepository(Scene) private sceneRepo: Repository<Scene>,
    @InjectRepository(Location) private locationRepo: Repository<Location>,
    @InjectRepository(SceneAsset) private sceneAssetRepo: Repository<SceneAsset>,
    @InjectRepository(Prop) private propRepo: Repository<Prop>,
    @InjectRepository(PropAsset) private propAssetRepo: Repository<PropAsset>,
    @InjectRepository(Episode) private episodeRepo: Repository<Episode>,
    @InjectRepository(StoryboardShot) private shotRepo: Repository<StoryboardShot>,
    @InjectRepository(ChatMessage) private chatRepo: Repository<ChatMessage>,
    @InjectRepository(StoryBible) private bibleRepo: Repository<StoryBible>,
    @InjectRepository(VisualStylePreset) private stylePresetRepo: Repository<VisualStylePreset>,
    @Optional() @Inject(forwardRef(() => 'AgentActionDispatcher')) private agentDispatcher: any,
  ) {
    this.outputDir = path.join(os.tmpdir(), 'aichuangzuo-output');
    fs.mkdir(this.outputDir, { recursive: true }).catch(() => {});
    this.cleanupStaleGeneratingStatus();
  }

  private async resolveVisualStyle(styleId: string): Promise<{ text: string; refImages: string[]; anchorImage: string | null }> {
    if (!styleId?.match(/^[0-9a-f]{8}-/)) return { text: styleId, refImages: [], anchorImage: null };
    const preset = await this.stylePresetRepo.findOne({ where: { id: styleId } });
    if (!preset) return { text: styleId, refImages: [], anchorImage: null };
    const guide = preset.styleGuide as any;
    const userDesc = guide?.userDescription;
    const parts = [preset.name];
    if (userDesc) {
      parts.push(userDesc);
    } else if (preset.description) {
      parts.push(preset.description);
    }
    if (guide?.palette?.length) {
      parts.push(`色板: ${guide.palette.join(', ')}`);
    }
    if (guide?.lightingLanguage) {
      parts.push(`光影: ${guide.lightingLanguage}`);
    }
    if (guide?.materialPreference) {
      parts.push(`材质: ${guide.materialPreference}`);
    }
    if (guide?.cameraStyle) {
      parts.push(`构图: ${guide.cameraStyle}`);
    }
    if (guide?.eraConstraints?.length) {
      parts.push(`时代约束: ${guide.eraConstraints.join(', ')}`);
    }
    if (guide?.referenceKeywords?.length) {
      parts.push(guide.referenceKeywords.join(', '));
    }
    if (guide?.tone) {
      parts.push(`氛围: ${guide.tone}`);
    }
    return {
      text: parts.join(' — '),
      refImages: preset.referenceImageUrls || [],
      anchorImage: (preset as any).anchorImageUrl || null,
    };
  }

  private static readonly STYLE_DISPLAY_NAMES: Record<string, string> = {
    'realistic': '真人实拍', 'anime': '动漫', 'anime-2d': '2D动漫',
    '3d-beautiful': '3D欧美', '3d-realistic': '3D真实', '3d-fantasy': '3D玄幻',
    'cyberpunk': '赛博朋克', 'versatile': '多元风格',
  };

  private async getStyleDisplayName(styleId: string): Promise<string> {
    if (!styleId) return '未设置';
    if (AIPipelineService.STYLE_DISPLAY_NAMES[styleId]) return AIPipelineService.STYLE_DISPLAY_NAMES[styleId];
    if (styleId.match(/^[0-9a-f]{8}-/)) {
      const preset = await this.stylePresetRepo.findOne({ where: { id: styleId } });
      return preset?.name || '自定义风格';
    }
    return styleId;
  }

  private async getIndexttsRefPath(voiceId: string): Promise<string> {
    const voicesDir = path.resolve(__dirname, '../../../data/voices');
    const myVoicesFile = path.join(voicesDir, 'my-voices-indextts.json');
    let voices: any[] = [];
    try {
      const data = await fs.readFile(myVoicesFile, 'utf-8');
      voices = JSON.parse(data);
    } catch {}
    const voice = voices.find((v: any) => v.id === voiceId);
    if (!voice?.refAudioPath) {
      throw new Error(`IndexTTS voice ${voiceId} not found`);
    }
    return voice.refAudioPath;
  }

  private async cleanupStaleGeneratingStatus() {
    try {
      const stale = await this.appearanceRepo.find({ where: { status: AssetStatus.GENERATING } });
      for (const app of stale) {
        const newStatus = app.imageUrl ? AssetStatus.COMPLETED : AssetStatus.PENDING;
        await this.appearanceRepo.update(app.id, { status: newStatus, errorMessage: null });
      }
      if (stale.length > 0) {
        this.logger.log(`Cleaned up ${stale.length} stale 'generating' appearances on startup`);
      }
    } catch (e: any) {
      this.logger.error(`Failed to cleanup stale generating status: ${e.message}`);
    }
  }

  async startFullPipeline(projectId: string, userId: string, opts?: { enhance?: boolean }): Promise<PipelineProgress> {
    this.logger.log(`Starting full pipeline for project ${projectId}${opts?.enhance ? ' [ENHANCE]' : ''}`);

    const stateMap = new Map<string, PipelineStage>();
    PIPELINE_STAGES.forEach((s) => {
      stateMap.set(s.id, { ...s, status: 'pending' });
    });
    this.pipelineState.set(projectId, stateMap);

    this.executePipeline(projectId, userId, opts).catch((err) => {
      if (this.isCancelled(projectId)) {
        this.cancelledProjects.delete(projectId);
        this.logger.log(`[${projectId}] Pipeline stopped (project deleted)`);
        return;
      }
      this.logger.error(`Pipeline failed for ${projectId}:`, err);
      this.wsService.sendNotification(userId, `项目生成失败: ${err.message}`, 'error');
    });

    return this.getProgress(projectId);
  }

  async getProgress(projectId: string): Promise<PipelineProgress> {
    const stateMap = this.pipelineState.get(projectId);

    if (stateMap) {
      const stages = PIPELINE_STAGES.map((s) => stateMap.get(s.id) || { ...s, status: 'pending' as const });
      const runningStage = stages.find((s) => s.status === 'running');
      return {
        projectId,
        currentStage: runningStage?.id || stages.find((s) => s.status === 'pending')?.id || 'done',
        stages,
      };
    }

    const project = await this.projectService.findOne(projectId, true);
    const stages: PipelineStage[] = PIPELINE_STAGES.map((s) => ({
      ...s,
      status: this.inferStageStatus(s.id, project),
    }));

    const runningStage = stages.find((s) => s.status === 'running');
    return {
      projectId,
      currentStage: runningStage?.id || stages.find((s) => s.status === 'pending')?.id || 'done',
      stages,
    };
  }

  cancelPipeline(projectId: string): void {
    this.cancelledProjects.add(projectId);
    this.pipelineState.delete(projectId);
    this.logger.log(`[${projectId}] Pipeline cancelled by user`);
  }

  private isCancelled(projectId: string): boolean {
    return this.cancelledProjects.has(projectId);
  }

  private async checkProjectExists(projectId: string): Promise<boolean> {
    const count = await this.projectRepo.count({ where: { id: projectId } });
    return count > 0;
  }

  private normalizeCharName(name: string): string {
    return name.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, '').replace(/\s+/g, ' ').trim();
  }

  private isForeignKeyError(err: any): boolean {
    return err?.code === '23503' || err?.driverError?.code === '23503';
  }

  private async sendChat(userId: string, projectId: string, role: string, name: string, content: string) {
    await this.chatRepo.save(this.chatRepo.create({ projectId, userId, role, name, content }));
    this.wsService.sendAIChatMessage(userId, {
      projectId,
      role,
      name,
      content,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * 模拟打字机效果推送固定文案：把预设文案按字符拆成 delta 推送，
   * 让前端看到逐字出现的效果。完成后保存到数据库。
   */
  private async sendChatTyping(userId: string, projectId: string, role: string, name: string, content: string) {
    const messageId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const chunkSize = 4;
    for (let i = 0; i < content.length; i += chunkSize) {
      const delta = content.slice(i, i + chunkSize);
      const done = i + chunkSize >= content.length;
      this.wsService.sendAIChatDelta(userId, {
        projectId, messageId, role, name, delta, done,
      });
      if (!done) {
        await new Promise(r => setTimeout(r, 30));
      }
    }
    await this.chatRepo.save(this.chatRepo.create({ projectId, userId, role, name, content }));
  }

  /**
   * 流式推送 LLM 生成的聊天消息：逐 chunk 通过 WebSocket 推送到前端。
   * 节流策略：每 80ms 或累积 20 字推一次 delta。
   */
  private async sendChatStream(
    userId: string,
    projectId: string,
    role: string,
    name: string,
    chatFn: (onChunk: (delta: string) => void) => Promise<string>,
  ): Promise<string> {
    const messageId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let pendingDelta = '';
    let lastFlush = Date.now();

    const flush = (done: boolean) => {
      if (pendingDelta || done) {
        this.wsService.sendAIChatDelta(userId, {
          projectId,
          messageId,
          role,
          name,
          delta: pendingDelta,
          done,
        });
        pendingDelta = '';
        lastFlush = Date.now();
      }
    };

    const onChunk = (delta: string) => {
      pendingDelta += delta;
      const now = Date.now();
      if (pendingDelta.length >= 20 || now - lastFlush >= 80) {
        flush(false);
      }
    };

    const fullContent = await chatFn(onChunk);
    flush(true);
    await this.chatRepo.save(this.chatRepo.create({ projectId, userId, role, name, content: fullContent }));
    return fullContent;
  }

  // ======================== 通用阶段运行器 ========================

  private static readonly STAGE_THINKING: Record<string, { role: string; name: string; text: string }> = {
    bible: { role: '编剧', name: '编剧老赵', text: '正在构思创作圣经……世界观、人物小传、铁律' },
    outline: { role: '编剧', name: '编剧老赵', text: '正在规划分集大纲……' },
    script: { role: '编剧', name: '编剧老赵', text: '正在扩写剧本……' },
    structurize: { role: '编剧', name: '编剧老赵', text: '正在做语义级结构化分析……' },
    characters: { role: '美术', name: '视觉总监陈墨', text: '正在分析角色，生成视觉描述……' },
    scenes: { role: '美术', name: '视觉总监陈墨', text: '正在分析场景，生成环境描述……' },
    props: { role: '美术', name: '视觉总监陈墨', text: '正在提取道具，生成道具描述……' },
    voice: { role: '导演', name: '导演James', text: '正在匹配音色……' },
    'char-images': { role: '美术', name: '视觉总监陈墨', text: '正在生成角色形象……' },
    'scene-images': { role: '美术', name: '视觉总监陈墨', text: '正在生成场景图……' },
    'prop-images': { role: '美术', name: '视觉总监陈墨', text: '正在生成道具图……' },
    storyboard: { role: '导演', name: '导演James', text: '正在拆分镜头……' },
    'shot-images': { role: '美术', name: '视觉总监陈墨', text: '正在生成分镜画面……' },
    'video-gen': { role: '导演', name: '导演James', text: '正在生成视频片段……' },
    compose: { role: '导演', name: '导演James', text: '正在合成最终视频……' },
  };

  private async runStageHelper(
    projectId: string, userId: string, stageId: string, stageIndex: number, totalStages: number,
    fn: () => Promise<string | void>, soft = false,
  ) {
    if (this.isCancelled(projectId)) {
      throw new Error('PIPELINE_CANCELLED');
    }

    this.updateStageState(projectId, stageId, 'running');
    this.wsService.sendPipelineProgress(userId, { projectId, stage: stageId, stageIndex, totalStages, status: 'running' });

    // 推送"正在思考"占位消息（带闪烁光标）
    const thinking = AIPipelineService.STAGE_THINKING[stageId];
    const thinkingMsgId = thinking
      ? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      : null;
    if (thinking && thinkingMsgId) {
      this.wsService.sendAIChatDelta(userId, {
        projectId, messageId: thinkingMsgId,
        role: thinking.role, name: thinking.name,
        delta: thinking.text, done: false,
      });
    }

    try {
      const detail = await fn();

      // 完成"思考"消息
      if (thinking && thinkingMsgId) {
        const resultText = typeof detail === 'string' ? ` ${detail}` : ' 完成';
        this.wsService.sendAIChatDelta(userId, {
          projectId, messageId: thinkingMsgId,
          role: thinking.role, name: thinking.name,
          delta: resultText, done: true,
        });
      }

      this.updateStageState(projectId, stageId, 'done', typeof detail === 'string' ? detail : undefined);
      this.wsService.sendPipelineProgress(userId, { projectId, stage: stageId, stageIndex, totalStages, status: 'done', detail: typeof detail === 'string' ? detail : undefined });
    } catch (err) {
      // 标记"思考"消息完成（失败）
      if (thinking && thinkingMsgId) {
        this.wsService.sendAIChatDelta(userId, {
          projectId, messageId: thinkingMsgId,
          role: thinking.role, name: thinking.name,
          delta: soft ? ' 跳过' : ' 失败', done: true,
        });
      }

      if (soft) {
        this.logger.warn(`[${projectId}] Stage ${stageId} failed (non-blocking): ${err.message}`);
        this.updateStageState(projectId, stageId, 'done', '跳过（AI不可用）');
        this.wsService.sendPipelineProgress(userId, { projectId, stage: stageId, stageIndex, totalStages, status: 'done', detail: '跳过（AI不可用）' });
      } else {
        this.updateStageState(projectId, stageId, 'failed', err.message);
        this.wsService.sendPipelineProgress(userId, { projectId, stage: stageId, stageIndex, totalStages, status: 'failed', detail: err.message });
        throw err;
      }
    }
  }

  // ======================== Step 1: 剧本解析（上传时自动触发） ========================

  private async executePipeline(projectId: string, userId: string, opts?: { enhance?: boolean }): Promise<void> {
    await new Promise(resolve => setTimeout(resolve, 300));

    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });

    const hasUploadedScript = !!(project.originalScript && project.originalScript.trim().length >= 500);
    const hasIntake = !!project.intakeAnalysis;
    const hasUserIdea = !!(project.userPrompt || project.rawUserDescription || project.name);

    if (hasUploadedScript) {
      await this.runUploadedScriptPipeline(projectId, userId, opts?.enhance);
    } else if (hasIntake || hasUserIdea) {
      await this.runAIGenerationPipeline(projectId, userId);
    } else {
      await this.runLegacyPipeline(projectId, userId);
    }

    this.wsService.sendPipelineComplete(userId, projectId);
    setTimeout(() => this.pipelineState.delete(projectId), 60_000);
  }

  /**
   * 流程 A：用户上传了完整剧本。
   * 整份原文 = 1 集，老赵做"语义级结构化提取"（含多个场景），不重写剧本。
   * 预期总耗时：15-60 秒
   */
  private async runUploadedScriptPipeline(projectId: string, userId: string, enhance?: boolean): Promise<void> {
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const scriptLen = project.originalScript?.length || 0;
    const totalStages = 1;
    let idx = 0;

    // 根据剧本字数自动推算时长（竖屏 ~250字/分钟，横屏 ~170字/分钟）
    if (scriptLen > 0 && (!project.contentDef?.avgEpisodeDurationSec || project.episodeDuration === 'auto')) {
      const isPortrait = project.aspectRatio === '9:16';
      const charsPerMin = isPortrait ? 250 : 170;
      const epCount = project.contentDef?.episodeCount || project.episodeCount || 1;
      const totalDurSec = Math.round((scriptLen / charsPerMin) * 60);
      const avgEpDurSec = Math.round(totalDurSec / epCount);
      const cd = project.contentDef || {} as any;
      await this.projectRepo.update(projectId, {
        contentDef: { ...cd, totalDurationSec: totalDurSec, avgEpisodeDurationSec: avgEpDurSec },
      });
      this.logger.log(`[${projectId}] Auto-estimated duration: ${totalDurSec}s total, ${avgEpDurSec}s/ep (${scriptLen} chars, ${charsPerMin} chars/min)`);
    }

    if (enhance) {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `收到剧本（${scriptLen} 字）。你选了「专业增强解析」，我会在解析的同时按影视规范补充环境描写、情绪标注、镜头语言和音效提示。`);
    } else {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `收到剧本（${scriptLen} 字）。我按剧本格式给你做语义级解析——识别场景头、人物、动作、台词、旁白、画面指令、字幕标签等所有元素。`);
    }

    await this.runStageHelper(projectId, userId, 'script', idx++, totalStages,
      () => this.createSingleEpisodeFromScript(projectId, enhance));

    await this.projectRepo.update(projectId, { status: ProjectStatus.SCRIPT_READY });

    if (enhance) {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `剧本增强解析完成（${scriptLen}字）。AI 补充的内容已用标记区分，你可以查看和修改。满意后点击「确认剧本」进入结构化分析。`);
    } else {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `剧本已入库（${scriptLen}字）。你先看看内容对不对，有什么要改的随时跟我说，满意后点击「确认剧本」，我再做结构化分析和角色/场景/道具提取。`);
    }
  }

  /**
   * 流程 B：AI 生成模式（用户只给了想法，没有完整剧本）
   *
   * 按集数分流：
   *   - 1 集：一次 Sonnet 调用直出（Bible + 剧本合一），5-8 秒
   *   - 2-5 集：Bible(Opus) → 并发扩写(Sonnet)，15-25 秒
   *   - 6+ 集：Bible(Opus) → Outline(Sonnet) → 并发扩写(Sonnet)，20-40 秒
   */
  private async runAIGenerationPipeline(projectId: string, userId: string): Promise<void> {
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const epCount = project.contentDef?.episodeCount || project.episodeCount || 1;

    this.logger.log(`[${projectId}] AI Generation Pipeline: ${epCount} episode(s)`);

    if (epCount <= 1) {
      await this.runSingleEpisodeFastPipeline(projectId, userId, project);
    } else {
      await this.runMultiEpisodePipeline(projectId, userId, project, epCount);
    }
  }

  /**
   * 1 集快速模式：
   *   Step 1: Bible（Sonnet，纯 JSON，~10s）
   *   Step 2: 剧本（Sonnet 流式输出，用户实时在聊天栏看到逐字出现）
   *   ─── 停下来等用户确认 ───
   *   confirmScript() 触发：结构化 + 深度摘要 → 角色/场景/道具增强
   */
  private async runSingleEpisodeFastPipeline(projectId: string, userId: string, project: Project): Promise<void> {
    const totalStages = 2;
    let idx = 0;

    const rawSource = project.originalScript || project.rawUserDescription || project.userPrompt || project.name;
    const epDurSec = project.contentDef?.avgEpisodeDurationSec || 60;
    const targetWords = Math.max(300, Math.min(2500, Math.round(epDurSec * 4)));

    // ── Step 1: Bible（快速 JSON） ──
    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      '单集项目——先快速起草创作圣经。');

    await this.runStageHelper(projectId, userId, 'bible', idx++, totalStages, async () => {
      await this.bibleService.generateForProject(projectId, { force: true });
      const bible = await this.bibleService.findByProject(projectId);
      if (!bible) throw new Error('Bible 生成失败');
      const chars = (bible.characters || []).map(c => `${c.name}（${c.logline}）`).join('、');
      return `创作圣经 v${bible.version} 就位 | ${chars}`;
    });

    // 推送圣经摘要
    const bible = await this.bibleService.findByProject(projectId);
    if (bible) {
      const chars = (bible.characters || []).map(c => `${c.name}（${c.logline}）`).join('、');
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `【创作圣经 v${bible.version}】\nLogline：${bible.logline || '（未设定）'}\n调性：${bible.tone || '（未设定）'}\n角色：${chars || '（未设定）'}`);
    }

    // ── Step 2: 剧本（流式输出到聊天栏） ──
    await this.runStageHelper(projectId, userId, 'script', idx++, totalStages, async () => {
      const loaded = bible ? this.bibleService.toLoadedBible(bible) : null;
      const bibleContext = loaded
        ? `创作圣经：\nLogline：${loaded.logline}\n基调：${loaded.tone}\n铁律：${(loaded.forbidden || []).join('；')}\n角色：${loaded.characters.map(c => `${c.name}(${c.role}): ${c.interior || c.exterior || c.logline}`).join('\n')}`
        : '';

      const scriptPrompt = `你是编剧老赵。为项目「${project.name}」写一集完整剧本。

${bibleContext}

用户想法：${rawSource}

目标字数：约 ${targetWords} 字

${SCRIPT_FORMAT_GUIDE}

直接输出剧本正文，不要标题行、不要解释。`;

      const scriptMaxTokens = Math.min(8192, Math.ceil(targetWords * 4 + 1000));
      const scriptText = await this.sendChatStream(
        userId, projectId, '编剧', '编剧老赵',
        (onChunk) => this.llm.chatStream('screenwriter', [
          { role: 'user', content: scriptPrompt },
        ], onChunk, { temperature: 0.8, maxTokens: scriptMaxTokens }),
      );

      // 落库
      await this.episodeRepo.delete({ projectId });
      await this.episodeRepo.save(this.episodeRepo.create({
        projectId,
        number: 1,
        title: project.name || '第一集',
        scriptContent: scriptText,
        status: AssetStatus.PENDING,
      }));

      const summary = loaded ? {
        protagonists: loaded.characters
          .filter(c => c.role === 'protagonist')
          .map(c => c.name).join('、') || loaded.characters[0]?.name || '',
        storyType: loaded.themes?.[0] || '',
        synopsis: loaded.logline || '',
        background: loaded.worldview?.timeAndSpace || '',
        setting: (loaded.worldview?.keyLocations || []).map(l => l.name).join('、'),
      } : {};

      await this.projectRepo.update(projectId, {
        originalScript: scriptText,
        scriptSummary: summary,
        status: ProjectStatus.SCRIPT_READY,
      });

      return `剧本完成（${scriptText.length}字）`;
    });

    // 剧本生成后停下来，等用户确认
    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      `初稿写好了，你先看看。有什么要改的随时跟我说，满意后点击「确认剧本」，我再做结构化分析和角色/场景/道具提取。`);
  }

  /**
   * 多集模式（2+ 集）：Bible → (Outline if 6+) → 并发扩写
   */
  private async runMultiEpisodePipeline(projectId: string, userId: string, project: Project, epCount: number): Promise<void> {
    const needOutline = epCount >= 6;
    const totalStages = needOutline ? 3 : 2;
    let idx = 0;

    // ── Bible ──
    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      `${epCount} 集项目——先立创作圣经，再${needOutline ? '规划大纲并' : ''}并发扩写。`);
    await this.runStageHelper(projectId, userId, 'bible', idx++, totalStages,
      () => this.generateStoryBible(projectId));

    const bible = await this.bibleService.findByProject(projectId);
    if (bible) {
      const chars = (bible.characters || []).map(c => `${c.name}（${c.logline}）`).join('、');
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `【创作圣经 v${bible.version}】\nLogline：${bible.logline || '（未设定）'}\n角色：${chars || '（未设定）'}`);
    }

    // ── Outline（6+ 集才单独生成，2-5 集在 Bible 阶段已一起生成） ──
    if (needOutline) {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        '圣经就位。规划分集大纲——每集的因果与悬念衔接。');
      await this.runStageHelper(projectId, userId, 'outline', idx++, totalStages,
        () => this.generateStoryOutline(projectId));
    }

    // ── 并发扩写剧本 ──
    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      `开始并发扩写 ${epCount} 集剧本——每 3 集一批并行出稿。`);
    await this.runStageHelper(projectId, userId, 'script', idx++, totalStages,
      () => this.generateScriptConcurrent(projectId, epCount));

    const scriptProject = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const rawScript = scriptProject.originalScript || '';

    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      `${epCount} 集剧本初稿写好了（${rawScript.length}字），你先看看。有什么要改的随时跟我说，满意后点击「确认剧本」，我再做结构化分析和角色/场景/道具提取。`);
  }

  /**
   * 流程 C：老项目兼容（无 intake、无足够剧本——多半是历史遗留）
   * 走最朴素的 script → structurize → 增强，靠 generateScript 内部的兜底逻辑。
   */
  private async runLegacyPipeline(projectId: string, userId: string): Promise<void> {
    const totalStages = 1;
    let idx = 0;

    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      '开始剧本编写——我先立圣经、拟大纲，然后逐集扩写。');
    await this.runStageHelper(projectId, userId, 'script', idx++, totalStages,
      () => this.generateScript(projectId));

    const scriptProjectC = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const rawScriptC = scriptProjectC.originalScript || '';
    const episodeCountC = await this.episodeRepo.count({ where: { projectId } });
    await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
      `剧本写好了（${rawScriptC.length}字，${episodeCountC}集），你先看看。满意后点击「确认剧本」，我再做结构化分析。`);
  }

  // ──────────── 确认剧本：用户满意后触发结构化 + 提取 + 增强 ────────────

  async confirmScript(projectId: string, userId: string): Promise<void> {
    return this.withProjectLock(projectId, 'confirmScript', () => this._confirmScriptInner(projectId, userId));
  }

  private async _confirmScriptInner(projectId: string, userId: string): Promise<void> {
    try {
      this.initStageState(projectId);

      const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });
      for (const ep of episodes) {
        if (ep.scriptContent) {
          ep.originalScriptContent = ep.scriptContent;
          ep.structuredContent = undefined as any;
          await this.episodeRepo.save(ep);
        }
      }

      const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
      const rawScript = episodes.map(e => e.scriptContent || '').join('\n\n---\n\n') || project.originalScript || '';
      await this.projectRepo.update(projectId, { originalScript: rawScript });

      const totalStages = 3;
      let idx = 0;

      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        '收到！剧本已确认，开始结构化分析……');

      const [, deepSummary] = await Promise.all([
        this.runStageHelper(projectId, userId, 'structurize', idx++, totalStages,
          () => this.structurizeEpisodes(projectId, userId)),
        this.screenwriter.generateDeepSummary(rawScript, { projectName: project.name }),
      ]);

      if (deepSummary) {
        const existingSummary = (await this.projectRepo.findOneOrFail({ where: { id: projectId } })).scriptSummary as any || {};
        await this.projectRepo.update(projectId, {
          scriptSummary: { ...existingSummary, ...Object.fromEntries(Object.entries(deepSummary).filter(([, v]) => v)) } as any,
        });
      }

      await this.sendChatTyping(userId, projectId, '导演', '导演James',
        '结构化完成，开始增强角色、场景、道具描述……');

      await Promise.all([
        this.runStageHelper(projectId, userId, 'characters', idx++, totalStages,
          () => this.enhanceCharacters(projectId), true),
        this.runStageHelper(projectId, userId, 'scenes', idx, totalStages,
          () => this.enhanceScenes(projectId), true),
        this.runStageHelper(projectId, userId, 'props', idx, totalStages,
          () => this.enhanceProps(projectId), true),
      ]);

      const finalChars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
      const finalScenes = await this.sceneRepo.find({ where: { projectId } });

      // P2-1: 完整性校验 — 主角必须有描述，每个角色至少 1 个有 description 的 appearance
      const warnings: string[] = [];
      for (const ch of finalChars) {
        const validApps = (ch.appearances || []).filter(a => a.description);
        if (validApps.length === 0) {
          warnings.push(`角色「${ch.name}」没有任何有描述的形象`);
        }
        if (ch.type === CharacterType.PROTAGONIST && !ch.description) {
          warnings.push(`主角「${ch.name}」缺少角色描述`);
        }
      }
      if (warnings.length > 0) {
        this.logger.warn(`[${projectId}] Post-enhance validation warnings: ${warnings.join('; ')}`);
        await this.sendChatTyping(userId, projectId, '导演', '导演James',
          `注意：${warnings.slice(0, 5).join('；')}${warnings.length > 5 ? `…等共 ${warnings.length} 个问题` : ''}。可在资产面板手动补充或重新提取。`);
      }

      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `分析完成！${finalChars.length}个角色、${finalScenes.length}个场景已提取。可以点击"下一步"进入形象生成。`);

      this.wsService.sendScriptUpdated(userId, projectId);
      this.wsService.sendPipelineComplete(userId, projectId);
      setTimeout(() => this.pipelineState.delete(projectId), 60_000);
    } catch (err: any) {
      if (this.isCancelled(projectId)) {
        this.cancelledProjects.delete(projectId);
        this.logger.log(`[${projectId}] confirmScript stopped (project deleted)`);
        return;
      }
      this.logger.error(`[${projectId}] confirmScript failed:`, err);
      this.wsService.sendNotification(userId, `结构化分析失败: ${err.message}`, 'error');
    }
  }

  // ──────────── 上传剧本：整份当 1 集落库（不调 LLM） ────────────
  /**
   * 用户上传完整剧本时，把整份原文存为 1 条 Episode 记录。
   *
   * 设计决策（用户拍板）：
   *   - "分集"暂时不考虑——整份剧本视为 1 集
   *   - 本步骤完全不调 LLM，毫秒级完成
   *   - 后续 structurize 阶段由老赵 parseScript 把里面的多个场景结构化出来
   */
  private async createSingleEpisodeFromScript(projectId: string, enhance?: boolean): Promise<string> {
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    if (!project.originalScript) {
      throw new Error('项目没有上传的原始剧本');
    }

    await this.episodeRepo.delete({ projectId });

    if (enhance) {
      // 增强模式：LLM 解析 + 补充环境/情绪/镜头/音效
      const parsed = await this.screenwriter.parseScript(project.originalScript, {
        projectName: project.name,
        enhance: true,
      });
      const structured = this.parsedToStructured(parsed, true);
      const enhancedText = this.serializeStructuredToText(structured);

      await this.episodeRepo.save(this.episodeRepo.create({
        projectId,
        number: 1,
        title: project.name || '上传剧本',
        scriptContent: enhancedText,
        originalScriptContent: project.originalScript,
        structuredContent: structured,
        status: AssetStatus.PENDING,
      }));

      await this.projectRepo.update(projectId, { originalScript: enhancedText });

      this.logger.log(`[${projectId}] createSingleEpisodeFromScript [ENHANCE]: ${project.originalScript.length} → ${enhancedText.length} chars`);
      return `剧本增强解析完成（${enhancedText.length} 字，原文 ${project.originalScript.length} 字）`;
    }

    await this.episodeRepo.save(this.episodeRepo.create({
      projectId,
      number: 1,
      title: project.name || '上传剧本',
      scriptContent: project.originalScript,
      originalScriptContent: project.originalScript,
      status: AssetStatus.PENDING,
    }));

    this.logger.log(`[${projectId}] createSingleEpisodeFromScript: 1 episode from ${project.originalScript.length} chars`);
    return `剧本就位（${project.originalScript.length} 字）`;
  }

  // ──────────── Bible 起草 ────────────
  private async generateStoryBible(projectId: string): Promise<string> {
    const bible = await this.bibleService.generateForProject(projectId, { force: true });
    return `Bible v${bible.version} 就位：${bible.characters?.length || 0} 个角色小传、${bible.relationships?.length || 0} 条关系、${bible.themes?.length || 0} 个主题、${bible.forbidden?.length || 0} 条创作铁律。`;
  }

  // ──────────── Outline 规划 ────────────
  /**
   * Outline 已在 bibleService.generateForProject 内一并生成。
   * 这里单独作为 stage 只是"宣告完成"——确实重写时调下面的 reanalyze 接口。
   */
  private async generateStoryOutline(projectId: string): Promise<string> {
    const bible = await this.bibleService.findByProject(projectId);
    if (!bible) {
      throw new Error('Bible 尚未生成，无法规划大纲');
    }
    const outline = bible.storyOutline || [];
    if (outline.length === 0) {
      // 兜底：单独再生成一次大纲
      const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
      const drafted = this.bibleService.toLoadedBible(bible);
      const epCount = project.contentDef?.episodeCount || project.episodeCount || 1;
      const fresh = await this.screenwriter.draftFullOutline({
        projectName: project.name,
        bible: drafted,
        episodeCount: epCount,
        episodeDurationSec: project.contentDef?.avgEpisodeDurationSec ?? undefined,
        rawSourceSummary: project.originalScript || project.rawUserDescription || undefined,
      });
      await this.bibleService.patch(projectId, { storyOutline: fresh } as any);
      return `${fresh.length} 集大纲就位（兜底重生成）`;
    }
    return `${outline.length} 集大纲就位`;
  }

  // ======================== Step 2: 形象生成（用户手动触发） ========================

  async executeStep2Assets(projectId: string, userId: string): Promise<void> {
    try {
      this.initStageState(projectId);
      const totalStages = 4;

      await this.sendChatTyping(userId, projectId, '导演', '导演James', '开始为角色分配音色');
      await this.runStageHelper(projectId, userId, 'voice', 0, totalStages, () => this.matchVoices(projectId), true);

      await this.sendChatTyping(userId, projectId, '美术', '视觉总监陈墨', '开始生成角色形象、场景图、道具图，我会确保所有视觉元素的风格一致性。');
      await Promise.all([
        this.runStageHelper(projectId, userId, 'char-images', 1, totalStages, () => this.generateCharacterImages(projectId), true),
        this.runStageHelper(projectId, userId, 'scene-images', 2, totalStages, () => this.generateSceneImages(projectId), true),
        this.runStageHelper(projectId, userId, 'prop-images', 3, totalStages, () => this.generatePropImages(projectId), true),
      ]);

      await this.sendChatTyping(userId, projectId, '美术', '视觉总监陈墨', '所有视觉素材生成完成！我会进一步分析跨资产一致性，如有问题会及时告知。请确认后进入分镜阶段。');
      await this.projectService.updateStatus(projectId, ProjectStatus.ASSETS_READY);
      this.wsService.sendPipelineComplete(userId, projectId);
      setTimeout(() => this.pipelineState.delete(projectId), 60_000);
    } catch (err: any) {
      if (this.isCancelled(projectId)) {
        this.cancelledProjects.delete(projectId);
        this.logger.log(`[${projectId}] executeStep2Assets stopped (project deleted)`);
        return;
      }
      this.logger.error(`[${projectId}] executeStep2Assets failed:`, err);
      this.wsService.sendNotification(userId, `形象生成失败: ${err.message}`, 'error');
    }
  }

  // ======================== Step 3: 分镜拆解（用户手动触发） ========================

  async executeStep3Storyboard(projectId: string, userId: string): Promise<void> {
    try {
      this.initStageState(projectId);
      const totalStages = 2;

      await this.sendChatTyping(userId, projectId, '导演', '导演James', '开始分镜拆解，根据剧本自动规划镜头语言');
      await this.runStageHelper(projectId, userId, 'storyboard', 0, totalStages, () => this.generateStoryboards(projectId));

      await this.sendChatTyping(userId, projectId, '导演', '导演James', '分镜拆解完成，开始生成分镜画面');
      await this.runStageHelper(projectId, userId, 'shot-images', 1, totalStages, () => this.generateShotImages(projectId, userId), true);

      await this.sendChatTyping(userId, projectId, '美术', '视觉总监陈墨', '分镜画面已全部生成！请确认后进入视频合成。');
      await this.projectService.updateStatus(projectId, ProjectStatus.STORYBOARD_READY);
      this.wsService.sendPipelineComplete(userId, projectId);
      setTimeout(() => this.pipelineState.delete(projectId), 60_000);
    } catch (err: any) {
      if (this.isCancelled(projectId)) {
        this.cancelledProjects.delete(projectId);
        this.logger.log(`[${projectId}] executeStep3Storyboard stopped (project deleted)`);
        return;
      }
      this.logger.error(`[${projectId}] executeStep3Storyboard failed:`, err);
      this.wsService.sendNotification(userId, `分镜拆解失败: ${err.message}`, 'error');
    }
  }

  // ======================== Step 4: 视频生成（用户手动触发） ========================

  async executeStep4Videos(projectId: string, userId: string): Promise<void> {
    try {
      this.initStageState(projectId);
      const totalStages = 2;

      await this.sendChatTyping(userId, projectId, '导演', '导演James', '开始视频片段生成与合成');
      await this.runStageHelper(projectId, userId, 'video-gen', 0, totalStages, () => this.generateShotVideos(projectId));
      await this.runStageHelper(projectId, userId, 'compose', 1, totalStages, () => this.composeVideos(projectId));

      await this.sendChatTyping(userId, projectId, '导演', '导演James', '全部视频合成完毕！项目创作完成');
      await this.projectService.updateStatus(projectId, ProjectStatus.COMPLETED);
      this.wsService.sendPipelineComplete(userId, projectId);
      this.wsService.sendNotification(userId, '项目生成完成！所有视频已就绪', 'success');
      setTimeout(() => this.pipelineState.delete(projectId), 60_000);
    } catch (err: any) {
      if (this.isCancelled(projectId)) {
        this.cancelledProjects.delete(projectId);
        this.logger.log(`[${projectId}] executeStep4Videos stopped (project deleted)`);
        return;
      }
      this.logger.error(`[${projectId}] executeStep4Videos failed:`, err);
      this.wsService.sendNotification(userId, `视频生成失败: ${err.message}`, 'error');
    }
  }

  // ─── 工具：structuredContent → 带编号文本 ─────────────────
  private structuredToNumberedText(structuredContent: any): string {
    if (!structuredContent?.blocks?.length) return '';
    const lines: string[] = [];
    for (const block of structuredContent.blocks) {
      const sNum = block.sceneNumber ? `S${String(block.sceneNumber).padStart(2, '0')}` : '';
      const cNum = block.cutNumber ? `-C${String(block.cutNumber).padStart(2, '0')}` : '';
      const tag = sNum ? `[${sNum}${cNum}]` : '';

      switch (block.type) {
        case 'scene':
          lines.push(`\n${tag} ${block.location || ''}${block.time ? ` · ${block.time}` : ''}${block.setting ? ` · ${block.setting}` : ''}`);
          break;
        case 'environment':
          lines.push(`  环境：${block.content}`);
          break;
        case 'action':
          lines.push(`${tag} ${block.content}`);
          break;
        case 'camera':
          lines.push(`${tag} 【镜头】${block.content}`);
          break;
        case 'dialogue':
          if (block.character === '旁白') {
            lines.push(`旁白 ${block.content}`);
          } else {
            lines.push(`${block.character || ''}${block.emotion ? `（${block.emotion}）` : ''}：${block.content}`);
          }
          break;
        case 'narration':
          lines.push(`旁白 ${block.content}`);
          break;
        case 'thought':
          lines.push(`（${block.character ? `${block.character}心想：` : ''}${block.content}）`);
          break;
        case 'sfx':
          lines.push(`♪ ${block.content}`);
          break;
        case 'transition':
          lines.push(`——${block.content}——`);
          break;
        default:
          if (block.content) lines.push(block.content);
          break;
      }
    }
    return lines.join('\n');
  }

  // ─── 工具：带编号文本 → 重建 structuredContent ──────────
  private normalizeAndRebuildStructured(text: string): { blocks: any[] } {
    const lines = text.split('\n');
    const blocks: any[] = [];
    let sceneIdx = 0;
    let cutIdx = 0;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      // 场景头：[S01] 或 [S数字] 开头
      const sceneMatch = line.match(/^\[S\d+\]\s*(.+)$/);
      if (sceneMatch) {
        sceneIdx++;
        cutIdx = 0;
        const rest = sceneMatch[1];
        const parts = rest.split(/\s*[·•]\s*/);
        blocks.push({
          type: 'scene',
          content: rest,
          location: parts[0] || rest,
          time: parts[1] || undefined,
          setting: parts[2] || undefined,
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 带镜头编号的行：[S01-C01] 开头
      const cutMatch = line.match(/^\[S\d+-C\d+\]\s*(.+)$/);
      if (cutMatch) {
        cutIdx++;
        const content = cutMatch[1];
        if (content.startsWith('【镜头】')) {
          blocks.push({
            type: 'camera',
            content: content.replace('【镜头】', '').trim(),
            sceneNumber: sceneIdx,
            cutNumber: cutIdx,
          });
        } else {
          blocks.push({
            type: 'action',
            content,
            sceneNumber: sceneIdx,
            cutNumber: cutIdx,
          });
        }
        continue;
      }

      // 环境描写
      if (line.startsWith('环境：') || line.startsWith('环境:')) {
        blocks.push({
          type: 'environment',
          content: line.replace(/^环境[：:]/, '').trim(),
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 音效
      if (line.startsWith('♪')) {
        blocks.push({
          type: 'sfx',
          content: line.replace(/^♪\s*/, ''),
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 镜头指令（无编号）
      if (line.startsWith('【镜头】')) {
        cutIdx++;
        blocks.push({
          type: 'camera',
          content: line.replace('【镜头】', '').trim(),
          sceneNumber: sceneIdx,
          cutNumber: cutIdx,
        });
        continue;
      }

      // 旁白
      if (line.startsWith('旁白')) {
        const content = line.replace(/^旁白\s*/, '');
        blocks.push({
          type: 'dialogue',
          character: '旁白',
          content,
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 内心独白：（角色心想：内容）
      const thoughtMatch = line.match(/^（(.+?)(?:心想|内心)[：:](.+?)）$/);
      if (thoughtMatch) {
        blocks.push({
          type: 'thought',
          character: thoughtMatch[1],
          content: thoughtMatch[2],
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 转场
      if (line.match(/^——.+——$/)) {
        blocks.push({
          type: 'transition',
          content: line.replace(/^——|——$/g, ''),
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 对白：角色名（情绪）：内容 或 角色名：内容
      const dialogueMatch = line.match(/^([^\s：:（(]{1,10})(?:（([^）]+)）)?[：:](.+)$/);
      if (dialogueMatch) {
        blocks.push({
          type: 'dialogue',
          character: dialogueMatch[1],
          emotion: dialogueMatch[2] || undefined,
          content: dialogueMatch[3],
          sceneNumber: sceneIdx,
        });
        continue;
      }

      // 动作描写：△ 开头
      if (line.startsWith('△')) {
        cutIdx++;
        blocks.push({
          type: 'action',
          content: line.replace(/^△\s*/, ''),
          sceneNumber: sceneIdx,
          cutNumber: cutIdx,
        });
        continue;
      }

      // 兜底：当作动作/描述
      if (line.length > 0) {
        blocks.push({
          type: 'action',
          content: line,
          sceneNumber: sceneIdx,
        });
      }
    }

    return { blocks };
  }

  async handleUserChat(projectId: string, userId: string, message: string, stage?: string): Promise<{ reply: string; pendingActions?: any[] }> {
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });

    const scriptForPrompt = episodes.map(e => {
      if ((e.structuredContent as any)?.blocks?.length) {
        return this.structuredToNumberedText(e.structuredContent);
      }
      return e.scriptContent || '';
    }).join('\n\n---\n\n').slice(0, 8000) || '（尚未生成剧本）';

    const characters = await this.characterRepo.find({ where: { projectId } });
    const scenes = await this.sceneRepo.find({ where: { projectId } });
    const props = await this.propRepo.find({ where: { projectId } });
    const charInfo = characters.map(c => `${c.name}(${c.type}): ${c.description || ''}`).join('\n');
    const sceneInfo = scenes.map(s => `${s.name}: ${s.description || ''}`).join('\n');
    const propInfo = props.map(p => `${p.name}(${p.category}): ${p.description || ''}`).join('\n');

    const bible = await this.bibleRepo.findOne({ where: { projectId } });
    const bibleContext = bible
      ? `创作圣经：\nLogline：${bible.logline || ''}\n调性：${bible.tone || ''}\n主题：${(bible.themes || []).join('、')}\n世界观：${bible.worldview?.timeAndSpace || ''}`
      : '';

    const chatHistory = await this.chatRepo.find({
      where: { projectId },
      order: { createdAt: 'DESC' },
      take: 6,
    });
    const historyContext = chatHistory.reverse()
      .map(c => `[${c.name}]：${c.content?.slice(0, 200)}`)
      .join('\n');

    const context = `当前项目「${project.name}」的信息：
${bibleContext}

当前完整剧本（截取）：
${scriptForPrompt}

角色：${charInfo || '暂无'}
场景：${sceneInfo || '暂无'}
道具：${propInfo || '暂无'}

最近对话：
${historyContext || '（无）'}`;

    await this.sendChat(userId, projectId, 'user', '用户', message);

    const isArtStage = stage === 'step2' || stage === 'assets' || project.currentStep >= 2;
    const isStoryboardStage = stage === 'step3' || stage === 'storyboard' || project.currentStep >= 3;

    type RoleConfig = { role: 'screenwriter' | 'director' | 'artist'; displayRole: string; displayName: string };
    let roleConfig: RoleConfig;
    if (isStoryboardStage) {
      roleConfig = { role: 'director', displayRole: '导演', displayName: '导演James' };
    } else if (isArtStage) {
      roleConfig = { role: 'artist', displayRole: '美术', displayName: '视觉总监陈墨' };
    } else {
      roleConfig = { role: 'screenwriter', displayRole: '编剧', displayName: '编剧老赵' };
    }

    const wantsAction = /改|修|调|加|删|换|增|减|重写|优化|补充|更新|去掉|添加|生成|重新|帮我|执行/.test(message);

    if (wantsAction && this.agentDispatcher) {
      try {
        return await this.handleUserChatWithTools(projectId, userId, message, context, roleConfig);
      } catch (err) {
        this.logger.warn(`Function Calling failed, falling back to regular chat: ${(err as Error).message}`);
      }
    }

    let chatPrompt: string;
    if (isArtStage) {
      chatPrompt = `${context}\n\n用户说：${message}\n\n你是视觉总监陈墨，央美毕业、好莱坞视效背景。你负责整个项目的视觉一致性。\n\n回复要求（200字以内）：\n- 如果用户问角色/场景/道具的视觉问题：从美术角度给出专业建议\n- 如果用户对生成的图不满意：分析问题（构图/色调/风格/细节），给出调整方向\n- 如果用户问关于视觉风格/配色/光影的问题：展现你的专业深度\n- 如果涉及道具与角色的关联、场景一致性：解释当前关联机制，提出优化建议\n- 说话风格：专业、有艺术家气质、观点明确`;
    } else if (isStoryboardStage) {
      chatPrompt = `${context}\n\n用户说：${message}\n\n你是导演James，好莱坞科班出身，擅长镜头语言和叙事节奏。\n\n回复要求（200字以内）：\n- 从导演角度给出专业建议\n- 说话风格：精准、有影像思维`;
    } else {
      chatPrompt = `${context}\n\n用户说：${message}\n\n你是编剧老赵，从业30年的资深编剧，擅长故事结构、人物弧光和戏剧冲突。你有自己的审美和判断，不会一味迎合。\n\n回复要求（200字以内）：\n- 如果用户在闲聊或问剧本相关问题：用你的专业积累给出有见地的回答\n- 如果用户在征求意见：给出你的真实判断，指出你觉得好的地方和你担心的地方\n- 说话风格：直接、有料、偶尔幽默，像一个靠谱的老搭档而不是客服`;
    }

    const reply = await this.sendChatStream(
      userId, projectId, roleConfig.displayRole, roleConfig.displayName,
      (onChunk) => this.llm.chatStream(roleConfig.role, [
        { role: 'user', content: chatPrompt },
      ], onChunk, { maxTokens: 800, temperature: 0.7 }),
    );

    return { reply };
  }

  private async handleUserChatWithTools(
    projectId: string,
    userId: string,
    message: string,
    context: string,
    roleConfig: { role: 'screenwriter' | 'director' | 'artist'; displayRole: string; displayName: string },
  ): Promise<{ reply: string; pendingActions?: any[] }> {
    const { getToolsForRole, toolsToPromptFormat } = await import('./agent-tools.js');
    const tools = getToolsForRole(roleConfig.role);
    const toolsDescription = toolsToPromptFormat(tools);

    const personaMap: Record<string, string> = {
      screenwriter: '你是编剧老赵，从业30年的资深编剧。',
      artist: '你是视觉总监陈墨，央美毕业、好莱坞视效背景。',
      director: '你是导演James，好莱坞科班出身。',
    };

    const systemPrompt = `${personaMap[roleConfig.role]}

${context}

你有以下工具可以使用来帮助用户执行操作。当用户的请求需要执行具体操作时，在回复中使用 <tool_call> 标签调用工具。
你可以在一条回复中调用多个工具。

可用工具：
${toolsDescription}

调用格式（严格遵守）：
<tool_call>
{"name": "工具名", "arguments": {"参数名": "值"}}
</tool_call>

回复规则：
1. 先用自然语言简要说明你要做什么（100字以内）
2. 然后使用 tool_call 标签调用相应工具
3. 如果用户只是聊天/提问而不需要执行操作，直接回复即可，不要调用工具
4. 对于涉及删除、修改剧本等高风险操作，先确认用户意图再调用`;

    const fullPrompt = `${systemPrompt}\n\n---\n用户说：${message}`;
    const reply = await this.sendChatStream(
      userId, projectId, roleConfig.displayRole, roleConfig.displayName,
      (onChunk) => this.llm.chatStream(roleConfig.role, [
        { role: 'user', content: fullPrompt },
      ], onChunk, { maxTokens: 1200, temperature: 0.5 }),
    );

    const toolCallRegex = /<tool_call>\s*(\{[\s\S]*?\})\s*<\/tool_call>/g;
    const toolCalls: Array<{ name: string; arguments: Record<string, any> }> = [];
    let match: RegExpExecArray | null;

    while ((match = toolCallRegex.exec(reply)) !== null) {
      try {
        const parsed = JSON.parse(match[1]);
        if (parsed.name) {
          toolCalls.push({ name: parsed.name, arguments: parsed.arguments || {} });
        }
      } catch {
        this.logger.warn(`Failed to parse tool_call: ${match[1]}`);
      }
    }

    if (toolCalls.length === 0) {
      return { reply };
    }

    const pendingActions: any[] = await this.agentDispatcher.createPendingActions(
      projectId, userId, toolCalls, reply,
    );

    const autoApproved = pendingActions.filter((a: any) => a.status === 'approved');
    for (const action of autoApproved) {
      try {
        await this.agentDispatcher.executeAction(action.id);
      } catch (err) {
        this.logger.error(`Auto-execute failed for action ${action.id}: ${(err as Error).message}`);
      }
    }

    const pending = pendingActions.filter((a: any) => a.status === 'pending');
    const executed = pendingActions.filter((a: any) => a.status === 'executed' || a.status === 'approved');

    return {
      reply,
      pendingActions: [
        ...pending.map((a: any) => ({
          id: a.id,
          toolName: a.toolName,
          parameters: a.parameters,
          riskLevel: a.riskLevel,
          description: a.description,
          status: 'pending',
        })),
        ...executed.map((a: any) => ({
          id: a.id,
          toolName: a.toolName,
          parameters: a.parameters,
          riskLevel: a.riskLevel,
          description: a.description,
          status: 'executed',
        })),
      ],
    };
  }

  async executeApprovedAction(projectId: string, userId: string, actionId: string): Promise<any> {
    if (!this.agentDispatcher) throw new Error('AgentActionDispatcher not available');
    return this.agentDispatcher.executeAction(actionId);
  }

  async rejectAction(projectId: string, userId: string, actionId: string): Promise<void> {
    if (!this.agentDispatcher) throw new Error('AgentActionDispatcher not available');
    return this.agentDispatcher.rejectAction(actionId);
  }

  /**
   * 用户点击「确认修改」按钮后触发：从最近的老赵消息里提取修改方案，执行修改。
   */
  async confirmRevision(projectId: string, userId: string): Promise<void> {
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });

    const numberedScript = episodes.map(e => {
      if ((e.structuredContent as any)?.blocks?.length) {
        return this.structuredToNumberedText(e.structuredContent);
      }
      return e.scriptContent || '';
    }).join('\n\n---\n\n');

    if (numberedScript.length < 30) {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵', '当前还没有剧本内容，没法修改。');
      return;
    }

    const recentChats = await this.chatRepo.find({
      where: { projectId },
      order: { createdAt: 'DESC' },
      take: 5,
    });
    const revisionMsg = recentChats.find(c => c.role === '编剧' && c.content?.includes('需要我现在修改剧本吗'));
    if (!revisionMsg) {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵', '没有找到待确认的修改方案，你先跟我聊聊想改什么。');
      return;
    }

    const planMatch = revisionMsg.content.match(/(.+?)需要我现在修改剧本吗/s);
    const plan = planMatch ? planMatch[1].trim() : '';

    this.reviseScriptInBackground(projectId, userId, plan, numberedScript, episodes);
  }

  /**
   * 后台修改剧本：老赵输出修改后的完整剧本（带编号），自动重建 structuredContent。
   */
  private async reviseScriptInBackground(
    projectId: string, userId: string, userRequest: string,
    currentScript: string, episodes: Episode[],
  ): Promise<void> {
    try {
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵', '正在修改剧本……');

      const revisePrompt = `你是编剧老赵。以下是当前完整剧本（带场景/镜头编号）：

${currentScript}

用户的修改意见：${userRequest}

请根据修改意见，输出修改后的完整剧本。
要求：
- 只输出剧本正文，不要任何解释、说明、标题
- 输出完整剧本，不要省略未修改的部分
- 必须保留 [S01] [S01-C01] 等编号标记格式
- 如果新增了场景或镜头，按顺序给新编号；如果删除了，后续编号顺延
- 每个场景头用 [S编号] 开头，场景内的动作/镜头用 [S编号-C编号] 开头

${SCRIPT_FORMAT_GUIDE}`;

      const maxTokens = Math.min(16384, Math.max(2000, Math.ceil(currentScript.length * 3)));
      const revisedScript = await this.llm.chat(
        'screenwriter',
        [{ role: 'user', content: revisePrompt }],
        { maxTokens, temperature: 0.7 },
      );

      const cleaned = revisedScript.trim();
      if (cleaned.length < 50) {
        this.logger.warn(`[${projectId}] Revised script too short (${cleaned.length}), ignoring`);
        return;
      }

      // 更新 episode：重建 structuredContent
      if (episodes.length > 0) {
        const ep = episodes[0];
        ep.originalScriptContent = ep.originalScriptContent || ep.scriptContent;
        ep.scriptContent = cleaned;
        ep.structuredContent = this.normalizeAndRebuildStructured(cleaned) as any;
        await this.episodeRepo.save(ep);
      }

      // 更新 project
      await this.projectRepo.update(projectId, { originalScript: cleaned });

      // 通知前端刷新
      this.wsService.sendScriptUpdated(userId, projectId);

      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `剧本已修改完成（${cleaned.length}字），右边的内容已同步更新。`);

      this.logger.log(`[${projectId}] Script revised via chat (${cleaned.length} chars)`);
    } catch (err: any) {
      this.logger.error(`[${projectId}] Script revision failed: ${err.message}`);
      await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
        `抱歉，修改剧本时出了点问题：${err.message}。你可以再试一次。`);
    }
  }

  async getChatHistory(projectId: string) {
    return this.chatRepo.find({
      where: { projectId },
      order: { createdAt: 'ASC' },
      take: 200,
    });
  }

  async formatEpisodeScript(projectId: string, episodeId: string) {
    const episode = await this.episodeRepo.findOneOrFail({ where: { id: episodeId, projectId } });
    if (!episode.scriptContent) {
      return { success: false, message: '该集暂无剧本内容' };
    }

    const characters = await this.characterRepo.find({ where: { projectId } });
    const charNames = characters.map(c => c.name);

    const formatted = await this.llm.formatScriptDialogues(episode.scriptContent, charNames);

    episode.originalScriptContent = episode.originalScriptContent || episode.scriptContent;
    episode.scriptContent = formatted;
    await this.episodeRepo.save(episode);

    return { success: true, scriptContent: formatted, originalScriptContent: episode.originalScriptContent };
  }

  async reparseUploadedScript(projectId: string) {
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    if (!project.originalScript) {
      return { success: false, message: '该项目没有上传的原始剧本' };
    }

    // 新设计：整份剧本当 1 集落库（不再做规则分集）
    // 后续 structurize 阶段由老赵把里面的多个场景识别出来
    await this.createSingleEpisodeFromScript(projectId);

    this.logger.log(`[${projectId}] Re-parsed uploaded script into single episode (multi-scene handled by Lao Zhao)`);
    return { success: true, episodeCount: 1 };
  }

  async formatAllEpisodeScripts(projectId: string) {
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });
    const characters = await this.characterRepo.find({ where: { projectId } });
    const charNames = characters.map(c => c.name);

    const results: { episodeId: string; success: boolean }[] = [];

    for (const episode of episodes) {
      if (!episode.scriptContent) {
        results.push({ episodeId: episode.id, success: false });
        continue;
      }
      try {
        const formatted = await this.llm.formatScriptDialogues(episode.scriptContent, charNames);
        episode.originalScriptContent = episode.originalScriptContent || episode.scriptContent;
        episode.scriptContent = formatted;
        await this.episodeRepo.save(episode);
        results.push({ episodeId: episode.id, success: true });
      } catch (err) {
        this.logger.error(`Format episode ${episode.id} failed: ${err.message}`);
        results.push({ episodeId: episode.id, success: false });
      }
    }

    return { success: true, results };
  }

  private initStageState(projectId: string) {
    const stateMap = new Map<string, PipelineStage>();
    PIPELINE_STAGES.forEach((s) => {
      stateMap.set(s.id, { ...s, status: 'pending' });
    });
    this.pipelineState.set(projectId, stateMap);
  }

  private updateStageState(projectId: string, stageId: string, status: PipelineStage['status'], detail?: string) {
    const stateMap = this.pipelineState.get(projectId);
    if (!stateMap) return;
    const stage = stateMap.get(stageId);
    if (stage) {
      stage.status = status;
      if (detail) stage.detail = detail;
    }
  }

  // ==================== Step 1: 剧本生成 ====================

  /**
   * 剧本环节的主入口。
   *
   * 流程：
   *   有 Bible（已起草） → 基于 Bible+大纲逐集扩写/分配
   *   无 Bible → 不应到这里——pipeline 在此之前已经先跑了 bible 阶段
   *
   * 任何情况下都要让老赵（编剧专业 LLM）真正参与，不再有"规则瞬间完成"的旁路。
   */
  private async generateScript(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating script...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const epCount = project.contentDef?.episodeCount || project.episodeCount || 1;
    const bible = await this.bibleService.findByProject(projectId);

    // 兜底：如果 pipeline 顺序不对（直接调到 script），先把 Bible 补上
    if (!bible) {
      this.logger.warn(`[${projectId}] generateScript called without bible, generating now...`);
      await this.bibleService.generateForProject(projectId, { force: true });
    }

    const freshBible = await this.bibleService.findByProject(projectId);
    if (!freshBible) {
      throw new Error('老赵未能为本项目起草圣经');
    }

    // 1 集且无 outline → 直接用 writeFullScriptDirect 快速出稿
    if (epCount <= 1 && (!freshBible.storyOutline || freshBible.storyOutline.length === 0)) {
      this.logger.log(`[${projectId}] Single episode, no outline -> using writeFullScriptDirect`);
      const rawSource = project.originalScript || project.rawUserDescription || project.userPrompt || project.name;
      const epDurSec = project.contentDef?.avgEpisodeDurationSec || 60;
      const targetWords = Math.max(300, Math.min(2500, Math.round(epDurSec * 4)));

      const result = await this.screenwriter.writeFullScriptDirect({
        projectName: project.name,
        rawSource,
        hasOriginalScript: !!project.originalScript,
        intakeAnalysis: project.intakeAnalysis,
        contentDef: project.contentDef,
        targetWordCount: targetWords,
      });

      await this.episodeRepo.delete({ projectId });
      await this.episodeRepo.save(this.episodeRepo.create({
        projectId,
        number: 1,
        title: project.name || '第一集',
        scriptContent: result.script,
        status: AssetStatus.PENDING,
      }));

      await this.projectRepo.update(projectId, {
        originalScript: result.script,
        status: ProjectStatus.SCRIPT_READY,
      });

      return `1 集剧本快速出稿完成（${result.script.length}字）`;
    }

    // 多集但没有 outline → 先补生成 outline
    if (!freshBible.storyOutline || freshBible.storyOutline.length === 0) {
      this.logger.warn(`[${projectId}] No outline, generating now...`);
      const loaded = this.bibleService.toLoadedBible(freshBible);
      const fresh = await this.screenwriter.draftFullOutline({
        projectName: project.name,
        bible: loaded,
        episodeCount: epCount,
        episodeDurationSec: project.contentDef?.avgEpisodeDurationSec ?? undefined,
        rawSourceSummary: project.originalScript || project.rawUserDescription || undefined,
      });
      await this.bibleService.patch(projectId, { storyOutline: fresh } as any);
      const updatedBible = await this.bibleService.findByProject(projectId);
      if (!updatedBible || !updatedBible.storyOutline || updatedBible.storyOutline.length === 0) {
        throw new Error('老赵未能生成大纲');
      }
      return this.generateScriptFromBible(project, updatedBible);
    }

    return this.generateScriptFromBible(project, freshBible);
  }

  /**
   * 新版剧本生成：老赵基于 Bible + 全剧大纲逐集扩写。
   *
   * 关键差别：
   *   - 每一集都是老赵在该集大纲（key_beats / opening_hook / ending_hook）指导下写的
   *   - 老赵知道前后集的钩子，能写出真正的因果与悬念衔接
   *   - 严格遵守 Bible 的 forbidden 铁律和人物小传
   *   - 如果用户有原始素材，老赵会"参照原素材但按 Bible 重组"
   */
  private async generateScriptFromBible(project: Project, bible: any): Promise<string> {
    const projectId = project.id;
    const loaded = this.bibleService.toLoadedBible(bible);
    const outline = bible.storyOutline;
    const epCount = outline.length;

    // 计算每集目标字数（根据时长粗略推算：1 分钟 ≈ 250 字）
    const epDurSec = project.contentDef?.avgEpisodeDurationSec || 60;
    const targetWords = Math.max(300, Math.min(2500, Math.round(epDurSec * 4)));

    // 如果用户上传了 originalScript，按集分配对应段落作为参考素材
    const referenceByEp = new Map<number, string>();
    if (project.originalScript) {
      const parsed = this.parseEpisodes(project.originalScript, epCount);
      for (const p of parsed) {
        referenceByEp.set(p.number, p.content);
      }
    }

    // 清理旧 episode（确保从 Bible 重生时干净）
    const existing = await this.episodeRepo.find({ where: { projectId } });
    if (existing.length > 0) {
      await this.episodeRepo.delete({ projectId });
      this.logger.log(`[${projectId}] Cleared ${existing.length} old episodes for fresh bible-based generation`);
    }

    // 逐集老赵扩写
    const generatedTitles: string[] = [];
    for (const epOutline of outline) {
      this.logger.log(`[${projectId}] Writing episode ${epOutline.number}: ${epOutline.title}`);

      let scriptText: string;
      try {
        scriptText = await this.screenwriter.writeEpisode({
          projectName: project.name,
          bible: loaded,
          fullOutline: outline,
          episodeNumber: epOutline.number,
          originalContentForEpisode: referenceByEp.get(epOutline.number),
          targetWordCount: targetWords,
        });
      } catch (err: any) {
        this.logger.warn(`[${projectId}] Ep ${epOutline.number} write failed: ${err.message}, using fallback`);
        // 兜底：用大纲的 keyBeats 拼一个最简版剧本骨架
        scriptText = this.buildFallbackEpisode(epOutline);
      }

      await this.episodeRepo.save(this.episodeRepo.create({
        projectId,
        number: epOutline.number,
        title: epOutline.title,
        scriptContent: scriptText,
        status: AssetStatus.PENDING,
      }));
      generatedTitles.push(epOutline.title);
    }

    // 把生成的所有集合并成完整 originalScript（用于后续兜底/搜索/调试）
    const fullScript = await this.assembleFullScript(projectId);
    const summary = {
      protagonists: (loaded.characters || [])
        .filter((c: any) => c.role === 'protagonist')
        .map((c: any) => c.name)
        .join('、') || (loaded.characters[0]?.name || ''),
      storyType: loaded.themes?.[0] || '',
      synopsis: loaded.logline || '',
      background: loaded.worldview?.timeAndSpace || '',
      setting: (loaded.worldview?.keyLocations || []).map((l: any) => l.name).join('、'),
    };

    await this.projectRepo.update(projectId, {
      originalScript: fullScript,
      scriptSummary: summary,
      status: ProjectStatus.SCRIPT_READY,
    });

    return `${epCount} 集剧本由老赵基于创作圣经 v${bible.version} 扩写完成。`;
  }

  /**
   * 并发扩写：每 BATCH_SIZE 集一批并行调 LLM，显著降低总耗时。
   */
  private async generateScriptConcurrent(projectId: string, epCount: number): Promise<string> {
    this.logger.log(`[${projectId}] generateScriptConcurrent: ${epCount} episodes`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const bible = await this.bibleService.findByProject(projectId);

    if (!bible || !bible.storyOutline || bible.storyOutline.length === 0) {
      this.logger.warn(`[${projectId}] No bible/outline for concurrent gen, falling back to serial`);
      return this.generateScript(projectId);
    }

    const loaded = this.bibleService.toLoadedBible(bible);
    const outline = bible.storyOutline;
    const epDurSec = project.contentDef?.avgEpisodeDurationSec || 60;
    const targetWords = Math.max(300, Math.min(2500, Math.round(epDurSec * 4)));

    const referenceByEp = new Map<number, string>();
    if (project.originalScript) {
      const parsed = this.parseEpisodes(project.originalScript, outline.length);
      for (const p of parsed) referenceByEp.set(p.number, p.content);
    }

    await this.episodeRepo.delete({ projectId });

    const BATCH_SIZE = 3;
    for (let batchStart = 0; batchStart < outline.length; batchStart += BATCH_SIZE) {
      const batch = outline.slice(batchStart, batchStart + BATCH_SIZE);
      this.logger.log(`[${projectId}] Concurrent batch: ep ${batch[0].number}-${batch[batch.length - 1].number}`);

      const results = await Promise.all(
        batch.map(async (epOutline) => {
          try {
            const scriptText = await this.screenwriter.writeEpisode({
              projectName: project.name,
              bible: loaded,
              fullOutline: outline,
              episodeNumber: epOutline.number,
              originalContentForEpisode: referenceByEp.get(epOutline.number),
              targetWordCount: targetWords,
            });
            return { epOutline, scriptText };
          } catch (err: any) {
            this.logger.warn(`[${projectId}] Ep ${epOutline.number} concurrent write failed: ${err.message}`);
            return { epOutline, scriptText: this.buildFallbackEpisode(epOutline) };
          }
        }),
      );

      for (const { epOutline, scriptText } of results) {
        await this.episodeRepo.save(this.episodeRepo.create({
          projectId,
          number: epOutline.number,
          title: epOutline.title,
          scriptContent: scriptText,
          status: AssetStatus.PENDING,
        }));
      }
    }

    const fullScript = await this.assembleFullScript(projectId);
    const summary = {
      protagonists: (loaded.characters || [])
        .filter((c: any) => c.role === 'protagonist')
        .map((c: any) => c.name)
        .join('、') || (loaded.characters[0]?.name || ''),
      storyType: loaded.themes?.[0] || '',
      synopsis: loaded.logline || '',
      background: loaded.worldview?.timeAndSpace || '',
      setting: (loaded.worldview?.keyLocations || []).map((l: any) => l.name).join('、'),
    };

    await this.projectRepo.update(projectId, {
      originalScript: fullScript,
      scriptSummary: summary,
      status: ProjectStatus.SCRIPT_READY,
    });

    return `${outline.length} 集剧本并发扩写完成（v${bible.version}）`;
  }

  private async assembleFullScript(projectId: string): Promise<string> {
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });
    return episodes
      .map((e) => `第${e.number}集：${e.title}\n${e.scriptContent || ''}`)
      .join('\n\n---\n\n');
  }

  private buildFallbackEpisode(epOutline: any): string {
    const beats = (epOutline.keyBeats || []).map((b: string, i: number) => `△ ${i + 1}. ${b}`).join('\n');
    return `【${epOutline.scenes?.[0] || '场景'} 待定】
（本集为兜底生成，老赵建议手动重写或重新生成）

${beats || '（无大纲节点）'}

△ 本集核心冲突：${epOutline.coreConflict || '待补充'}
△ 结尾钩子：${epOutline.endingHook || '待补充'}`;
  }

  // ==================== Step 1.5: 剧本结构化（老赵纯 LLM 解析）====================

  /**
   * 从场景 heading（如"日 外 夏朝都城-城门广场"）中提取地点名、内外类型、时间段。
   */
  private parseSceneHeading(heading: string, parsedTime?: string | null): { locationName: string; locationType: string | null; timeOfDay: string | null } {
    let locationType: string | null = null;
    let timeOfDay: string | null = null;
    let locationName = heading;

    const timeMatch = heading.match(/^(日|夜|晨|昏|黄昏|清晨|凌晨|傍晚|午后|深夜)\s*/);
    if (timeMatch) {
      timeOfDay = timeMatch[1];
      locationName = locationName.slice(timeMatch[0].length);
    } else if (parsedTime) {
      const timeMap: Record<string, string> = { day: '日', night: '夜', dawn: '晨', dusk: '黄昏' };
      timeOfDay = timeMap[parsedTime] || parsedTime;
    }

    const settingMatch = locationName.match(/^(内|外|内外)\s*/);
    if (settingMatch) {
      locationType = settingMatch[1];
      locationName = locationName.slice(settingMatch[0].length);
    }

    locationName = locationName.replace(/[-—·]\s*$/, '').trim();

    const subLocMatch = locationName.match(/^(.+?)[-—·/／](.+)$/);
    if (subLocMatch) {
      locationName = subLocMatch[1].trim();
    }

    return { locationName: locationName || heading, locationType, timeOfDay };
  }

  /**
   * 把老赵的 ParsedEpisode 输出转成前端契约的 StructuredContent。
   * ParsedEpisode.scenes 里的每个场景头变成一个 type='scene' 的 block，
   * 然后接上该场景里的所有 dialogue/narration/action/camera/label/thought/transition blocks。
   */
  private parsedToStructured(parsed: ParsedEpisode, preserveAiEnhanced = false): any {
    const blocks: any[] = [];
    const sceneSet = new Map<string, { time: string | null; setting: string | null }>();
    const characterSet = new Set<string>();

    let sceneIdx = 0;
    for (const sc of parsed.scenes) {
      sceneIdx++;
      const sceneNumber = sc.number || sceneIdx;
      let cutIdx = 0;

      blocks.push({
        type: 'scene',
        content: sc.heading,
        location: sc.heading,
        time: sc.time || undefined,
        setting: sc.setting || undefined,
        sceneNumber,
      });
      if (!sceneSet.has(sc.heading)) {
        sceneSet.set(sc.heading, { time: sc.time, setting: sc.setting });
      }
      for (const c of sc.characters) {
        if (c) characterSet.add(c);
      }
      for (const b of sc.blocks) {
        const isCut = b.type === 'action' || b.type === 'camera';
        if (isCut) cutIdx++;
        blocks.push({
          type: b.type,
          content: b.content,
          ...(b.character ? { character: b.character } : {}),
          ...(b.emotion ? { emotion: b.emotion } : {}),
          ...(preserveAiEnhanced && b.aiEnhanced ? { aiEnhanced: true } : {}),
          sceneNumber,
          ...(isCut ? { cutNumber: cutIdx } : {}),
        });
        if (b.character) characterSet.add(b.character);
      }
    }
    for (const c of parsed.allCharacters || []) {
      if (c) characterSet.add(c);
    }

    return {
      blocks,
      characters: [...characterSet].map((name) => ({
        name,
        description: null,
        appearsIn: [],
        _needsAI: true,
      })),
      scenes: [...sceneSet.entries()].map(([location, meta], idx) => ({
        location,
        time: meta.time,
        setting: meta.setting,
        sceneNumber: idx + 1,
        description: null,
        _needsAI: true,
      })),
    };
  }

  /** 将 structuredContent 的 blocks 反序列化为纯文本剧本格式 */
  private serializeStructuredToText(structured: any): string {
    const lines: string[] = [];
    for (const b of structured.blocks || []) {
      switch (b.type) {
        case 'scene': {
          const sn = b.sceneNumber ? `S${String(b.sceneNumber).padStart(2, '0')}-` : '';
          const loc = b.location || b.content;
          lines.push(`【${sn}${loc}${b.time ? ` ${b.time}` : ''}${b.setting ? ` ${b.setting}` : ''}】`);
          break;
        }
        case 'environment':
          lines.push(`环境：${b.content}`);
          break;
        case 'dialogue':
          if (b.emotion) {
            lines.push(`${b.character}（${b.emotion}）：${b.content}`);
          } else {
            lines.push(`${b.character}：${b.content}`);
          }
          break;
        case 'narration':
          lines.push(b.content);
          break;
        case 'action':
          lines.push(`△${b.content}`);
          break;
        case 'thought':
          lines.push(`（${b.character ? `${b.character}心想：` : ''}${b.content}）`);
          break;
        case 'camera':
          lines.push(`【镜头】${b.content}`);
          break;
        case 'sfx':
          lines.push(`♪ ${b.content}`);
          break;
        case 'label':
          lines.push(`【${b.content}】`);
          break;
        case 'transition':
          lines.push(b.content || '---');
          break;
        default:
          lines.push(b.content);
      }
    }
    return lines.join('\n');
  }

  /**
   * 用老赵把 episode.scriptContent / originalScriptContent 解析成 structuredContent。
   *
   * 设计要点：
   *   - 整集（这里"集"在上传剧本场景下就是整份原文）交给老赵一次性结构化
   *   - 不做任何规则预处理，老赵直接吃 markdown
   *   - 多集时并发 5 个一批，避免 LLM 限流
   *   - 每集完成 emit sendChat 实时进度
   *   - 个别集失败时老赵的 parseScript 内部已经降级到"原文展示"，不会抛
   *
   * @param projectId
   * @param userId 提供时会推送实时进度到聊天面板
   */
  async structurizeEpisodes(projectId: string, userId?: string): Promise<string> {
    this.logger.log(`[${projectId}] Structurizing episodes via Lao Zhao (pure LLM)...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });

    let totalBlocks = 0;

    // ──── 收集器：每集解析完后用，最后统一落库 ────
    // characterName → { episodeIds: Set<string>, isProtagonist: boolean }
    const characterAggregate = new Map<string, { episodeIds: Set<string>; isProtagonist: boolean }>();
    // characterName → Map<costumeLabel, { description, episodeIds, sceneNumbers }>
    const costumeAggregate = new Map<string, Map<string, { label: string; description: string; episodeIds: Set<string>; sceneNumbers: number[] }>>();
    // sceneLocation → { episodeIds: Set, time, setting, weather, crowdLevel, envSnippets, locationName, locationType, timeOfDay }
    const sceneAggregate = new Map<string, { episodeIds: Set<string>; time: string | null; setting: string | null; weather: string | null; crowdLevel: string | null; envSnippets: string[]; locationName: string; locationType: string | null; timeOfDay: string | null }>();
    // locationName+locationType → aggregated info
    const locationAggregate = new Map<string, { name: string; locationType: string | null; sceneHeadings: Set<string> }>();
    // propName → { episodeIds, category, ownerNames }
    const propAggregate = new Map<string, { episodeIds: Set<string>; category: string; ownerNames: Set<string> }>();
    // 整剧 summary（优先取第一集老赵给出的，因为现在我们就 1 集）
    let aggregatedSummary: Record<string, string> | null = null;
    let aggregatedProtagonists: string[] = [];

    const processOne = async (episode: typeof episodes[number]) => {
      const sourceText = episode.scriptContent;
      if (!sourceText) return;
      episode.originalScriptContent = episode.originalScriptContent || episode.scriptContent;

      const parsed = await this.screenwriter.parseScript(sourceText, {
        projectName: project.name,
      });
      const structured = this.parsedToStructured(parsed);

      episode.structuredContent = structured;
      await this.episodeRepo.save(episode);
      totalBlocks += structured.blocks.length;

      // 收集老赵这集识别出的所有信息
      const protagonistSet = new Set((parsed.protagonists || []).map(n => this.normalizeCharName(n)));
      for (const rawName of parsed.allCharacters || []) {
        const name = this.normalizeCharName(rawName);
        if (!name) continue;
        if (!characterAggregate.has(name)) {
          characterAggregate.set(name, { episodeIds: new Set(), isProtagonist: false });
        }
        const entry = characterAggregate.get(name)!;
        entry.episodeIds.add(episode.id);
        if (protagonistSet.has(name)) entry.isProtagonist = true;
      }

      // P1-2: 从 scenes 中的角色补全 characterAggregate（第二层保险）
      for (const sc of parsed.scenes || []) {
        for (const rawCh of sc.characters || []) {
          const ch = this.normalizeCharName(rawCh);
          if (!ch) continue;
          if (!characterAggregate.has(ch)) {
            characterAggregate.set(ch, { episodeIds: new Set(), isProtagonist: false });
          }
          characterAggregate.get(ch)!.episodeIds.add(episode.id);
        }
        for (const block of sc.blocks || []) {
          if (block.character) {
            const ch = this.normalizeCharName(block.character);
            if (ch && !characterAggregate.has(ch)) {
              characterAggregate.set(ch, { episodeIds: new Set(), isProtagonist: false });
              characterAggregate.get(ch)!.episodeIds.add(episode.id);
            }
          }
        }
      }

      for (const sc of parsed.scenes || []) {
        if (!sc.heading) continue;
        const { locationName, locationType, timeOfDay } = this.parseSceneHeading(sc.heading, sc.time);
        if (!sceneAggregate.has(sc.heading)) {
          sceneAggregate.set(sc.heading, {
            episodeIds: new Set(), time: sc.time, setting: sc.setting,
            weather: (sc as any).weather || null, crowdLevel: (sc as any).crowdLevel || null,
            envSnippets: [], locationName, locationType, timeOfDay,
          });
        }
        const entry = sceneAggregate.get(sc.heading)!;
        entry.episodeIds.add(episode.id);
        if ((sc as any).weather && !entry.weather) entry.weather = (sc as any).weather;
        if ((sc as any).crowdLevel && !entry.crowdLevel) entry.crowdLevel = (sc as any).crowdLevel;
        const envLines = (sc.blocks || [])
          .filter((b: any) => b.type === 'action' || b.type === 'camera')
          .map((b: any) => b.content?.trim())
          .filter((c: string) => c && c.length > 5 && c.length < 200);
        entry.envSnippets.push(...envLines.slice(0, 5));

        const locKey = `${locationName}||${locationType || ''}`;
        if (!locationAggregate.has(locKey)) {
          locationAggregate.set(locKey, { name: locationName, locationType, sceneHeadings: new Set() });
        }
        locationAggregate.get(locKey)!.sceneHeadings.add(sc.heading);
      }

      for (const propEntry of parsed.props || []) {
        if (!propEntry?.name) continue;
        const propName = propEntry.name;
        if (!propAggregate.has(propName)) {
          propAggregate.set(propName, {
            episodeIds: new Set(),
            category: propEntry.category || '场景道具',
            ownerNames: new Set(propEntry.owners || []),
          });
        }
        const agg = propAggregate.get(propName)!;
        agg.episodeIds.add(episode.id);
        for (const owner of propEntry.owners || []) {
          if (owner) agg.ownerNames.add(owner);
        }
        if (propEntry.category && propEntry.category !== '场景道具') {
          agg.category = propEntry.category;
        }
      }

      // 收集角色服饰信息
      for (const entry of parsed.characterCostumes || []) {
        if (!entry?.name || !entry.costumes?.length) continue;
        if (!costumeAggregate.has(entry.name)) {
          costumeAggregate.set(entry.name, new Map());
        }
        const charCostumes = costumeAggregate.get(entry.name)!;
        for (const costume of entry.costumes) {
          if (!costume.label || !costume.description) continue;
          if (!charCostumes.has(costume.label)) {
            charCostumes.set(costume.label, {
              label: costume.label,
              description: costume.description,
              episodeIds: new Set(),
              sceneNumbers: [],
            });
          }
          const existing = charCostumes.get(costume.label)!;
          existing.episodeIds.add(episode.id);
          existing.sceneNumbers.push(...(costume.sceneNumbers || []));
        }
      }

      // 整剧 summary 用第一集的（现阶段只有 1 集，多集后续可改成"合并各集摘要"）
      if (!aggregatedSummary && parsed.summary) {
        aggregatedSummary = { ...parsed.summary };
        aggregatedProtagonists = [...(parsed.protagonists || [])];
      }

      if (userId) {
        const protagonistPreview = (parsed.protagonists || []).slice(0, 3).join('、') || '（待识别）';
        await this.sendChatTyping(userId, projectId, '编剧', '编剧老赵',
          `第 ${episode.number} 集解析完：${parsed.scenes.length} 个场景、${parsed.allCharacters.length} 个角色（主角：${protagonistPreview}）、${parsed.props.length} 个道具、${structured.blocks.length} 个剧本块。`);
      }
    };

    // 并发 5 集一批
    const BATCH_SIZE = 5;
    for (let i = 0; i < episodes.length; i += BATCH_SIZE) {
      const batch = episodes.slice(i, i + BATCH_SIZE);
      await Promise.all(batch.map(processOne));
    }

    // 结构化完成，通知前端立刻刷新剧本内容
    if (userId) {
      this.wsService.sendScriptUpdated(userId, projectId);
    }

    // ──── 落库（合并策略：保留已有图片和状态） ────
    try {
      const existingChars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
      const existingScenes = await this.sceneRepo.find({ where: { projectId } });
      const existingProps = await this.propRepo.find({ where: { projectId } });

      const existingCharMap = new Map(existingChars.map(c => [c.name, c]));
      const existingSceneMap = new Map(existingScenes.map(s => [s.name, s]));
      const existingPropMap = new Map(existingProps.map(p => [p.name, p]));

      const characterEntries = [...characterAggregate.entries()].sort((a, b) => {
        if (a[1].isProtagonist !== b[1].isProtagonist) {
          return a[1].isProtagonist ? -1 : 1;
        }
        return b[1].episodeIds.size - a[1].episodeIds.size;
      });

      const touchedCharIds = new Set<string>();
      for (const [name, info] of characterEntries) {
        const charType = info.isProtagonist ? CharacterType.PROTAGONIST : CharacterType.SUPPORTING;
        const existing = existingCharMap.get(name);

        let character: any;
        if (existing) {
          existing.type = charType;
          character = await this.characterRepo.save(existing);
        } else {
          character = await this.characterRepo.save(this.characterRepo.create({
            projectId,
            name,
            type: charType,
            description: '',
          }));
        }
        touchedCharIds.add(character.id);

        const hasProtectedAppearance = existing?.appearances?.some(
          a => a.imageUrl || a.description || a.status === AssetStatus.COMPLETED || a.status === AssetStatus.GENERATING,
        );
        if (!hasProtectedAppearance) {
          if (existing?.appearances?.length) {
            await this.appearanceRepo.delete({ characterId: character.id });
          }
          const charCostumes = costumeAggregate.get(name);
          if (charCostumes && charCostumes.size >= 2) {
            const costumesArr = [...charCostumes.values()];
            const baseAppearance = await this.appearanceRepo.save(this.appearanceRepo.create({
              characterId: character.id,
              name: costumesArr[0].label,
              type: '基础形象',
              description: costumesArr[0].description,
              episodeIds: [...costumesArr[0].episodeIds],
              status: AssetStatus.PENDING,
            }));
            for (let ci = 1; ci < costumesArr.length; ci++) {
              await this.appearanceRepo.save(this.appearanceRepo.create({
                characterId: character.id,
                name: costumesArr[ci].label,
                type: '造型变体',
                description: costumesArr[ci].description,
                episodeIds: [...costumesArr[ci].episodeIds],
                parentId: baseAppearance.id,
                status: AssetStatus.PENDING,
              }));
            }
          } else {
            const singleCostume = charCostumes ? [...charCostumes.values()][0] : null;
            await this.appearanceRepo.save(this.appearanceRepo.create({
              characterId: character.id,
              name: '基础形象',
              type: '基础形象',
              description: singleCostume?.description || '',
              episodeIds: [...info.episodeIds],
              status: AssetStatus.PENDING,
            }));
          }
        } else {
          // 保留已有 appearances，更新 episodeIds
          for (const app of existing!.appearances!) {
            app.episodeIds = [...info.episodeIds];
            await this.appearanceRepo.save(app);
          }
          // 补充缺少的造型变体（LLM 识别了多套服饰但角色已有基础形象的情况）
          const charCostumes = costumeAggregate.get(name);
          if (charCostumes && charCostumes.size >= 2) {
            const existingApps = existing!.appearances!;
            const existingNames = new Set(existingApps.map(a => a.name));
            const baseApp = existingApps.find(a => a.type === '基础形象');
            const costumesArr = [...charCostumes.values()];

            // 如果只有一个"基础形象"且其名称不在 costumes 列表中，
            // 将基础形象更新为第一个 costume 的名称和描述
            if (baseApp && existingApps.length === 1 && !costumesArr.some(c => c.label === baseApp.name)) {
              baseApp.name = costumesArr[0].label;
              baseApp.description = costumesArr[0].description;
              baseApp.episodeIds = [...costumesArr[0].episodeIds];
              await this.appearanceRepo.save(baseApp);
              existingNames.clear();
              existingNames.add(costumesArr[0].label);
            }

            for (const costume of costumesArr) {
              if (!existingNames.has(costume.label)) {
                await this.appearanceRepo.save(this.appearanceRepo.create({
                  characterId: character.id,
                  name: costume.label,
                  type: '造型变体',
                  description: costume.description,
                  episodeIds: [...costume.episodeIds],
                  parentId: baseApp?.id || undefined,
                  status: AssetStatus.PENDING,
                }));
              }
            }
          }
        }
      }

      // Remove characters no longer in script (only if they have no completed assets and not archived)
      for (const old of existingChars) {
        if (!touchedCharIds.has(old.id)) {
          const hasAssets = old.appearances?.some(a => a.imageUrl || a.status === AssetStatus.COMPLETED);
          if (!hasAssets && !old.archived) {
            await this.characterRepo.delete(old.id);
          }
        }
      }

      // ── Location 实体创建/更新 ──
      const existingLocations = await this.locationRepo.find({ where: { projectId } });
      const existingLocMap = new Map(existingLocations.map(l => [`${l.name}||${l.locationType || ''}`, l]));
      const locKeyToId = new Map<string, string>();

      for (const [locKey, locInfo] of locationAggregate) {
        const existing = existingLocMap.get(locKey);
        let loc: any;
        if (existing) {
          loc = existing;
        } else {
          loc = await this.locationRepo.save(this.locationRepo.create({
            projectId,
            name: locInfo.name,
            locationType: locInfo.locationType,
          }));
        }
        locKeyToId.set(locKey, loc.id);
      }

      // ── Scene 实体创建/更新（关联 Location） ──
      const touchedSceneIds = new Set<string>();
      for (const [heading, meta] of sceneAggregate) {
        const timeSetting = [meta.time, meta.setting].filter(Boolean).join(' ');
        const envPreview = meta.envSnippets.slice(0, 3).join('；');
        const baseDesc = [timeSetting, envPreview].filter(Boolean).join('｜') || heading;
        const locKey = `${meta.locationName}||${meta.locationType || ''}`;
        const locationId = locKeyToId.get(locKey) || null;
        const existing = existingSceneMap.get(heading);
        let scene: any;
        if (existing) {
          existing.description = baseDesc;
          existing.episodeIds = [...meta.episodeIds];
          existing.locationId = locationId;
          existing.timeOfDay = meta.timeOfDay;
          existing.weather = meta.weather;
          existing.crowdLevel = meta.crowdLevel;
          scene = await this.sceneRepo.save(existing);
        } else {
          scene = await this.sceneRepo.save(this.sceneRepo.create({
            projectId,
            name: heading,
            description: baseDesc,
            episodeIds: [...meta.episodeIds],
            locationId,
            timeOfDay: meta.timeOfDay,
            weather: meta.weather,
            crowdLevel: meta.crowdLevel,
          }));
        }
        touchedSceneIds.add(scene.id);
      }

      for (const old of existingScenes) {
        if (!touchedSceneIds.has(old.id)) {
          const hasImage = (old as any).imageUrl;
          if (!hasImage && !old.archived) {
            await this.sceneRepo.delete(old.id);
          }
        }
      }

      // Fetch all characters for owner name → ID resolution
      const allCharsForProps = await this.characterRepo.find({ where: { projectId } });
      const charNameToId = new Map(allCharsForProps.map(c => [c.name, c.id]));

      const touchedPropIds = new Set<string>();
      for (const [propName, info] of propAggregate) {
        const existing = existingPropMap.get(propName);
        const relatedCharacterIds = [...info.ownerNames]
          .map(name => charNameToId.get(name))
          .filter(Boolean) as string[];

        let prop: any;
        if (existing) {
          existing.episodeIds = [...info.episodeIds];
          existing.category = info.category;
          existing.relatedCharacterIds = relatedCharacterIds;
          prop = await this.propRepo.save(existing);
        } else {
          prop = await this.propRepo.save(this.propRepo.create({
            projectId,
            name: propName,
            description: '',
            category: info.category,
            relatedCharacterIds,
            episodeIds: [...info.episodeIds],
          }));
        }
        touchedPropIds.add(prop.id);
      }

      for (const old of existingProps) {
        if (!touchedPropIds.has(old.id)) {
          const hasImage = (old as any).imageUrl;
          if (!hasImage && !old.archived) {
            await this.propRepo.delete(old.id);
          }
        }
      }

      const protagonistsStr = aggregatedProtagonists.length
        ? aggregatedProtagonists.join('、')
        : characterEntries.filter(([, i]) => i.isProtagonist).slice(0, 3).map(([n]) => n).join('、');

      const s = aggregatedSummary as Record<string, string> | null;
      const summaryData = {
        protagonists: protagonistsStr,
        storyType: s?.storyType || '',
        synopsis: s?.synopsis || '',
        background: s?.background || '',
        setting: s?.setting || [...sceneAggregate.keys()].join('、'),
        coreConflict: s?.coreConflict || '',
        theme: s?.theme || '',
        tone: s?.tone || '',
        narrativeStyle: s?.narrativeStyle || '',
        visualKeywords: s?.visualKeywords || '',
      };
      await this.projectRepo.update(projectId, { scriptSummary: summaryData as any });

      const allChars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
      const allScenesDb = await this.sceneRepo.find({ where: { projectId } });
      const allPropsDb = await this.propRepo.find({ where: { projectId } });

      for (const ep of episodes) {
        const charIds = allChars
          .filter((c) => c.appearances?.some((a) => a.episodeIds?.includes(ep.id)))
          .map((c) => c.id);
        const sceneIds = allScenesDb
          .filter((s) => s.episodeIds?.includes(ep.id))
          .map((s) => s.id);
        const propIds = allPropsDb
          .filter((p) => p.episodeIds?.includes(ep.id))
          .map((p) => p.id);
        await this.episodeRepo.update(ep.id, { characterIds: charIds, sceneIds, propIds });
      }
    } catch (dbErr: any) {
      if (this.isForeignKeyError(dbErr) || this.isCancelled(projectId)) {
        const exists = await this.checkProjectExists(projectId);
        if (!exists) {
          this.logger.warn(`[${projectId}] Project deleted during structurize, aborting DB writes`);
          throw new Error('PIPELINE_CANCELLED');
        }
      }
      throw dbErr;
    }

    this.logger.log(`[${projectId}] Lao Zhao structurize done: ${totalBlocks} blocks, ${characterAggregate.size} characters, ${locationAggregate.size} locations, ${sceneAggregate.size} scenes, ${propAggregate.size} props`);
    return `解析完成：${totalBlocks} 段落、${characterAggregate.size} 角色、${locationAggregate.size} 地点、${sceneAggregate.size} 场景、${propAggregate.size} 道具`;
  }

  // ==================== Diff Structurize（Dry-Run 对比） ====================

  /**
   * Dry-Run 结构化对比：解析剧本并与 DB 已有实体做 diff，不写任何数据库。
   * 返回 kept / updated / added / disappeared 四类差异。
   */
  async diffStructurize(projectId: string): Promise<{
    characters: { kept: any[]; updated: any[]; added: any[]; disappeared: any[] };
    scenes: { kept: any[]; updated: any[]; added: any[]; disappeared: any[] };
    props: { kept: any[]; updated: any[]; added: any[]; disappeared: any[] };
    locations: { kept: any[]; updated: any[]; added: any[]; disappeared: any[] };
  }> {
    this.logger.log(`[${projectId}] diffStructurize: starting dry-run diff...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });

    // ──── 阶段 A：与 structurizeEpisodes 相同的聚合逻辑 ────
    const characterAggregate = new Map<string, { episodeIds: Set<string>; isProtagonist: boolean }>();
    const costumeAggregate = new Map<string, Map<string, { label: string; description: string; episodeIds: Set<string>; sceneNumbers: number[] }>>();
    const sceneAggregate = new Map<string, { episodeIds: Set<string>; time: string | null; setting: string | null; weather: string | null; crowdLevel: string | null; envSnippets: string[]; locationName: string; locationType: string | null; timeOfDay: string | null }>();
    const locationAggregate = new Map<string, { name: string; locationType: string | null; sceneHeadings: Set<string> }>();
    const propAggregate = new Map<string, { episodeIds: Set<string>; category: string; ownerNames: Set<string> }>();

    const processOne = async (episode: typeof episodes[number]) => {
      const sourceText = episode.scriptContent;
      if (!sourceText) return;

      const parsed = await this.screenwriter.parseScript(sourceText, {
        projectName: project.name,
      });

      const protagonistSet2 = new Set((parsed.protagonists || []).map(n => this.normalizeCharName(n)));
      for (const rawName of parsed.allCharacters || []) {
        const name = this.normalizeCharName(rawName);
        if (!name) continue;
        if (!characterAggregate.has(name)) {
          characterAggregate.set(name, { episodeIds: new Set(), isProtagonist: false });
        }
        const entry = characterAggregate.get(name)!;
        entry.episodeIds.add(episode.id);
        if (protagonistSet2.has(name)) entry.isProtagonist = true;
      }

      for (const sc of parsed.scenes || []) {
        for (const rawCh of sc.characters || []) {
          const ch = this.normalizeCharName(rawCh);
          if (!ch) continue;
          if (!characterAggregate.has(ch)) {
            characterAggregate.set(ch, { episodeIds: new Set(), isProtagonist: false });
          }
          characterAggregate.get(ch)!.episodeIds.add(episode.id);
        }
        for (const block of sc.blocks || []) {
          if (block.character) {
            const ch = this.normalizeCharName(block.character);
            if (ch && !characterAggregate.has(ch)) {
              characterAggregate.set(ch, { episodeIds: new Set(), isProtagonist: false });
              characterAggregate.get(ch)!.episodeIds.add(episode.id);
            }
          }
        }
      }

      for (const sc of parsed.scenes || []) {
        if (!sc.heading) continue;
        const { locationName, locationType, timeOfDay } = this.parseSceneHeading(sc.heading, sc.time);
        if (!sceneAggregate.has(sc.heading)) {
          sceneAggregate.set(sc.heading, {
            episodeIds: new Set(), time: sc.time, setting: sc.setting,
            weather: (sc as any).weather || null, crowdLevel: (sc as any).crowdLevel || null,
            envSnippets: [], locationName, locationType, timeOfDay,
          });
        }
        const entry = sceneAggregate.get(sc.heading)!;
        entry.episodeIds.add(episode.id);
        if ((sc as any).weather && !entry.weather) entry.weather = (sc as any).weather;
        if ((sc as any).crowdLevel && !entry.crowdLevel) entry.crowdLevel = (sc as any).crowdLevel;

        const locKey = `${locationName}||${locationType || ''}`;
        if (!locationAggregate.has(locKey)) {
          locationAggregate.set(locKey, { name: locationName, locationType, sceneHeadings: new Set() });
        }
        locationAggregate.get(locKey)!.sceneHeadings.add(sc.heading);
      }

      for (const propEntry of parsed.props || []) {
        if (!propEntry?.name) continue;
        const propName = propEntry.name;
        if (!propAggregate.has(propName)) {
          propAggregate.set(propName, {
            episodeIds: new Set(),
            category: propEntry.category || '场景道具',
            ownerNames: new Set(propEntry.owners || []),
          });
        }
        const agg = propAggregate.get(propName)!;
        agg.episodeIds.add(episode.id);
        for (const owner of propEntry.owners || []) {
          if (owner) agg.ownerNames.add(owner);
        }
        if (propEntry.category && propEntry.category !== '场景道具') {
          agg.category = propEntry.category;
        }
      }

      for (const entry of parsed.characterCostumes || []) {
        if (!entry?.name || !entry.costumes?.length) continue;
        if (!costumeAggregate.has(entry.name)) {
          costumeAggregate.set(entry.name, new Map());
        }
        const charCostumes = costumeAggregate.get(entry.name)!;
        for (const costume of entry.costumes) {
          if (!costume.label || !costume.description) continue;
          if (!charCostumes.has(costume.label)) {
            charCostumes.set(costume.label, {
              label: costume.label,
              description: costume.description,
              episodeIds: new Set(),
              sceneNumbers: [],
            });
          }
          const existing = charCostumes.get(costume.label)!;
          existing.episodeIds.add(episode.id);
          existing.sceneNumbers.push(...(costume.sceneNumbers || []));
        }
      }
    };

    const BATCH_SIZE = 5;
    for (let i = 0; i < episodes.length; i += BATCH_SIZE) {
      const batch = episodes.slice(i, i + BATCH_SIZE);
      await Promise.all(batch.map(processOne));
    }
    this.logger.log(`[${projectId}] diffStructurize: aggregation done — ${characterAggregate.size} chars, ${sceneAggregate.size} scenes, ${propAggregate.size} props, ${locationAggregate.size} locations`);

    // ──── 阶段 B：从 DB 读取已有实体 ────
    const existingChars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
    const existingScenes = await this.sceneRepo.find({ where: { projectId }, relations: ['assets'] });
    const existingProps = await this.propRepo.find({ where: { projectId }, relations: ['assets'] });
    const existingLocations = await this.locationRepo.find({ where: { projectId }, relations: ['scenes'] });

    const existingCharMap = new Map(existingChars.map(c => [c.name, c]));
    const existingSceneMap = new Map(existingScenes.map(s => [s.name, s]));
    const existingPropMap = new Map(existingProps.map(p => [p.name, p]));
    const existingLocMap = new Map(existingLocations.map(l => [`${l.name}||${l.locationType || ''}`, l]));

    // ──── 阶段 C：按 name 做 Diff ────

    // --- Characters ---
    const charResult = { kept: [] as any[], updated: [] as any[], added: [] as any[], disappeared: [] as any[] };
    const touchedCharNames = new Set<string>();
    for (const [name, info] of characterAggregate) {
      touchedCharNames.add(name);
      const existing = existingCharMap.get(name);
      const newType = info.isProtagonist ? CharacterType.PROTAGONIST : CharacterType.SUPPORTING;
      if (!existing) {
        charResult.added.push({ name, type: newType });
      } else {
        const changes: string[] = [];
        if (existing.type !== newType) {
          changes.push(`type: ${existing.type}→${newType}`);
        }
        if (changes.length > 0) {
          charResult.updated.push({ id: existing.id, name, type: newType, changes });
        } else {
          charResult.kept.push({ id: existing.id, name, type: existing.type });
        }
      }
    }
    for (const old of existingChars) {
      if (!touchedCharNames.has(old.name)) {
        const hasImages = old.appearances?.some(a => a.imageUrl && a.status === AssetStatus.COMPLETED) || false;
        charResult.disappeared.push({ id: old.id, name: old.name, type: old.type, hasImages });
      }
    }

    // --- Scenes ---
    const sceneResult = { kept: [] as any[], updated: [] as any[], added: [] as any[], disappeared: [] as any[] };
    const touchedSceneNames = new Set<string>();
    // 构建 location name→id 映射（从新聚合）
    const newLocKeyToName = new Map<string, string>();
    for (const [locKey, locInfo] of locationAggregate) {
      newLocKeyToName.set(locKey, locInfo.name);
    }
    for (const [heading, meta] of sceneAggregate) {
      touchedSceneNames.add(heading);
      const existing = existingSceneMap.get(heading);
      const newLocKey = `${meta.locationName}||${meta.locationType || ''}`;
      if (!existing) {
        sceneResult.added.push({ name: heading });
      } else {
        const changes: string[] = [];
        // 通过 location name 间接比较 locationId
        if (existing.locationId) {
          const existingLoc = existingLocations.find(l => l.id === existing.locationId);
          const existingLocName = existingLoc?.name || '';
          if (existingLocName !== meta.locationName) {
            changes.push(`location: ${existingLocName}→${meta.locationName}`);
          }
        } else if (meta.locationName) {
          changes.push(`location: (无)→${meta.locationName}`);
        }
        if (changes.length > 0) {
          sceneResult.updated.push({ id: existing.id, name: heading, changes });
        } else {
          sceneResult.kept.push({ id: existing.id, name: heading });
        }
      }
    }
    for (const old of existingScenes) {
      if (!touchedSceneNames.has(old.name)) {
        const hasImages = old.assets?.some(a => !!a.imageUrl) || false;
        sceneResult.disappeared.push({ id: old.id, name: old.name, hasImages });
      }
    }

    // --- Props ---
    const propResult = { kept: [] as any[], updated: [] as any[], added: [] as any[], disappeared: [] as any[] };
    const touchedPropNames = new Set<string>();
    // 构建 charName→id 映射（用于 relatedCharacterIds 比较）
    const allCharsForProps = await this.characterRepo.find({ where: { projectId } });
    const charNameToId = new Map(allCharsForProps.map(c => [c.name, c.id]));
    for (const [propName, info] of propAggregate) {
      touchedPropNames.add(propName);
      const existing = existingPropMap.get(propName);
      if (!existing) {
        propResult.added.push({ name: propName, type: info.category });
      } else {
        const changes: string[] = [];
        if (existing.category !== info.category) {
          changes.push(`category: ${existing.category}→${info.category}`);
        }
        const newRelatedIds = [...info.ownerNames].map(n => charNameToId.get(n)).filter(Boolean).sort();
        const oldRelatedIds = [...(existing.relatedCharacterIds || [])].sort();
        if (JSON.stringify(oldRelatedIds) !== JSON.stringify(newRelatedIds)) {
          const oldOwnerNames = allCharsForProps.filter(c => oldRelatedIds.includes(c.id)).map(c => c.name);
          changes.push(`relatedCharacters: [${oldOwnerNames.join(',')}]→[${[...info.ownerNames].join(',')}]`);
        }
        if (changes.length > 0) {
          propResult.updated.push({ id: existing.id, name: propName, type: info.category, changes });
        } else {
          propResult.kept.push({ id: existing.id, name: propName, type: existing.category });
        }
      }
    }
    for (const old of existingProps) {
      if (!touchedPropNames.has(old.name)) {
        const hasImages = old.assets?.some(a => !!a.imageUrl) || false;
        propResult.disappeared.push({ id: old.id, name: old.name, type: old.category, hasImages });
      }
    }

    // --- Locations ---
    const locResult = { kept: [] as any[], updated: [] as any[], added: [] as any[], disappeared: [] as any[] };
    const touchedLocKeys = new Set<string>();
    for (const [locKey, locInfo] of locationAggregate) {
      touchedLocKeys.add(locKey);
      const existing = existingLocMap.get(locKey);
      if (!existing) {
        locResult.added.push({ name: locInfo.name, type: locInfo.locationType });
      } else {
        locResult.kept.push({ id: existing.id, name: existing.name, type: existing.locationType });
      }
    }
    for (const [, loc] of existingLocMap) {
      const locKey = `${loc.name}||${loc.locationType || ''}`;
      if (!touchedLocKeys.has(locKey)) {
        const hasImages = !!loc.canonicalImageUrl || !!loc.birdEyeUrl;
        locResult.disappeared.push({ id: loc.id, name: loc.name, type: loc.locationType, hasImages });
      }
    }

    this.logger.log(`[${projectId}] diffStructurize done — chars: +${charResult.added.length} ~${charResult.updated.length} =${charResult.kept.length} -${charResult.disappeared.length}, scenes: +${sceneResult.added.length} ~${sceneResult.updated.length} =${sceneResult.kept.length} -${sceneResult.disappeared.length}, props: +${propResult.added.length} ~${propResult.updated.length} =${propResult.kept.length} -${propResult.disappeared.length}, locs: +${locResult.added.length} =${locResult.kept.length} -${locResult.disappeared.length}`);

    return {
      characters: charResult,
      scenes: sceneResult,
      props: propResult,
      locations: locResult,
    };
  }

  // ==================== Apply Diff Structurize（执行变更） ====================

  /**
   * 根据用户对 disappeared 实体的决策执行变更，然后调用 structurizeEpisodes 完成增量合并。
   */
  async applyDiffStructurize(
    projectId: string,
    userId: string,
    decisions: {
      disappearedCharacters?: Record<string, 'archive' | 'keep' | 'delete'>;
      disappearedScenes?: Record<string, 'archive' | 'keep' | 'delete'>;
      disappearedProps: Record<string, 'archive' | 'keep' | 'delete'>;
      skipUpdates?: string[];
    },
  ): Promise<string> {
    return this.withProjectLock(projectId, 'applyDiffStructurize', () => this._applyDiffStructurizeInner(projectId, userId, decisions));
  }

  private async _applyDiffStructurizeInner(
    projectId: string,
    userId: string,
    decisions: {
      disappearedCharacters?: Record<string, 'archive' | 'keep' | 'delete'>;
      disappearedScenes?: Record<string, 'archive' | 'keep' | 'delete'>;
      disappearedProps?: Record<string, 'archive' | 'keep' | 'delete'>;
      skipUpdates?: string[];
    },
  ): Promise<string> {
    this.logger.log(`[${projectId}] applyDiffStructurize: processing decisions...`);
    const summaryParts: string[] = [];

    // ──── 处理 disappeared 实体的决策 ────

    // Characters
    let archivedChars = 0, deletedChars = 0;
    for (const [charId, action] of Object.entries(decisions.disappearedCharacters || {})) {
      const char = await this.characterRepo.findOne({ where: { id: charId, projectId }, relations: ['appearances'] });
      if (!char) continue;
      if (action === 'archive') {
        char.archived = true;
        await this.characterRepo.save(char);
        archivedChars++;
      } else if (action === 'delete') {
        const hasImages = char.appearances?.some(a => a.imageUrl && a.status === AssetStatus.COMPLETED);
        if (hasImages) {
          this.logger.warn(`[${projectId}] Refusing to delete character "${char.name}" (id=${charId}) — has completed images, archiving instead`);
          char.archived = true;
          await this.characterRepo.save(char);
          archivedChars++;
        } else {
          await this.characterRepo.delete(charId);
          deletedChars++;
        }
      }
      // 'keep' → no action
    }
    if (archivedChars > 0 || deletedChars > 0) {
      summaryParts.push(`角色：归档${archivedChars}个、删除${deletedChars}个`);
    }

    // Scenes
    let archivedScenes = 0, deletedScenes = 0;
    for (const [sceneId, action] of Object.entries(decisions.disappearedScenes || {})) {
      const scene = await this.sceneRepo.findOne({ where: { id: sceneId, projectId }, relations: ['assets'] });
      if (!scene) continue;
      if (action === 'archive') {
        scene.archived = true;
        await this.sceneRepo.save(scene);
        archivedScenes++;
      } else if (action === 'delete') {
        const hasImages = scene.assets?.some(a => !!a.imageUrl);
        if (hasImages) {
          this.logger.warn(`[${projectId}] Refusing to delete scene "${scene.name}" (id=${sceneId}) — has images, archiving instead`);
          scene.archived = true;
          await this.sceneRepo.save(scene);
          archivedScenes++;
        } else {
          await this.sceneRepo.delete(sceneId);
          deletedScenes++;
        }
      }
    }
    if (archivedScenes > 0 || deletedScenes > 0) {
      summaryParts.push(`场景：归档${archivedScenes}个、删除${deletedScenes}个`);
    }

    // Props
    let archivedProps = 0, deletedProps = 0;
    for (const [propId, action] of Object.entries(decisions.disappearedProps || {})) {
      const prop = await this.propRepo.findOne({ where: { id: propId, projectId }, relations: ['assets'] });
      if (!prop) continue;
      if (action === 'archive') {
        prop.archived = true;
        await this.propRepo.save(prop);
        archivedProps++;
      } else if (action === 'delete') {
        const hasImages = prop.assets?.some(a => !!a.imageUrl);
        if (hasImages) {
          this.logger.warn(`[${projectId}] Refusing to delete prop "${prop.name}" (id=${propId}) — has images, archiving instead`);
          prop.archived = true;
          await this.propRepo.save(prop);
          archivedProps++;
        } else {
          await this.propRepo.delete(propId);
          deletedProps++;
        }
      }
    }
    if (archivedProps > 0 || deletedProps > 0) {
      summaryParts.push(`道具：归档${archivedProps}个、删除${deletedProps}个`);
    }

    this.logger.log(`[${projectId}] applyDiffStructurize: decisions applied. ${summaryParts.join('；') || '无需处理'}`);

    // ──── 调用 structurizeEpisodes 执行正常增量合并 ────
    const structResult = await this.structurizeEpisodes(projectId, userId);
    this.logger.log(`[${projectId}] applyDiffStructurize: structurize completed — ${structResult}`);

    // ──── 收集 updated + added 的实体，调用增量 enhance ────
    const allChars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
    const allScenes = await this.sceneRepo.find({ where: { projectId } });
    const allProps = await this.propRepo.find({ where: { projectId } });

    const skipSet = new Set(decisions.skipUpdates || []);
    const enhanceCharIds = allChars
      .filter(c => !skipSet.has(c.id) && (!c.description || c.description === ''))
      .map(c => c.id);
    const enhanceSceneIds = allScenes
      .filter(s => !skipSet.has(s.id) && (!s.description || s.description === s.name))
      .map(s => s.id);
    const enhancePropIds = allProps
      .filter(p => !skipSet.has(p.id) && (!p.description || p.description === ''))
      .map(p => p.id);

    if (enhanceCharIds.length > 0) {
      this.logger.log(`[${projectId}] applyDiffStructurize: enhancing ${enhanceCharIds.length} characters (incremental)...`);
      await this.enhanceCharacters(projectId, enhanceCharIds);
    }
    if (enhanceSceneIds.length > 0) {
      this.logger.log(`[${projectId}] applyDiffStructurize: enhancing ${enhanceSceneIds.length} scenes (incremental)...`);
      await this.enhanceScenes(projectId, enhanceSceneIds);
    }
    if (enhancePropIds.length > 0) {
      this.logger.log(`[${projectId}] applyDiffStructurize: enhancing ${enhancePropIds.length} props (incremental)...`);
      await this.enhanceProps(projectId, enhancePropIds);
    }

    // P2-2: 增量摘要更新 — 与 confirmScript 流程对齐
    try {
      const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
      const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });
      const rawScript = episodes.map(e => e.scriptContent || '').join('\n\n---\n\n') || project.originalScript || '';
      if (rawScript) {
        const deepSummary = await this.screenwriter.generateDeepSummary(rawScript, { projectName: project.name });
        if (deepSummary) {
          const existingSummary = (project.scriptSummary as any) || {};
          await this.projectRepo.update(projectId, {
            scriptSummary: { ...existingSummary, ...Object.fromEntries(Object.entries(deepSummary).filter(([, v]) => v)) } as any,
          });
        }
      }
    } catch (summaryErr: any) {
      this.logger.warn(`[${projectId}] applyDiffStructurize: summary update failed (non-fatal): ${summaryErr.message}`);
    }

    const finalSummary = [
      structResult,
      summaryParts.length > 0 ? `处理消失实体：${summaryParts.join('；')}` : null,
      enhanceCharIds.length > 0 ? `增强了${enhanceCharIds.length}个角色描述` : null,
      enhanceSceneIds.length > 0 ? `增强了${enhanceSceneIds.length}个场景描述` : null,
      enhancePropIds.length > 0 ? `增强了${enhancePropIds.length}个道具描述` : null,
    ].filter(Boolean).join('。');

    this.logger.log(`[${projectId}] applyDiffStructurize: completed — ${finalSummary}`);
    return finalSummary;
  }

  // ==================== Step 2: AI 增强角色描述 ====================

  private async enhanceCharacters(projectId: string, entityIds?: string[]): Promise<string> {
    this.logger.log(`[${projectId}] Enhancing character descriptions via AI...${entityIds ? ` (incremental: ${entityIds.length})` : ''}`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    let existingChars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });

    if (entityIds && entityIds.length > 0) {
      existingChars = existingChars.filter(c => entityIds.includes(c.id));
    }

    if (existingChars.length === 0) {
      return '无角色需要增强';
    }

    const fullScript = project.originalScript || '';
    const scriptSnippet = fullScript.length > 20000 ? fullScript.slice(0, 20000) : fullScript;

    const summary = project.scriptSummary as any;
    const era = summary?.storyType || summary?.background || '未知时代';

    // 注入 Story Bible 视觉约束
    const bible = await this.bibleRepo.findOne({ where: { projectId } });
    const bibleContext = bible ? this.buildBibleVisualContext(bible, project) : '';

    const styleName = await this.getStyleDisplayName(project.visualStyle);

    // 查询角色配饰道具，按角色分组注入上下文
    const allProps = await this.propRepo.find({ where: { projectId } });
    const charPropsMap = new Map<string, typeof allProps>();
    for (const p of allProps) {
      if (p.category === '角色配饰') {
        for (const charId of p.relatedCharacterIds || []) {
          if (!charPropsMap.has(charId)) charPropsMap.set(charId, []);
          charPropsMap.get(charId)!.push(p);
        }
      }
    }

    // 构建角色+服饰上下文，让 AI 为每套 appearance 生成独立描述
    const charContext = existingChars.map(c => {
      const appearances = (c.appearances || []).map(a => `  - [${a.type}] "${a.name}": ${a.description || '待生成'}`).join('\n');
      const cProps = charPropsMap.get(c.id) || [];
      const propLine = cProps.length > 0
        ? `\n  专属配饰道具：${cProps.map(p => `${p.name}${p.description ? `（${p.description.slice(0, 60)}）` : ''}`).join('、')}`
        : '';
      return `「${c.name}」(${c.type})\n${appearances}${propLine}`;
    }).join('\n\n');

    const enhanced = await this.llm.chatJson('artist', [
      { role: 'user', content: `你是专业的AI视觉概念设计师（Concept Artist）兼电影选角导演。请为以下剧本角色生成**面向AI图像生成**的完整视觉描述。

时代背景：${era}
${bibleContext ? `\n【视觉总监约束（必须严格遵守）】\n${bibleContext}\n` : ''}
角色列表及其已有造型：
${charContext}

剧本片段（用于推断角色身份、外貌、情绪状态）：
${scriptSnippet}

要求：
1. baseDescription 是角色的**基础形象固定特征**（默认状态的外貌），包括：
   【面部与体型】：性别、年龄段、体型（身高/体态）、面部五官（眉形/眼神/肤色/面部轮廓）、发型（长度/质感/造型）、胡须状态
   【神态与气质】：标志性表情、惯常姿态、整体气场
   主角 120-180字，配角 80-120字，龙套 40-60字

2. costumes 数组——为该角色的**每套视觉状态**生成独立的完整视觉描述：
   - "视觉状态"不仅是服饰，还包括发型/胡须变化、年龄/体态变化、伤痕/残疾、伪装等一切影响画面呈现的外观变化
   - 每个 costume 的 description = 该状态下的完整外貌 + 服饰 + 发型/胡须 + 体态 + 伤痕等
   - 如果某个造型涉及年龄变化（如老年），description 中的面部五官、肤质、体态都要相应调整
   - 如果某个造型涉及伤痕/残疾，description 中必须明确描写伤痕的位置、形状、程度
   - 如果某个造型涉及发型/胡须变化，description 中必须明确描写新的发型/胡须状态
   - 主角每套 180-250字，配角 100-150字，龙套 60-80字
   - 全部使用中文描述，不要加英文
   - 如果是"造型变体"且基础面容不变（仅换服饰），末尾明确写："此为基础形象的服装变体，必须保持基础形象的脸型、五官、瞳色、肤色完全一致，仅改变服饰造型"
   - 如果是"状态变体"且面容有变化（年龄/伤痕/胡须等），末尾明确写出哪些特征变化了、哪些必须保持一致（如："此为基础形象的年龄变体，需保持基础形象的五官轮廓和瞳色，但面部增加皱纹、两鬓变灰白、下巴增加长须"）

3. label 字段必须与输入中的造型名称完全一致，不要改名
4. 如果角色只有一个"基础形象"且没有初始描述，请基于剧本推断其最有代表性的外观
5. 只写"画面上能看到的"外在特征
6. 如果角色有专属配饰道具，描述中必须包含该配饰的视觉特征，且与上面列出的道具描述保持一致（材质、颜色、造型不能矛盾）
7. costume description **末尾必须显式标注以下立绘渲染规范**（让用户在编辑器中能直接看到并按需修改）：
   - 构图：正面全身，面向镜头，标准站姿
   - 背景：纯白背景，无环境元素
   - 视觉风格：${styleName}
   示例末尾："...（构图：正面全身，标准站姿；背景：纯白背景；视觉风格：${styleName}）"

返回JSON数组：[{
  "name": "角色名",
  "type": "主角|配角|龙套",
  "baseDescription": "基础形象固定特征描述",
  "costumes": [
    { "label": "造型名称", "description": "该状态完整视觉描述（纯中文）" }
  ]
}]` },
    ], { maxTokens: 16384 });

    const episodes = await this.episodeRepo.find({ where: { projectId } });

    if (Array.isArray(enhanced)) {
      try {
        for (const item of enhanced) {
          let char = existingChars.find(c => c.name === item.name);
          if (!char) {
            char = existingChars.find(c => c.name.includes(item.name) || item.name.includes(c.name));
          }
          if (!char) continue;

          const typeMap: Record<string, CharacterType> = {
            '主角': CharacterType.PROTAGONIST,
            '配角': CharacterType.SUPPORTING,
            '龙套': CharacterType.EXTRA,
          };
          char.type = typeMap[item.type] || char.type;
          const newCharDesc = item.baseDescription || item.description || char.description;
          char.description = newCharDesc;
          if (!char.originalDescription) char.originalDescription = newCharDesc;
          await this.characterRepo.update(char.id, {
            type: char.type,
            description: char.description,
            originalDescription: char.originalDescription,
          });

          const costumes = Array.isArray(item.costumes) ? item.costumes : [];
          const existingAppearances = await this.appearanceRepo.find({ where: { characterId: char.id } });

          if (costumes.length > 0 && existingAppearances.length > 0) {
            const baseApp = existingAppearances.find(a => a.type === '基础形象');
            for (const costume of costumes) {
              const matchedApp = existingAppearances.find(a => a.name === costume.label)
                || existingAppearances.find(a => a.name.includes(costume.label) || costume.label.includes(a.name));
              if (matchedApp && costume.description) {
                matchedApp.description = costume.description;
                if (!matchedApp.originalDescription) matchedApp.originalDescription = costume.description;
                await this.appearanceRepo.save(matchedApp);
              } else if (!matchedApp && costume.description) {
                await this.appearanceRepo.save(this.appearanceRepo.create({
                  characterId: char.id,
                  name: costume.label || '造型变体',
                  type: '造型变体',
                  description: costume.description,
                  episodeIds: episodes.map(e => e.id),
                  parentId: baseApp?.id,
                  status: AssetStatus.PENDING,
                }));
                this.logger.log(`[${projectId}] Auto-created missing costume "${costume.label}" for ${char.name}`);
              }
            }
          } else if (costumes.length === 0 && existingAppearances.length > 0) {
            const baseApp = existingAppearances.find(a => a.type === '基础形象');
            if (baseApp && !baseApp.description) {
              const fallbackDesc = item.baseDescription || item.description || char.name;
              baseApp.description = fallbackDesc;
              if (!baseApp.originalDescription) baseApp.originalDescription = fallbackDesc;
              await this.appearanceRepo.save(baseApp);
            }
          }

          if (existingAppearances.length === 0) {
            if (costumes.length >= 2) {
              const baseDesc = costumes[0]?.description || item.baseDescription || item.description || char.name;
              const baseApp = await this.appearanceRepo.save(this.appearanceRepo.create({
                characterId: char.id,
                name: costumes[0]?.label || '基础形象',
                type: '基础形象',
                description: baseDesc,
                episodeIds: episodes.map(e => e.id),
                status: AssetStatus.PENDING,
              }));
              for (let ci = 1; ci < costumes.length; ci++) {
                await this.appearanceRepo.save(this.appearanceRepo.create({
                  characterId: char.id,
                  name: costumes[ci].label || '造型变体',
                  type: '造型变体',
                  description: costumes[ci].description || '',
                  episodeIds: episodes.map(e => e.id),
                  parentId: baseApp.id,
                  status: AssetStatus.PENDING,
                }));
              }
              this.logger.log(`[${projectId}] Created ${costumes.length} costumes for new character ${char.name}`);
            } else {
              const desc = costumes[0]?.description || item.baseDescription || item.description || char.name;
              await this.appearanceRepo.save(this.appearanceRepo.create({
                characterId: char.id,
                name: costumes[0]?.label || '基础形象',
                type: '基础形象',
                description: desc,
                episodeIds: episodes.map(e => e.id),
                status: AssetStatus.PENDING,
              }));
            }
          }
        }
      } catch (dbErr: any) {
        if (this.isForeignKeyError(dbErr) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) {
            this.logger.warn(`[${projectId}] Project deleted during enhanceCharacters, aborting`);
            throw new Error('PIPELINE_CANCELLED');
          }
        }
        throw dbErr;
      }
    }

    return `增强了${existingChars.length}个角色描述`;
  }

  // ==================== Step 3: AI 增强场景描述 ====================

  private async enhanceScenes(projectId: string, entityIds?: string[]): Promise<string> {
    this.logger.log(`[${projectId}] Enhancing scene descriptions via AI...${entityIds ? ` (incremental: ${entityIds.length})` : ''}`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    let existingScenes = await this.sceneRepo.find({ where: { projectId }, relations: ['location'] });
    const existingLocations = await this.locationRepo.find({ where: { projectId } });

    if (entityIds && entityIds.length > 0) {
      existingScenes = existingScenes.filter(s => entityIds.includes(s.id));
    }

    if (existingScenes.length === 0) {
      return '无场景需要增强';
    }

    const fullScript = project.originalScript || '';
    const scriptSnippet = fullScript.length > 20000 ? fullScript.slice(0, 20000) : fullScript;

    const summary = project.scriptSummary as any;
    const era = summary?.storyType || summary?.background || '未知时代';

    const bible = await this.bibleRepo.findOne({ where: { projectId } });
    const bibleContext = bible ? this.buildBibleVisualContext(bible, project) : '';

    // 按 Location 分组场景
    const locGroups = new Map<string, { location: typeof existingLocations[0] | null; scenes: typeof existingScenes }>();
    for (const scene of existingScenes) {
      const locId = scene.locationId || '__ungrouped__';
      if (!locGroups.has(locId)) {
        locGroups.set(locId, { location: existingLocations.find(l => l.id === locId) || null, scenes: [] });
      }
      locGroups.get(locId)!.scenes.push(scene);
    }

    const sceneContext = [...locGroups.entries()].map(([, group]) => {
      const locLabel = group.location ? `地点「${group.location.name}」(${group.location.locationType || '未知'})` : '未分组';
      const scenesStr = group.scenes.map(s =>
        `  - 「${s.name}」 时间:${s.timeOfDay || '未知'} 现有描述：${s.description || '无'}`,
      ).join('\n');
      return `${locLabel}:\n${scenesStr}`;
    }).join('\n\n');

    const styleName = await this.getStyleDisplayName(project.visualStyle);

    const enhanced = await this.llm.chatJson('artist', [
      { role: 'user', content: `你是专业的AI环境概念设计师（Environment Concept Artist）兼电影美术指导。请为以下剧本场景生成**面向AI图像生成**的完整视觉描述。

时代背景：${era}
${bibleContext ? `\n【视觉总监约束（必须严格遵守）】\n${bibleContext}\n` : ''}
场景列表（按地点分组）：
${sceneContext}

剧本片段：
${scriptSnippet}

**关键规则——地点固定描述与场景实例描述必须分离：**

同一地点（如"夏朝都城-市集"）可能有多个场景实例（清晨版、午后版、深夜版）。你必须为每个场景输出两层描述：

A. **locationFixed**（地点固定描述）——只描述建筑/地理/植被/空间布局等永久性元素。不包含任何人物、时间、天气、氛围、光影信息。同一地点的所有场景实例共享同一份 locationFixed。
   格式：【空间构成】+ 【建筑与材质】+ 【永久性细节】+ 英文关键词

B. **instanceVariable**（实例描述）——描述此场景实例特有的时间/光影/天气/人群/氛围/情绪。
   格式：【光影与氛围】+ 【人群与活动】+ 【情绪基调】+ 镜头角度建议 + 英文关键词

其他要求：
1. locationFixed 约 100-150字，instanceVariable 约 80-120字
2. 同一地点的多个场景，locationFixed 必须完全一致（建筑不会因时间变化而改变）
3. instanceVariable 必须体现该实例与同地点其他实例的差异
4. 末尾标注渲染规范（视角+视觉风格：${styleName}）
5. 必须为每个场景都生成描述，不要遗漏

返回JSON数组：[{"name":"场景名","locationFixed":"地点固定描述+英文关键词","instanceVariable":"实例特有描述+英文关键词","description":"完整描述（locationFixed+instanceVariable合并）"}]` },
    ], { maxTokens: 16384 });

    if (Array.isArray(enhanced)) {
      try {
        const locationFixedMap = new Map<string, string>();

        for (const item of enhanced) {
          let scene = existingScenes.find(s => s.name === item.name);
          if (!scene) {
            scene = existingScenes.find(s => s.name.includes(item.name) || item.name.includes(s.name));
          }
          if (!scene) continue;

          const sceneUpdateFields: Record<string, any> = {};
          if (item.description) {
            sceneUpdateFields.description = item.description;
            if (!scene.originalDescription) sceneUpdateFields.originalDescription = item.description;
          }
          if (item.instanceVariable) {
            sceneUpdateFields.instanceDescription = item.instanceVariable;
          }
          if (Object.keys(sceneUpdateFields).length > 0) {
            await this.sceneRepo.update(scene.id, sceneUpdateFields);
          }

          if (item.locationFixed && scene.locationId) {
            locationFixedMap.set(scene.locationId, item.locationFixed);
          }
        }

        for (const [locId, fixedDesc] of locationFixedMap) {
          const loc = existingLocations.find(l => l.id === locId);
          if (loc) {
            const locUpdate: Record<string, any> = { fixedDescription: fixedDesc };
            if (!loc.originalFixedDescription) locUpdate.originalFixedDescription = fixedDesc;
            await this.locationRepo.update(locId, locUpdate);
          }
        }
      } catch (dbErr: any) {
        if (this.isForeignKeyError(dbErr) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) {
            this.logger.warn(`[${projectId}] Project deleted during enhanceScenes, aborting`);
            throw new Error('PIPELINE_CANCELLED');
          }
        }
        throw dbErr;
      }
    }

    return `增强了${existingScenes.length}个场景描述，${existingLocations.length}个地点`;
  }

  // ==================== Step 4: AI 提取道具 ====================

  private async enhanceProps(projectId: string, entityIds?: string[]): Promise<string> {
    this.logger.log(`[${projectId}] Enhancing props via AI...${entityIds ? ` (incremental: ${entityIds.length})` : ''}`);
    let existingProps = await this.propRepo.find({ where: { projectId } });

    if (entityIds && entityIds.length > 0) {
      existingProps = existingProps.filter(p => entityIds.includes(p.id));
    }
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });

    // 注入 Story Bible 视觉约束
    const bible = await this.bibleRepo.findOne({ where: { projectId } });
    const bibleContext = bible ? this.buildBibleVisualContext(bible, project) : '';

    const styleName = await this.getStyleDisplayName(project.visualStyle);

    if (existingProps.length === 0) {
      const fullScript = project.originalScript || '';
      const scriptSnippet = fullScript.length > 20000 ? fullScript.slice(0, 20000) : fullScript;

      const summary = project.scriptSummary as any;
      const era = summary?.storyType || summary?.background || '未知时代';

      const aiProps = await this.llm.chatJson('artist', [
        { role: 'user', content: `你是专业的AI道具概念设计师（Prop Concept Artist）。从剧本中提取重要道具，并为每个道具写面向AI图像生成的视觉描述。

时代背景：${era}
${bibleContext ? `\n【视觉总监约束（必须严格遵守）】\n${bibleContext}\n` : ''}
剧本内容：
${scriptSnippet}

要求：
1. 只提取武器、信物、关键物品（不要场景、不要普通日用品）
2. description 用 Product Photography Brief 写法：材质（木/石/骨/铜/兽皮）、表面质感（粗糙/打磨/编织纹理）、尺寸比例、主色调、磨损/使用痕迹、时代工艺细节
3. 末尾加英文关键词如 (bone crown, rough texture, tribal craftsmanship, studio lighting, product photography, centered)
4. 必须符合剧本时代考据（${era}）
5. 每个道具 60-90 字，最多返回10个
6. **末尾必须显式标注以下渲染规范**（让用户在编辑器中能直接看到并按需修改）：
   - 构图：道具居中，无人物
   - 背景：纯白背景，棚拍灯光（Product Photography）
   - 视觉风格：${styleName}
   示例末尾："...（构图：道具居中；背景：纯白棚拍；视觉风格：${styleName}）"

返回JSON数组：[{"name":"道具名","description":"视觉描述+英文关键词+渲染规范标注"}]` },
      ], { maxTokens: 8192 });

      if (Array.isArray(aiProps)) {
        try {
          const episodes = await this.episodeRepo.find({ where: { projectId } });
          const newPropIds: string[] = [];
          for (const prop of aiProps) {
            const saved = await this.propRepo.save(this.propRepo.create({
              projectId,
              name: prop.name,
              description: prop.description || null,
              originalDescription: prop.description || null,
              episodeIds: episodes.map(e => e.id),
            }));
            newPropIds.push(saved.id);
          }
          for (const ep of episodes) {
            ep.propIds = newPropIds;
            await this.episodeRepo.save(ep);
          }
        } catch (dbErr: any) {
          if (this.isForeignKeyError(dbErr) || this.isCancelled(projectId)) {
            const exists = await this.checkProjectExists(projectId);
            if (!exists) {
              this.logger.warn(`[${projectId}] Project deleted during enhanceProps, aborting`);
              throw new Error('PIPELINE_CANCELLED');
            }
          }
          throw dbErr;
        }
        return `提取了${aiProps.length}个道具`;
      }
      return '道具提取完成';
    }

    const propsWithoutDesc = existingProps.filter(p => !p.description);
    if (propsWithoutDesc.length === 0) {
      return `已有${existingProps.length}个道具，描述完整，跳过`;
    }

    const fullScript = project.originalScript || '';
    const scriptSnippet = fullScript.length > 20000 ? fullScript.slice(0, 20000) : fullScript;

    // Build prop list with ownership context
    const allChars = await this.characterRepo.find({ where: { projectId } });
    const charIdToName = new Map(allChars.map(c => [c.id, c.name]));
    const propListWithOwners = propsWithoutDesc.map(p => {
      const owners = (p.relatedCharacterIds || [])
        .map(id => charIdToName.get(id))
        .filter(Boolean);
      const ownerStr = owners.length > 0 ? `（使用者：${owners.join('、')}，类型：${p.category || '场景道具'}）` : '';
      return `${p.name}${ownerStr}`;
    }).join('、');

    const summary = project.scriptSummary as any;
    const era = summary?.storyType || summary?.background || '未知时代';

    const descriptions = await this.llm.chatJson('artist', [
      { role: 'user', content: `你是专业的AI道具概念设计师（Prop Concept Artist）。为以下道具生成面向AI图像生成的视觉描述。

时代背景：${era}
${bibleContext ? `\n【视觉总监约束（必须严格遵守）】\n${bibleContext}\n` : ''}
道具列表：${propListWithOwners}

剧本片段：
${scriptSnippet}

要求：
1. 用 Product Photography Brief 写法：材质、表面质感、尺寸比例、色调、磨损痕迹、时代工艺细节
2. 末尾加英文关键词如 (bronze dagger, aged patina, tribal engravings, studio lighting, product photography)
3. 必须符合剧本时代考据（${era}）
4. 每个道具 60-90 字
5. 如果道具是角色配饰，描述中要体现与使用者的关系和风格匹配
6. **末尾必须显式标注以下渲染规范**（让用户在编辑器中能直接看到并按需修改）：
   - 构图：道具居中，无人物
   - 背景：纯白背景，棚拍灯光
   - 视觉风格：${styleName}
   示例末尾："...（构图：道具居中；背景：纯白棚拍；视觉风格：${styleName}）"

返回JSON对象，key是道具名，value是视觉描述字符串。` },
    ], { maxTokens: 8192 });

    if (descriptions && typeof descriptions === 'object') {
      try {
        let updated = 0;
        for (const prop of propsWithoutDesc) {
          const desc = (descriptions as Record<string, string>)[prop.name];
          if (desc) {
            const propUpdate: Record<string, any> = { description: desc };
            if (!prop.originalDescription) propUpdate.originalDescription = desc;
            await this.propRepo.update(prop.id, propUpdate);
            updated++;
          }
        }
        return `为${updated}个道具补充了描述`;
      } catch (dbErr: any) {
        if (this.isForeignKeyError(dbErr) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) {
            this.logger.warn(`[${projectId}] Project deleted during enhanceProps, aborting`);
            throw new Error('PIPELINE_CANCELLED');
          }
        }
        throw dbErr;
      }
    }

    return `已有${existingProps.length}个道具`;
  }

  // ==================== 关联 Episode 与角色/场景/道具 ====================

  private async linkEpisodeRelations(projectId: string): Promise<void> {
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    const characters = await this.characterRepo.find({
      where: { projectId },
      relations: ['appearances'],
    });
    const scenes = await this.sceneRepo.find({ where: { projectId } });
    const props = await this.propRepo.find({ where: { projectId } });

    for (const ep of episodes) {
      const charIds = characters
        .filter(c => c.appearances?.some(a => a.episodeIds?.includes(ep.id)))
        .map(c => c.id);
      const sceneIds = scenes
        .filter(s => s.episodeIds?.includes(ep.id))
        .map(s => s.id);
      const propIds = props
        .filter(p => p.episodeIds?.includes(ep.id))
        .map(p => p.id);

      await this.episodeRepo.update(ep.id, { characterIds: charIds, sceneIds, propIds });
    }
  }

  // ==================== Step 5: 音色匹配 ====================

  private async matchVoices(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Matching voices...`);
    const characters = await this.characterRepo.find({ where: { projectId } });
    const voices = await this.modai.getVoicesDoubao();

    let matchCount = 0;
    for (const char of characters) {
      if (char.voiceConfig) continue;

      const gender = char.description.includes('女') || char.description.includes('姑娘')
        || char.description.includes('小姐') || char.description.includes('妻')
        ? '女' : '男';

      const matchedVoice = voices.find((v) =>
        v.gender === gender || v.genderLabel === gender,
      );

      if (matchedVoice) {
        await this.characterRepo.update(char.id, {
          voiceConfig: {
            type: 'public',
            voiceId: matchedVoice.id,
            voiceName: matchedVoice.name || matchedVoice.id,
            gender: gender as '男' | '女',
            tags: [matchedVoice.category || '通用'],
          },
        });
        matchCount++;
      }
    }

    return `${matchCount}个角色音色已匹配`;
  }

  // ==================== Step 6: 角色形象生成 ====================

  private async generateCharacterImages(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating character images...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const styleResolved = await this.resolveVisualStyle(project.visualStyle);
    project.visualStyle = styleResolved.text;
    const styleRefImages = styleResolved.refImages;
    const anchorImage = styleResolved.anchorImage;
    const appearances = await this.appearanceRepo.find({
      where: { character: { projectId } },
      relations: ['character'],
    });

    const baseApps = appearances.filter(a => a.type === '基础形象' && !a.imageUrl);
    const variantApps = appearances.filter(a => a.type === '造型变体' && !a.imageUrl);

    let count = 0;

    // 查询角色配饰/共用道具用于设定稿配饰标注
    const sheetProps = await this.propRepo.find({ where: { projectId } });
    const sheetCharPropsMap = new Map<string, { name: string; canonicalImageUrl: string | null }[]>();
    for (const p of sheetProps) {
      if (p.category === '角色配饰' || p.category === '共用道具') {
        for (const cid of p.relatedCharacterIds || []) {
          if (!sheetCharPropsMap.has(cid)) sheetCharPropsMap.set(cid, []);
          sheetCharPropsMap.get(cid)!.push({ name: p.name, canonicalImageUrl: p.canonicalImageUrl });
        }
      }
    }

    if ((project as any).charImageMode === 'sheet') {
      // ─── 设定稿模式：一张大图包含多视角、表情、配饰 ─────────────
      for (const app of baseApps) {
        if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
        try {
          const baseDesc = `${app.character.name}: ${app.description}`;
          const charProps = sheetCharPropsMap.get(app.character.id) || [];
          const charPropNames = charProps.map(p => p.name);
          const propAnnotation = charPropNames.length > 0
            ? `配饰拆分标注（必须包含：${charPropNames.join('、')}）`
            : '配饰拆分标注';
          const propsWithCanonical = charProps.filter(p => p.canonicalImageUrl);
          const canonicalNote = propsWithCanonical.length > 0
            ? `\n配饰造型必须与标准产品图一致：${propsWithCanonical.map(p => p.name).join('、')}。`
            : '';
          const sheetSpec = app.sheetDescription || `五视图（正面、左侧、背面、右侧、3/4角度）、${propAnnotation}、8个表情、4-6套动作姿态。网格布局，纯白背景。`;
          const sheetFullPrompt = `${baseDesc}。${sheetSpec}${canonicalNote}`;
          const sheetStyleRef = anchorImage || (styleRefImages.length > 0 ? styleRefImages[0] : null);
          const sheetResults = await this.modai.withRetry(
            () => sheetStyleRef
              ? this.modai.imageToImageGpt(sheetFullPrompt, [sheetStyleRef], { size: '2560x1440' })
                  .catch(() => this.modai.textToImageGpt(sheetFullPrompt, { size: '2560x1440' }))
              : this.modai.textToImageGpt(sheetFullPrompt, { size: '2560x1440' }),
            { label: `char-sheet-${app.id}` },
          );
          if (sheetResults.length > 0) {
            await this.appearanceRepo.update(app.id, {
              characterSheetUrl: sheetResults[0].imageUrl,
              imageUrl: sheetResults[0].imageUrl,
              status: AssetStatus.COMPLETED,
            });
            // 设定稿生成后触发配饰裁切（非阻塞）
            if (charPropNames.length > 0) {
              this.extractPropsFromSheet(sheetResults[0].imageUrl, app.character.id, projectId).catch(e =>
                this.logger.warn(`[${projectId}] Sheet prop extraction failed for ${app.character.name}: ${e.message}`),
              );
            }
          }
          count++;
        } catch (err: any) {
          if (this.isForeignKeyError(err) || this.isCancelled(projectId)) {
            const exists = await this.checkProjectExists(projectId);
            if (!exists) throw new Error('PIPELINE_CANCELLED');
          }
          this.logger.warn(`Character sheet failed for ${app.id}: ${err.message}`);
          try { await this.appearanceRepo.update(app.id, { status: AssetStatus.FAILED }); } catch {}
        }
      }
    } else {
      // ─── 分开出图模式（原有逻辑） ─────────────────────────────
    for (const app of baseApps) {
      if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
      try {
        const baseDesc = `${app.character.name}: ${app.description}`;

        // 1. Front view (正视图)
        // app.description 已通过 enhanceCharacters 包含完整渲染规范（正面全身、纯白背景、视觉风格）
        // 此处不再追加任何硬编码后缀，让用户在编辑器看到的描述就是最终送图的描述
        const frontPrompt = await this.llm.generateImagePrompt(
          baseDesc,
          project.visualStyle,
          'character',
        );
        const charStyleRef = anchorImage || (styleRefImages.length > 0 ? styleRefImages[0] : null);
        const frontResults = await this.modai.withRetry(
          () => charStyleRef
            ? this.modai.imageToImageGpt(frontPrompt, [charStyleRef], { size: '1024x1536' })
                .catch(() => this.modai.textToImageGpt(frontPrompt, { size: '1024x1536' }))
            : this.modai.textToImageGpt(frontPrompt, { size: '1024x1536' }),
          { label: `char-image-front-${app.id}` },
        );
        if (frontResults.length > 0) {
          await this.appearanceRepo.update(app.id, {
            imageUrl: frontResults[0].imageUrl,
            status: AssetStatus.COMPLETED,
          });
          app.imageUrl = frontResults[0].imageUrl;
        }

        if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');

        // 2. Side view (侧视图) - img2img based on front
        const sidePrompt = await this.llm.generateImagePrompt(
          `${baseDesc}, side view, profile view, full body, same character turned 90 degrees to the side`,
          project.visualStyle,
          'character',
        );
        try {
          // 衍生视图的"侧视/背视/特写"是视图本身的语义属性，保留在 prompt 里；
          // 但白底等渲染规范已包含在 baseDesc（enhance 写入），不再追加
          const sideInputImages = app.imageUrl ? [app.imageUrl!] : (anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []));
          const sideResults = sideInputImages.length > 0
            ? await this.modai.withRetry(
                () => this.modai.imageToImageGpt(sidePrompt, sideInputImages, { size: '1024x1536' })
                        .catch(() => this.modai.textToImageGpt(sidePrompt, { size: '1024x1536' })),
                { label: `char-image-side-${app.id}` },
              )
            : await this.modai.withRetry(
                () => this.modai.textToImageGpt(sidePrompt, { size: '1024x1536' }),
                { label: `char-image-side-${app.id}` },
              );
          if (sideResults.length > 0) {
            await this.appearanceRepo.update(app.id, { sideImageUrl: sideResults[0].imageUrl });
          }
        } catch (e: any) {
          this.logger.warn(`Side view failed for ${app.id}: ${e.message}`);
        }

        if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');

        // 3. Back view (后视图) - img2img based on front
        const backPrompt = await this.llm.generateImagePrompt(
          `${baseDesc}, back view, rear view, full body, same character seen from behind showing back of head and clothing details`,
          project.visualStyle,
          'character',
        );
        try {
          const backFullPrompt = backPrompt;
          const backInputImages = app.imageUrl ? [app.imageUrl!] : (anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []));
          const backResults = backInputImages.length > 0
            ? await this.modai.withRetry(
                () => this.modai.imageToImageGpt(backFullPrompt, backInputImages, { size: '1024x1536' })
                        .catch(() => this.modai.textToImageGpt(backFullPrompt, { size: '1024x1536' })),
                { label: `char-image-back-${app.id}` },
              )
            : await this.modai.withRetry(
                () => this.modai.textToImageGpt(backFullPrompt, { size: '1024x1536' }),
                { label: `char-image-back-${app.id}` },
              );
          if (backResults.length > 0) {
            await this.appearanceRepo.update(app.id, { backImageUrl: backResults[0].imageUrl });
          }
        } catch (e: any) {
          this.logger.warn(`Back view failed for ${app.id}: ${e.message}`);
        }

        if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');

        // 4. Face closeup (面部特写) - img2img based on front
        const facePrompt = await this.llm.generateImagePrompt(
          `${baseDesc}, close-up portrait, head and shoulders only, facial features detail, looking at camera`,
          project.visualStyle,
          'character',
        );
        try {
          const faceFullPrompt = facePrompt;
          const faceInputImages = app.imageUrl ? [app.imageUrl!] : (anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []));
          const faceResults = faceInputImages.length > 0
            ? await this.modai.withRetry(
                () => this.modai.imageToImageGpt(faceFullPrompt, faceInputImages, { size: '1024x1536' })
                        .catch(() => this.modai.textToImageGpt(faceFullPrompt, { size: '1024x1536' })),
                { label: `char-image-face-${app.id}` },
              )
            : await this.modai.withRetry(
                () => this.modai.textToImageGpt(faceFullPrompt, { size: '1024x1536' }),
                { label: `char-image-face-${app.id}` },
              );
          if (faceResults.length > 0) {
            await this.appearanceRepo.update(app.id, { faceCloseupUrl: faceResults[0].imageUrl });
          }
        } catch (e: any) {
          this.logger.warn(`Face closeup failed for ${app.id}: ${e.message}`);
        }

        count++;
      } catch (err: any) {
        if (this.isForeignKeyError(err) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) throw new Error('PIPELINE_CANCELLED');
        }
        this.logger.warn(`Base character image failed for ${app.id}: ${err.message}`);
        try { await this.appearanceRepo.update(app.id, { status: AssetStatus.FAILED }); } catch {}
      }
    }
    } // end separate mode

    for (const app of variantApps) {
      if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
      try {
        const baseApp = appearances.find(
          a => a.characterId === app.characterId && a.type === '基础形象',
        );

        const basePrompt = await this.llm.generateImagePrompt(
          `${app.character.name}: ${app.description}`,
          project.visualStyle,
          'character',
        );
        const prompt = baseApp?.imageUrl
          ? `${basePrompt}. CRITICAL: Keep exactly the same face, facial features, eye shape, face shape, hairstyle, hair color, body proportions as the reference image. Only change the outfit/costume.`
          : basePrompt;

        let results: { imageUrl: string }[];
        const variantInputImages = baseApp?.imageUrl ? [baseApp.imageUrl!] : (anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []));
        if (variantInputImages.length > 0) {
          results = await this.modai.withRetry(
            () => this.modai.imageToImageGpt(prompt, variantInputImages, { size: '1024x1536' })
                    .catch(() => this.modai.textToImageGpt(prompt, { size: '1024x1536' })),
            { label: `char-image-variant-${app.id}` },
          );
        } else {
          results = await this.modai.withRetry(
            () => this.modai.textToImageGpt(prompt, { size: '1024x1536' }),
            { label: `char-image-variant-fallback-${app.id}` },
          );
        }

        if (results.length > 0) {
          await this.appearanceRepo.update(app.id, {
            imageUrl: results[0].imageUrl,
            status: AssetStatus.COMPLETED,
          });
          count++;
        }
      } catch (err: any) {
        if (this.isForeignKeyError(err) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) throw new Error('PIPELINE_CANCELLED');
        }
        this.logger.warn(`Variant character image failed for ${app.id}: ${err.message}`);
        try { await this.appearanceRepo.update(app.id, { status: AssetStatus.FAILED }); } catch {}
      }
    }

    return `${count}张角色形象已生成（${baseApps.length}基础 + ${variantApps.length}变体）`;
  }

  // ==================== Step 7: 场景图生成 ====================

  private async generateSceneImages(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating scene images (Location-first cascade)...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const styleResolved = await this.resolveVisualStyle(project.visualStyle);
    project.visualStyle = styleResolved.text;
    const styleRefImages = styleResolved.refImages;
    const anchorImage = styleResolved.anchorImage;

    const locations = await this.locationRepo.find({ where: { projectId } });
    const scenes = await this.sceneRepo.find({ where: { projectId }, relations: ['location'] });
    const sceneStyleRef = anchorImage || (styleRefImages.length > 0 ? styleRefImages[0] : null);

    let count = 0;

    // ── Step 1: 为每个 Location 生成背景板（canonical image）──
    // 外景优先，内景用外景背景板作 img2img 参考
    const exteriorLocs = locations.filter(l => l.locationType === '外' || l.locationType === '内外');
    const interiorLocs = locations.filter(l => l.locationType === '内');
    const otherLocs = locations.filter(l => !l.locationType || !['外', '内', '内外'].includes(l.locationType));

    const generateLocationPlate = async (loc: typeof locations[0], referenceUrl?: string | null) => {
      if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
      if (loc.canonicalImageUrl) return;

      const plateDesc = loc.fixedDescription || loc.name;
      const platePrompt = await this.llm.generateImagePrompt(
        `${plateDesc}，无人物，中性日光，establishing shot，wide environment overview，纯环境背景板`,
        project.visualStyle,
        'scene',
      );
      const refImage = referenceUrl || sceneStyleRef;
      try {
        const plateResults = await this.modai.withRetry(
          () => refImage
            ? this.modai.imageToImageGpt(platePrompt, [refImage], { size: '1792x1024' })
                .catch(() => this.modai.textToImageGpt(platePrompt, { size: '1792x1024' }))
            : this.modai.textToImageGpt(platePrompt, { size: '1792x1024' }),
          { label: `loc-plate-${loc.id}` },
        );
        if (plateResults.length > 0) {
          loc.canonicalImageUrl = plateResults[0].imageUrl;
          await this.locationRepo.save(loc);
          count++;
          this.logger.log(`[${projectId}] Location plate generated: ${loc.name}`);
        }
      } catch (e: any) {
        this.logger.warn(`Location plate failed for ${loc.name}: ${e.message}`);
      }
    };

    // 外景 + 无类型先生成
    for (const loc of [...exteriorLocs, ...otherLocs]) {
      await generateLocationPlate(loc);
    }

    // 内景：查找同名外景背景板作参考
    for (const loc of interiorLocs) {
      const matchingExterior = exteriorLocs.find(el => el.name === loc.name);
      await generateLocationPlate(loc, matchingExterior?.canonicalImageUrl);
    }

    // ── Step 1b: 为每个 Location 生成鸟瞰图 ──
    for (const loc of locations) {
      if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
      if (loc.birdEyeUrl || !loc.canonicalImageUrl) continue;

      const plateDesc = loc.fixedDescription || loc.name;
      const birdPrompt = await this.llm.generateImagePrompt(
        `${plateDesc}, bird's-eye view, aerial perspective, top-down angle, establishing shot`,
        project.visualStyle,
        'scene',
      );
      try {
        const birdResults = await this.modai.withRetry(
          () => this.modai.imageToImageGpt(birdPrompt, [loc.canonicalImageUrl!], { size: '1792x1024' })
              .catch(() => this.modai.textToImageGpt(birdPrompt, { size: '1792x1024' })),
          { label: `loc-birdeye-${loc.id}` },
        );
        if (birdResults.length > 0) {
          loc.birdEyeUrl = birdResults[0].imageUrl;
          await this.locationRepo.save(loc);
          count++;
        }
      } catch (e: any) {
        this.logger.warn(`Location bird-eye failed for ${loc.name}: ${e.message}`);
      }
    }

    // ── Step 2: 为每个 Scene 实例生成图片（从 Location 背景板派生）──
    for (const scene of scenes) {
      if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
      try {
        const loc = scene.location || locations.find(l => l.id === scene.locationId);

        // 2a. 场景鸟瞰图（继承 Location 鸟瞰或背景板）
        const existingBird = await this.sceneAssetRepo.findOne({ where: { sceneId: scene.id, viewType: 'bird-eye' } });
        let birdEyeUrl: string | null = existingBird?.imageUrl || null;

        if (!birdEyeUrl) {
          const locPlate = loc?.canonicalImageUrl || null;
          const instanceDesc = scene.instanceDescription || '';
          const fullDesc = instanceDesc
            ? `${scene.description}。场景氛围：${instanceDesc}`
            : scene.description;
          const birdPrompt = await this.llm.generateImagePrompt(
            `${fullDesc}, bird's-eye view, aerial perspective, establishing shot`,
            project.visualStyle,
            'scene',
          );
          const birdRef = locPlate || loc?.birdEyeUrl || sceneStyleRef;
          const birdResults = await this.modai.withRetry(
            () => birdRef
              ? this.modai.imageToImageGpt(birdPrompt, [birdRef], { size: '1792x1024' })
                  .catch(() => this.modai.textToImageGpt(birdPrompt, { size: '1792x1024' }))
              : this.modai.textToImageGpt(birdPrompt, { size: '1792x1024' }),
            { label: `scene-birdeye-${scene.id}` },
          );
          if (birdResults.length > 0) {
            birdEyeUrl = birdResults[0].imageUrl;
            await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
              sceneId: scene.id,
              name: '鸟瞰',
              imageUrl: birdEyeUrl,
              viewType: 'bird-eye',
              status: AssetStatus.COMPLETED,
            }));
            count++;
          }
        }

        if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');

        // 2b. 720 全景图
        const existingPano = await this.sceneAssetRepo.findOne({
          where: [
            { sceneId: scene.id, viewType: 'panorama-720' },
            { sceneId: scene.id, viewType: 'panoramic' },
          ],
        });
        if (existingPano?.imageUrl) continue;

        const panoPromptFull = PANORAMA_SPEC;
        const panoRefImage = birdEyeUrl
          || loc?.canonicalImageUrl
          || anchorImage
          || (styleRefImages.length > 0 ? styleRefImages[0] : null);
        try {
          const panoResults = await this.modai.withRetry(
            () => panoRefImage
              ? this.modai.imageToImageGpt(panoPromptFull, [panoRefImage], { size: '2560x1280' })
                  .catch(() => this.modai.textToImageGpt(panoPromptFull, { size: '2560x1280' }))
              : this.modai.textToImageGpt(panoPromptFull, { size: '2560x1280' }),
            { label: `scene-pano-${scene.id}` },
          );
          if (panoResults.length > 0) {
            await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
              sceneId: scene.id,
              name: '720全景',
              imageUrl: panoResults[0].imageUrl,
              viewType: 'panorama-720',
              description: panoPromptFull,
              lastPrompt: panoPromptFull,
              status: AssetStatus.COMPLETED,
            }));
            count++;
          }
        } catch (e: any) {
          this.logger.warn(`Panorama failed for scene ${scene.id}: ${e.message}`);
        }
      } catch (err: any) {
        if (this.isForeignKeyError(err) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) throw new Error('PIPELINE_CANCELLED');
        }
        this.logger.warn(`Scene image failed for ${scene.id}: ${err.message}`);
      }
    }

    return `${count}张场景图已生成（${locations.length}个地点背景板 + ${scenes.length}个场景实例）`;
  }

  // ==================== Step 8: 道具图生成 ====================

  private async generatePropImages(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating prop images...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const styleResolved = await this.resolveVisualStyle(project.visualStyle);
    project.visualStyle = styleResolved.text;
    const styleRefImages = styleResolved.refImages;
    const anchorImage = styleResolved.anchorImage;
    const props = await this.propRepo.find({ where: { projectId } });

    // Pre-load related characters with appearances for reference
    const characters = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
    const charMap = new Map(characters.map(c => [c.id, c]));

    let count = 0;
    for (const prop of props) {
      if (this.isCancelled(projectId)) throw new Error('PIPELINE_CANCELLED');
      try {
        let ownerContext = '';
        let referenceImageUrl: string | null = null;

        // 参考图优先级：裁切图 > 设定稿 > 角色正视图
        if (prop.sourceSheetCropUrl) {
          referenceImageUrl = prop.sourceSheetCropUrl;
        }

        const isShared = prop.category === '共用道具';
        const isAccessory = prop.category === '角色配饰' || isShared;

        if (isAccessory && prop.relatedCharacterIds?.length > 0) {
          const ownerDescs: string[] = [];
          for (const charId of prop.relatedCharacterIds) {
            const char = charMap.get(charId);
            if (!char) continue;
            const baseApp = char.appearances?.find(a => a.type === '基础形象');
            if (baseApp) {
              ownerDescs.push(`${char.name}（${char.description?.slice(0, 80) || ''}）`);
              if (!referenceImageUrl) {
                referenceImageUrl = baseApp.characterSheetUrl || baseApp.imageUrl || null;
              }
            }
          }
          if (ownerDescs.length > 0) {
            ownerContext = isShared
              ? `\n此道具为共用道具，多个角色共享使用：${ownerDescs.join('、')}。描述物件本身固有外观，不随持有者变化。独立物件，纯白背景。`
              : `\n此道具为角色配饰，使用者：${ownerDescs.join('、')}。生成时确保道具风格与角色形象一致。`;
          }
        }

        const prompt = await this.llm.generateImagePrompt(
          prop.description + ownerContext,
          project.visualStyle,
          'prop',
        );

        let results;
        const propStyleRef = anchorImage || (styleRefImages.length > 0 ? styleRefImages[0] : null);
        const propInputImages = referenceImageUrl ? [referenceImageUrl] : (propStyleRef ? [propStyleRef] : []);
        if (propInputImages.length > 0) {
          results = await this.modai.withRetry(
            () => this.modai.imageToImageGpt(prompt, propInputImages, { size: '1024x1536' })
                    .catch(() => this.modai.textToImageGpt(prompt, { size: '1024x1536' })),
            { label: `prop-image-${prop.id}` },
          );
        } else {
          results = await this.modai.withRetry(
            () => this.modai.textToImageGpt(prompt, { size: '1024x1536' }),
            { label: `prop-image-${prop.id}` },
          );
        }

        if (results.length > 0) {
          const mainUrl = results[0].imageUrl;
          await this.propAssetRepo.save(this.propAssetRepo.create({
            propId: prop.id,
            name: `${prop.name}-主图`,
            imageUrl: mainUrl,
            status: AssetStatus.COMPLETED,
          }));
          if (!prop.canonicalImageUrl) {
            prop.canonicalImageUrl = mainUrl;
            await this.propRepo.save(prop);
          }
          count++;
        }
      } catch (err: any) {
        if (this.isForeignKeyError(err) || this.isCancelled(projectId)) {
          const exists = await this.checkProjectExists(projectId);
          if (!exists) throw new Error('PIPELINE_CANCELLED');
        }
        this.logger.warn(`Prop image failed for ${prop.id}: ${err.message}`);
      }
    }

    return `${count}张道具图已生成`;
  }

  // ==================== Step 9: 分镜拆解 ====================

  private async generateStoryboards(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating storyboards via Claude...`);
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    const characters = await this.characterRepo.find({ where: { projectId } });
    const scenes = await this.sceneRepo.find({ where: { projectId } });

    let totalShots = 0;
    const failedEpisodes: { number: number; error: string }[] = [];

    for (const episode of episodes) {
      if (!episode.scriptContent) continue;

      // 跳过已生成的集，避免重试时重复
      const existing = await this.shotRepo.count({ where: { episodeId: episode.id } });
      if (existing > 0) {
        totalShots += existing;
        continue;
      }

      let shots: any[];
      try {
        shots = await this.llm.generateStoryboard(
          episode.scriptContent,
          characters,
          scenes,
        );
      } catch (err: any) {
        this.logger.error(`[${projectId}] Episode ${episode.number} storyboard failed: ${err.message}`);
        failedEpisodes.push({ number: episode.number, error: err.message });
        continue;
      }

      if (!Array.isArray(shots) || shots.length === 0) {
        this.logger.warn(`[${projectId}] Episode ${episode.number} returned empty storyboard`);
        failedEpisodes.push({ number: episode.number, error: '返回结果为空' });
        continue;
      }

      const subCutCounters = new Map<string, number>();
      for (const shot of shots) {
        const sn = shot.sceneNumber || 1;
        const cn = shot.cutNumber || shot.order;
        const key = `${sn}-${cn}`;
        const count = (subCutCounters.get(key) || 0) + 1;
        subCutCounters.set(key, count);
        const subCut = String.fromCharCode(96 + count); // a, b, c...
        const shotLabel = `S${String(sn).padStart(2, '0')}-C${String(cn).padStart(2, '0')}-${subCut}`;

        const cs = shot.cameraSetup;
        const validCameraSetup =
          cs && typeof cs.azimuth === 'number' && typeof cs.elevation === 'number' && typeof cs.distance === 'number'
            ? {
                azimuth: ((cs.azimuth % 360) + 360) % 360,
                elevation: Math.max(-30, Math.min(60, cs.elevation)),
                distance: Math.max(0.6, Math.min(1.4, cs.distance)),
              }
            : null;

        await this.shotRepo.save(this.shotRepo.create({
          episodeId: episode.id,
          order: shot.order,
          sceneNumber: sn,
          cutNumber: cn,
          subCut,
          shotLabel,
          description: shot.description,
          characterIds: shot.characterIds || [],
          sceneId: shot.sceneId || null,
          shotType: shot.shotType || '中景',
          cameraMovement: shot.cameraMovement || '固定',
          colorMood: shot.colorMood || '明亮',
          duration: shot.duration || 3,
          dialogue: shot.dialogue || null,
          narration: shot.narration || null,
          soundEffects: shot.soundEffects || [],
          bgmNote: shot.bgmNote || '',
          transition: shot.transition || '硬切',
          cameraSetup: validCameraSetup,
          characterOverlays: [],
          status: AssetStatus.PENDING,
        }));
        totalShots++;
      }
    }

    if (failedEpisodes.length > 0 && totalShots === 0) {
      throw new Error(
        `所有集分镜生成失败：${failedEpisodes.map(f => `第${f.number}集(${f.error})`).join('；')}`,
      );
    }

    if (failedEpisodes.length > 0) {
      return `${totalShots}个分镜已拆解，${failedEpisodes.length}集失败：${failedEpisodes.map(f => `第${f.number}集`).join('、')}`;
    }
    return `${totalShots}个分镜已拆解`;
  }

  // ==================== Step 10: 分镜画面生成 ====================

  private async generateShotImages(projectId: string, userId?: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating shot images...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const styleResolved = await this.resolveVisualStyle(project.visualStyle);
    project.visualStyle = styleResolved.text;
    const styleRefImages = styleResolved.refImages;
    const anchorImage = styleResolved.anchorImage;
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    const shots = await this.shotRepo.find({
      where: episodes.map((e) => ({ episodeId: e.id })),
    });

    const characters = await this.characterRepo.find({
      where: { projectId },
      relations: ['appearances'],
    });

    // 预先加载所有场景及其全景图，供 fallback 使用
    const sceneList = await this.sceneRepo.find({
      where: { projectId },
      relations: ['assets'],
    });
    const panoramaByScene = new Map<string, string>();
    for (const sc of sceneList) {
      const pano = (sc.assets || []).find((a: any) => (a.viewType === 'panorama-720' || a.viewType === 'panoramic') && a.imageUrl);
      if (pano) panoramaByScene.set(sc.id, pano.imageUrl);
    }

    const MAX_REFS = 5;

    let count = 0;
    for (const shot of shots) {
      if (shot.imageUrl) continue;

      // 标记开始生成 + WS 推送
      await this.shotRepo.update(shot.id, { status: AssetStatus.GENERATING });
      if (userId) {
        this.wsService.sendAssetUpdate(userId, {
          projectId,
          assetType: 'storyboard' as any,
          assetId: shot.id,
          status: 'generating',
        });
      }

      try {
        const charRefs = shot.characterIds
          .map((cid) => characters.find((c) => c.id === cid))
          .filter(Boolean)
          .map((c) => c!.appearances?.[0]?.imageUrl)
          .filter(Boolean) as string[];

        // 背景参考优先级：取景器合成图 > 场景全景图 > 风格参考图
        const bgRef =
          shot.backgroundCropUrl
          || (shot.sceneId && panoramaByScene.get(shot.sceneId))
          || anchorImage
          || (styleRefImages.length > 0 ? styleRefImages[0] : null);

        const prompt = await this.llm.generateImagePrompt(
          shot.description,
          project.visualStyle,
          'shot',
          {
            shotType: shot.shotType,
            cameraMovement: shot.cameraMovement,
            colorMood: shot.colorMood,
          },
        );

        // 取景器合成图已经包含背景+角色摆位，AI 只需细化质感
        // 否则按 [背景, 角色1, 角色2] 顺序拼参考图
        const shotInputImages: string[] = shot.backgroundCropUrl
          ? [shot.backgroundCropUrl]
          : ([bgRef, ...charRefs].filter(Boolean) as string[]).slice(0, MAX_REFS);

        let results;
        const shotSize = project.aspectRatio === '9:16' ? '1024x1536' : '1536x1024';
        if (shotInputImages.length > 0) {
          results = await this.modai.imageToImageGpt(prompt, shotInputImages, { size: shotSize })
            .catch(() => this.modai.textToImageGpt(prompt, { size: shotSize }));
        } else {
          results = await this.modai.textToImageGpt(prompt, { size: shotSize });
        }

        if (results.length > 0) {
          await this.shotRepo.update(shot.id, {
            imageUrl: results[0].imageUrl,
            status: AssetStatus.COMPLETED,
          });
          count++;
          if (userId) {
            this.wsService.sendAssetUpdate(userId, {
              projectId,
              assetType: 'storyboard' as any,
              assetId: shot.id,
              status: 'completed',
              imageUrl: results[0].imageUrl,
            });
          }
        }
      } catch (err: any) {
        this.logger.warn(`Shot image failed for ${shot.id}: ${err.message}`);
        await this.shotRepo.update(shot.id, { status: AssetStatus.FAILED, errorMessage: err?.message || 'shot 画面生成失败' } as any);
        if (userId) {
          this.wsService.sendAssetUpdate(userId, {
            projectId,
            assetType: 'storyboard' as any,
            assetId: shot.id,
            status: 'failed',
            errorMessage: err?.message,
          });
        }
      }
    }

    return `${count}张分镜画面已生成`;
  }

  // ==================== Step 11: 视频片段生成 ====================

  private async generateShotVideos(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Generating shot videos via Seedance...`);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    const shots = await this.shotRepo.find({
      where: episodes.map((e) => ({ episodeId: e.id })),
    });

    let count = 0;
    const batchSize = 3;

    for (let i = 0; i < shots.length; i += batchSize) {
      const batch = shots.slice(i, i + batchSize);
      const tasks = batch.map(async (shot) => {
        if (shot.videoUrl) return;
        if (!shot.imageUrl) return;

        try {
          const motionMap: Record<string, string> = {
            '固定': '镜头静止固定',
            '推进': '镜头缓缓推进 dolly-in',
            '拉远': '镜头缓缓拉远 dolly-out',
            '左摇': '镜头向左摇 pan left',
            '右摇': '镜头向右摇 pan right',
            '跟踪': '镜头跟随主体 tracking',
            '环绕': '镜头环绕主体 orbit',
            '手持': '手持镜头轻微晃动 handheld',
          };
          const motionHint = motionMap[shot.cameraMovement] || '';
          const videoPrompt = motionHint ? `${motionHint}。${shot.description}` : shot.description;
          const submitResult = await this.modai.imageToVideoSeedance(
            videoPrompt,
            [shot.imageUrl],
            { aspectRatio: project.aspectRatio, duration: -1, resolution: '1080p' },
          );

          const resultFiles = await this.modai.waitForTask(
            () => this.modai.pollSeedanceTask(submitResult.taskId),
            { intervalMs: 10_000, timeoutMs: 300_000 },
          );

          if (resultFiles.length > 0) {
            await this.shotRepo.update(shot.id, { videoUrl: resultFiles[0] });
            count++;
          }
        } catch (err) {
          this.logger.warn(`Video gen failed for shot ${shot.id}: ${err.message}`);
        }
      });

      await Promise.all(tasks);
    }

    return `${count}段视频已生成`;
  }

  // ==================== Step 12: 合成 ====================

  private async composeVideos(projectId: string): Promise<string> {
    this.logger.log(`[${projectId}] Composing final videos...`);
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });
    const characters = await this.characterRepo.find({ where: { projectId } });

    let composedCount = 0;

    for (const episode of episodes) {
      const shots = await this.shotRepo.find({
        where: { episodeId: episode.id },
        order: { order: 'ASC' },
      });

      if (shots.length === 0 || shots.every((s) => !s.videoUrl)) continue;

      try {
        const dialogueSegments: string[] = [];
        const sfxFiles: { path: string; startTime: number }[] = [];
        let currentTime = 0;

        for (const shot of shots) {
          if (shot.dialogue) {
            const char = characters.find((c) => shot.characterIds.includes(c.id));
            const voiceProvider = char?.voiceConfig?.provider;
            const voiceId = char?.voiceConfig?.voiceId || 'zh_female_vv_uranus_bigtts';

            if (voiceProvider === 'indextts' && voiceId) {
              try {
                const idxResult = await this.indextts.synthesizeWithRef(
                  await this.getIndexttsRefPath(voiceId),
                  shot.dialogue,
                );
                dialogueSegments.push(idxResult.audioUrl);
              } catch (err: any) {
                this.logger.warn(`[Pipeline] IndexTTS synth failed for ${voiceId}: ${err.message}, falling back to Doubao`);
                const ttsResult = await this.modai.textToSpeechDoubao(shot.dialogue, 'zh_female_vv_uranus_bigtts');
                if (ttsResult.resultFiles.length > 0) {
                  dialogueSegments.push(ttsResult.resultFiles[0]);
                }
              }
            } else {
              const ttsResult = await this.modai.textToSpeechDoubao(shot.dialogue, voiceId);
              if (ttsResult.resultFiles.length > 0) {
                dialogueSegments.push(ttsResult.resultFiles[0]);
              }
            }
          }

          if (shot.soundEffects.length > 0) {
            const englishSfx = await this.llm.translateToEnglishSfx(shot.soundEffects);
            for (const sfxPrompt of englishSfx) {
              try {
                const sfxResult = await this.modai.textToSoundEffect(sfxPrompt, {
                  durationSeconds: Math.min(shot.duration, 5),
                });
                if (sfxResult.resultFiles.length > 0) {
                  sfxFiles.push({ path: sfxResult.resultFiles[0], startTime: currentTime });
                }
              } catch {}
            }
          }
          currentTime += shot.duration;
        }

        let bgmUrl: string | undefined;
        const firstBgmNote = shots.find((s) => s.bgmNote)?.bgmNote;
        if (firstBgmNote) {
          try {
            const musicResult = await this.modai.generateMusic(firstBgmNote, { isInstrumental: true });
            const musicFiles = await this.modai.waitForTask(
              () => this.modai.pollMusicStatus(musicResult.taskId),
              { intervalMs: 8_000, timeoutMs: 120_000 },
            );
            if (musicFiles.length > 0) bgmUrl = musicFiles[0];
          } catch (err) {
            this.logger.warn(`BGM generation failed for ep ${episode.number}: ${err.message}`);
          }
        }

        const videoSegments = shots
          .filter((s) => s.videoUrl)
          .map((s) => ({ path: s.videoUrl!, duration: s.duration }));

        const subtitles = shots
          .filter((s) => s.dialogue)
          .reduce((acc, shot) => {
            const prevDuration = shots
              .filter((s) => s.order < shot.order && s.videoUrl)
              .reduce((sum, s) => sum + s.duration, 0);
            acc.push({
              text: shot.dialogue!,
              startTime: prevDuration,
              endTime: prevDuration + shot.duration,
            });
            return acc;
          }, [] as { text: string; startTime: number; endTime: number }[]);

        const outputPath = path.join(this.outputDir, `${projectId}_ep${episode.number}.mp4`);

        await this.ffmpeg.composeEpisode({
          videoSegments,
          dialogueTrack: dialogueSegments[0],
          bgmTrack: bgmUrl,
          soundEffects: sfxFiles,
          subtitles,
          outputPath,
        });

        const videoBuffer = await fs.readFile(outputPath);
        const key = await this.fileService.upload(
          videoBuffer,
          `ep${episode.number}.mp4`,
          `projects/${projectId}/videos`,
          'video/mp4',
        );
        const videoUrl = this.fileService.getPublicUrl(key);

        await this.episodeRepo.update(episode.id, {
          videoUrl,
          status: AssetStatus.COMPLETED,
        });

        await fs.unlink(outputPath).catch(() => {});
        composedCount++;
      } catch (err) {
        this.logger.error(`Composition failed for ep ${episode.number}: ${err.message}`);
        await this.episodeRepo.update(episode.id, { status: AssetStatus.FAILED });
      }
    }

    return `${composedCount}集视频已合成`;
  }

  // ==================== 单步重试 ====================

  async retrySingleStage(projectId: string, userId: string, stageId: string): Promise<{ success: boolean; detail?: string }> {
    this.logger.log(`[${projectId}] Retrying stage: ${stageId}`);

    const stageFnMap: Record<string, () => Promise<string>> = {
      'bible': () => this.generateStoryBible(projectId),
      'outline': () => this.generateStoryOutline(projectId),
      'script': () => this.generateScript(projectId),
      'structurize': () => this.structurizeEpisodes(projectId, userId),
      'characters': () => this.enhanceCharacters(projectId),
      'scenes': () => this.enhanceScenes(projectId),
      'props': () => this.enhanceProps(projectId),
      'voice': () => this.matchVoices(projectId),
      'char-images': () => this.generateCharacterImages(projectId),
      'scene-images': () => this.generateSceneImages(projectId),
      'prop-images': () => this.generatePropImages(projectId),
      'storyboard': () => this.generateStoryboards(projectId),
      'shot-images': () => this.generateShotImages(projectId),
      'video-gen': () => this.generateShotVideos(projectId),
      'compose': () => this.composeVideos(projectId),
    };

    const fn = stageFnMap[stageId];
    if (!fn) {
      return { success: false, detail: `未知阶段: ${stageId}` };
    }

    this.wsService.sendPipelineProgress(userId, {
      projectId,
      stage: stageId,
      stageIndex: PIPELINE_STAGES.findIndex((s) => s.id === stageId),
      totalStages: PIPELINE_STAGES.length,
      status: 'running',
    });

    try {
      const detail = await fn();
      this.wsService.sendPipelineProgress(userId, {
        projectId,
        stage: stageId,
        stageIndex: PIPELINE_STAGES.findIndex((s) => s.id === stageId),
        totalStages: PIPELINE_STAGES.length,
        status: 'done',
        detail,
      });
      return { success: true, detail };
    } catch (err: any) {
      this.wsService.sendPipelineProgress(userId, {
        projectId,
        stage: stageId,
        stageIndex: PIPELINE_STAGES.findIndex((s) => s.id === stageId),
        totalStages: PIPELINE_STAGES.length,
        status: 'failed',
        detail: err.message,
      });
      return { success: false, detail: err.message };
    }
  }

  private async generateImageWithModel(
    prompt: string,
    model: string | undefined,
    options: { size?: string; srefUrl?: string } = {},
  ): Promise<{ imageUrl: string }[]> {
    const { size = '1024x1536' } = options;
    switch (model) {
      case 'doubao': {
        const [w, h] = size.split('x').map(Number);
        return this.modai.textToImageDoubao(prompt, { width: w, height: h });
      }
      case 'gemini': {
        const ar = size === '1024x1024' ? '1:1' : (size === '1792x1024' || size === '1536x1024') ? '16:9' : '9:16';
        return this.modai.textToImageGemini(prompt, { aspectRatio: ar });
      }
      case 'midjourney': {
        const ar = size === '1024x1024' ? '1:1' : (size === '1792x1024' || size === '1536x1024') ? '16:9' : '9:16';
        const srefSuffix = options.srefUrl ? ` --sref ${options.srefUrl}` : '';
        const mjPrompt = `${prompt} --ar ${ar}${srefSuffix}`;
        const { taskId } = await this.modai.textToImageMJ(mjPrompt);
        const resultFiles = await this.modai.waitForTask(
          () => this.modai.pollMJTask(taskId),
          { intervalMs: 10000, timeoutMs: 600_000 },
        );
        return resultFiles.map(url => ({ imageUrl: url }));
      }
      case 'gpt-image':
      default:
        return this.modai.textToImageGpt(prompt, { size });
    }
  }

  private async img2imgWithModel(
    prompt: string,
    inputUrls: string[],
    model: string | undefined,
    options: { size?: string; srefUrl?: string } = {},
  ): Promise<{ imageUrl: string }[]> {
    const { size = '1024x1536' } = options;
    if (model === 'midjourney') {
      return this.generateImageWithModel(prompt, model, { size, srefUrl: options.srefUrl || inputUrls[0] });
    }
    if (!model || model === 'gpt-image') {
      return this.modai.imageToImageGpt(prompt, inputUrls, { size });
    }
    return this.generateImageWithModel(prompt, model, { size });
  }

  private async generateSceneMultiViews(
    sceneId: string,
    scene: any,
    mainImageUrl: string,
    visualStyle: string,
    imageModel?: string,
    parentAssetId?: string,
    options: { skipExisting?: boolean } = {},
  ): Promise<void> {
    const { skipExisting = false } = options;
    const views = [
      { viewType: 'medium', label: '中景', prompt: `medium shot of the same scene: ${scene.description}, closer perspective showing details` },
      { viewType: 'closeup', label: '特写', prompt: `close-up detail shot of the same scene: ${scene.description}, focusing on key element, macro detail` },
      { viewType: 'distant', label: '远景', prompt: `distant wide shot of the same scene: ${scene.description}, far perspective, broad view showing surroundings and depth` },
    ];

    for (const view of views) {
      try {
        // 一键模式跳过已生成
        if (skipExisting) {
          const existed = await this.sceneAssetRepo.findOne({ where: { sceneId, viewType: view.viewType } });
          if (existed?.imageUrl) {
            this.logger.log(`[${sceneId}] Scene ${view.viewType} already exists, skip`);
            continue;
          }
        }

        const prompt = await this.llm.generateImagePrompt(view.prompt, visualStyle, 'scene');
        const results = await this.modai.withRetry(
          () => this.img2imgWithModel(prompt, [mainImageUrl], imageModel, { size: '1792x1024' }),
          { label: `scene-${view.viewType}-${sceneId}` },
        );
        if (results.length > 0) {
          const existing = await this.sceneAssetRepo.findOne({ where: { sceneId, viewType: view.viewType } });
          if (existing) {
            await this.sceneAssetRepo.update(existing.id, {
              imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED,
              lastPrompt: prompt, errorMessage: null, parentAssetId: parentAssetId || null,
            } as any);
          } else {
            await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
              sceneId,
              name: view.label,
              imageUrl: results[0].imageUrl,
              viewType: view.viewType,
              lastPrompt: prompt,
              status: AssetStatus.COMPLETED,
              parentAssetId: parentAssetId || null,
            }));
          }
          this.logger.log(`[${sceneId}] Scene ${view.viewType} view generated`);
        }
      } catch (err: any) {
        this.logger.warn(`[${sceneId}] Scene ${view.viewType} generation failed: ${err.message}`);
      }
    }
  }

  private async generatePropMultiViews(
    propId: string,
    prop: any,
    mainImageUrl: string,
    visualStyle: string,
    imageModel?: string,
  ): Promise<void> {
    const views = [
      { viewType: 'three-quarter', label: '侧四分之三', prompt: `three-quarter view of: ${prop.description}, rotated 45 degrees, showing depth and dimension` },
      { viewType: 'top', label: '俯视', prompt: `top-down overhead view of: ${prop.description}, bird's eye perspective, looking straight down` },
    ];

    for (const view of views) {
      try {
        const prompt = await this.llm.generateImagePrompt(view.prompt, visualStyle, 'prop');
        const results = await this.modai.withRetry(
          () => this.img2imgWithModel(prompt, [mainImageUrl], imageModel, { size: '1024x1536' }),
          { label: `prop-${view.viewType}-${propId}` },
        );
        if (results.length > 0) {
          const existing = await this.propAssetRepo.findOne({ where: { propId, viewType: view.viewType } });
          if (existing) {
            await this.propAssetRepo.update(existing.id, {
              imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED, lastPrompt: prompt, errorMessage: null,
            } as any);
          } else {
            await this.propAssetRepo.save(this.propAssetRepo.create({
              propId,
              name: `${prop.name}-${view.label}`,
              imageUrl: results[0].imageUrl,
              viewType: view.viewType,
              lastPrompt: prompt,
              status: AssetStatus.COMPLETED,
            }));
          }
          this.logger.log(`[${propId}] Prop ${view.viewType} view generated`);
        }
      } catch (err: any) {
        this.logger.warn(`[${propId}] Prop ${view.viewType} generation failed: ${err.message}`);
      }
    }
  }

  /**
   * 用 Vision AI 分析设定稿图片，识别并裁切配饰区域，保存为 prop.sourceSheetCropUrl。
   */
  private async extractPropsFromSheet(sheetUrl: string, characterId: string, projectId: string): Promise<void> {
    const props = await this.propRepo.find({ where: { projectId } });
    const charProps = props.filter(p =>
      (p.category === '角色配饰' || p.category === '共用道具') &&
      p.relatedCharacterIds?.includes(characterId),
    );
    if (charProps.length === 0) return;

    const propNames = charProps.map(p => p.name);
    this.logger.log(`[${projectId}] Extracting ${propNames.length} props from sheet for character ${characterId}`);

    try {
      const bboxResult = await this.llm.chatJson('artist', [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: { url: sheetUrl },
            },
            {
              type: 'text',
              text: `分析这张角色设定稿图片，找出以下配饰/道具的位置。每个道具返回其在图片中的边界框（bounding box），坐标用百分比表示（0-100）。

需要识别的配饰：${propNames.join('、')}

如果某个配饰在设定稿中不可见或无法识别，skip 该项。
优先识别"配饰拆分"区域中的独立道具图（通常在设定稿右侧或下方的网格区域）。

返回 JSON 数组：[{"name":"道具名","x":左上角x%,"y":左上角y%,"width":宽度%,"height":高度%,"confidence":"high|medium|low"}]
只返回 confidence 为 high 或 medium 的结果。`,
            },
          ] as any,
        },
      ], { maxTokens: 2048 });

      if (!Array.isArray(bboxResult) || bboxResult.length === 0) {
        this.logger.log(`[${projectId}] No props detected in sheet`);
        return;
      }

      for (const bbox of bboxResult) {
        const prop = charProps.find(p => p.name === bbox.name);
        if (!prop || !bbox.x || !bbox.y || !bbox.width || !bbox.height) continue;
        if (bbox.confidence === 'low') continue;

        try {
          const cropUrl = await this.cropImageRegion(sheetUrl, {
            x: bbox.x / 100,
            y: bbox.y / 100,
            width: bbox.width / 100,
            height: bbox.height / 100,
          });
          if (cropUrl) {
            prop.sourceSheetCropUrl = cropUrl;
            await this.propRepo.save(prop);
            this.logger.log(`[${projectId}] Prop "${prop.name}" crop saved from sheet`);
          }
        } catch (cropErr: any) {
          this.logger.warn(`[${projectId}] Crop failed for prop "${prop.name}": ${cropErr.message}`);
        }
      }
    } catch (err: any) {
      this.logger.warn(`[${projectId}] Sheet prop extraction Vision call failed: ${err.message}`);
    }
  }

  /**
   * 从远程图片 URL 裁切指定区域，上传并返回裁切后的 URL。
   * region 坐标为 0-1 的百分比。
   */
  private async cropImageRegion(
    imageUrl: string,
    region: { x: number; y: number; width: number; height: number },
  ): Promise<string | null> {
    try {
      const response = await fetch(imageUrl);
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());

      let sharp: any;
      try { sharp = require('sharp'); } catch { return null; }

      const metadata = await sharp(buffer).metadata();
      if (!metadata.width || !metadata.height) return null;

      const left = Math.round(region.x * metadata.width);
      const top = Math.round(region.y * metadata.height);
      const width = Math.min(Math.round(region.width * metadata.width), metadata.width - left);
      const height = Math.min(Math.round(region.height * metadata.height), metadata.height - top);

      if (width < 10 || height < 10) return null;

      const croppedBuffer = await sharp(buffer)
        .extract({ left, top, width, height })
        .png()
        .toBuffer();

      const key = await this.fileService.upload(croppedBuffer, `crop-${Date.now()}.png`, 'prop-crops');
      return this.fileService.getPublicUrl(key);
    } catch {
      return null;
    }
  }

  private async generateCharacterSheet(
    assetId: string,
    _baseDesc: string,
    frontUrl: string,
    _visualStyle: string,
    imageModel?: string,
    customSheetPrompt?: string,
    characterId?: string,
  ): Promise<void> {
    // 动态生成配饰标注：查询该角色的专属配饰道具
    let propAnnotation = '配饰服饰拆分标注';
    if (characterId) {
      try {
        const app = await this.appearanceRepo.findOne({ where: { id: assetId }, relations: ['character'] });
        const projId = app?.character?.projectId;
        if (projId) {
          const charProps = await this.propRepo.find({ where: { projectId: projId } });
          const names = charProps
            .filter(p => p.category === '角色配饰' && p.relatedCharacterIds?.includes(characterId))
            .map(p => p.name);
          if (names.length > 0) propAnnotation = `配饰服饰拆分标注（必须包含：${names.join('、')}）`;
        }
      } catch {}
    }

    const defaultSheetPrompt = `与参考图为同一角色。设定稿（character sheet）：五视图（正面、左侧、背面、右侧、3/4角度）、${propAnnotation}、8个表情（开心/愤怒/悲伤/惊讶/害羞/坚定/哭泣/中性）、4-6套动作姿态。网格布局，纯白背景。`;
    const sheetPrompt = customSheetPrompt && customSheetPrompt.trim() ? customSheetPrompt : defaultSheetPrompt;

    try {
      let sheetResults: { imageUrl: string }[];
      try {
        sheetResults = await this.modai.withRetry(
          () => this.img2imgWithModel(sheetPrompt, [frontUrl], imageModel, { size: '2560x1440' }),
          { label: `regen-char-sheet-${assetId}`, maxRetries: 2 },
        );
      } catch {
        this.logger.log(`[${assetId}] img2img failed for character sheet, falling back to text2image`);
        sheetResults = await this.modai.withRetry(
          () => this.generateImageWithModel(`${_baseDesc}。${sheetPrompt}`, imageModel, { size: '2560x1440' }),
          { label: `regen-char-sheet-fallback-${assetId}` },
        );
      }
      if (sheetResults.length > 0) {
        await this.appearanceRepo.update(assetId, { characterSheetUrl: sheetResults[0].imageUrl });
        this.logger.log(`[${assetId}] Character sheet saved`);
      }
    } catch (e: any) { this.logger.error(`Regen character sheet failed: ${e.message}`); }

    this.logger.log(`[${assetId}] Character sheet generation complete`);
  }

  async markAssetGenerating(
    assetType: string,
    assetId: string,
  ): Promise<void> {
    if (assetType === 'character-appearance') {
      await this.appearanceRepo.update(assetId, { status: AssetStatus.GENERATING });
    } else if (assetType === 'scene') {
      const a = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
      if (a) await this.sceneAssetRepo.update(a.id, { status: AssetStatus.GENERATING });
    } else if (assetType === 'prop') {
      const a = await this.propAssetRepo.findOne({ where: { propId: assetId } });
      if (a) await this.propAssetRepo.update(a.id, { status: AssetStatus.GENERATING });
    }
  }

  private async localizeAssetImages(
    assetType: string,
    assetId: string,
    projectId: string,
    userId?: string,
  ): Promise<void> {
    const folder = `generated/${projectId}`;
    if (assetType === 'character-appearance') {
      const app = await this.appearanceRepo.findOne({ where: { id: assetId } });
      if (!app) return;
      const updates: any = {};
      if (app.imageUrl) updates.imageUrl = await this.fileService.downloadAndSave(app.imageUrl, folder);
      if (app.sideImageUrl) updates.sideImageUrl = await this.fileService.downloadAndSave(app.sideImageUrl, folder);
      if (app.backImageUrl) updates.backImageUrl = await this.fileService.downloadAndSave(app.backImageUrl, folder);
      if (app.faceCloseupUrl) updates.faceCloseupUrl = await this.fileService.downloadAndSave(app.faceCloseupUrl, folder);
      if (app.characterSheetUrl) updates.characterSheetUrl = await this.fileService.downloadAndSave(app.characterSheetUrl, folder);
      if (Object.keys(updates).length > 0) await this.appearanceRepo.update(assetId, updates);
    } else if (assetType === 'scene') {
      const assets = await this.sceneAssetRepo.find({ where: { sceneId: assetId } });
      for (const sa of assets) {
        if (sa.imageUrl) {
          const localUrl = await this.fileService.downloadAndSave(sa.imageUrl, folder);
          if (localUrl !== sa.imageUrl) await this.sceneAssetRepo.update(sa.id, { imageUrl: localUrl } as any);
        }
      }
    } else if (assetType === 'prop') {
      const assets = await this.propAssetRepo.find({ where: { propId: assetId } });
      for (const pa of assets) {
        if (pa.imageUrl) {
          const localUrl = await this.fileService.downloadAndSave(pa.imageUrl, folder);
          if (localUrl !== pa.imageUrl) await this.propAssetRepo.update(pa.id, { imageUrl: localUrl } as any);
        }
      }
    }
    if (userId) {
      await this.enqueueAssetCandidates(assetType, assetId, projectId, userId).catch((e) =>
        this.logger.warn(`Enqueue asset candidates failed: ${e.message}`),
      );
    }
  }

  private async enqueueAssetCandidates(
    assetType: string,
    assetId: string,
    projectId: string,
    userId: string,
  ): Promise<void> {
    const requester = { userId };

    if (assetType === 'character-appearance') {
      const app = await this.appearanceRepo.findOne({
        where: { id: assetId },
        relations: ['character'],
      });
      if (!app) return;
      const baseName = app.character?.name || app.name || '角色形象';
      const entries = [
        ['正面', app.imageUrl, 'imageUrl'],
        ['侧面', app.sideImageUrl, 'sideImageUrl'],
        ['背面', app.backImageUrl, 'backImageUrl'],
        ['面部', app.faceCloseupUrl, 'faceCloseupUrl'],
        ['角色表', app.characterSheetUrl, 'characterSheetUrl'],
      ] as const;
      for (const [view, url, field] of entries) {
        if (!url) continue;
        await this.assetsService.createCandidate(requester, {
          name: `${baseName} · ${view}`,
          type: AssetLibraryItemType.CHARACTER,
          url,
          thumbnailUrl: url,
          source: AssetLibrarySource.GENERATED,
          scope: AssetLibraryScope.PROJECT,
          projectId,
          sourceEntityType: 'character-appearance',
          sourceEntityId: `${app.id}:${field}`,
          prompt: app.lastPrompt,
          description: app.description,
          metadata: { appearanceId: app.id, characterId: app.characterId, view },
        });
      }
      return;
    }

    if (assetType === 'scene') {
      const scene = await this.sceneRepo.findOne({ where: { id: assetId } });
      const assets = await this.sceneAssetRepo.find({ where: { sceneId: assetId } });
      for (const asset of assets) {
        if (!asset.imageUrl) continue;
        await this.assetsService.createCandidate(requester, {
          name: `${scene?.name || asset.name || '场景'} · ${asset.name || asset.viewType || '画面'}`,
          type: AssetLibraryItemType.SCENE,
          url: asset.imageUrl,
          thumbnailUrl: asset.imageUrl,
          source: AssetLibrarySource.GENERATED,
          scope: AssetLibraryScope.PROJECT,
          projectId,
          sourceEntityType: 'scene-asset',
          sourceEntityId: asset.id,
          prompt: asset.lastPrompt,
          description: asset.description || scene?.description || null,
          metadata: { sceneId: asset.sceneId, viewType: asset.viewType },
        });
      }
      return;
    }

    if (assetType === 'prop') {
      const prop = await this.propRepo.findOne({ where: { id: assetId } });
      const assets = await this.propAssetRepo.find({ where: { propId: assetId } });
      for (const asset of assets) {
        if (!asset.imageUrl) continue;
        await this.assetsService.createCandidate(requester, {
          name: `${prop?.name || asset.name || '道具'} · ${asset.name || asset.viewType || '画面'}`,
          type: AssetLibraryItemType.PROP,
          url: asset.imageUrl,
          thumbnailUrl: asset.imageUrl,
          source: AssetLibrarySource.GENERATED,
          scope: AssetLibraryScope.PROJECT,
          projectId,
          sourceEntityType: 'prop-asset',
          sourceEntityId: asset.id,
          prompt: asset.lastPrompt,
          description: asset.description || prop?.description || null,
          metadata: { propId: asset.propId, viewType: asset.viewType },
        });
      }
    }
  }

  regenerateSingleAssetAsync(
    projectId: string,
    userId: string,
    assetType: string,
    assetId: string,
    imageModel?: string,
    viewMode?: 'front' | 'three-views' | 'character-three-views' | 'custom' | 'single-view' | 'crop' | 'edit-sheet',
    customPrompt?: string,
    extraParams?: { cropImageUrl?: string; cropRegion?: any; targetViewType?: string; annotatedImageUrl?: string; useCustomPromptVerbatim?: boolean },
  ): void {
    const wsAssetType = (assetType === 'character-appearance' ? 'character' : assetType) as any;

    this.wsService.sendAssetUpdate(userId, {
      projectId,
      assetType: wsAssetType,
      assetId,
      status: 'generating',
      viewMode: viewMode || 'front',
    });

    this.acquireImageSlot().then(async () => {
      try {
        const result = await this.regenerateSingleAsset(projectId, userId, assetType, assetId, imageModel, viewMode, customPrompt, extraParams);
        if (assetType === 'character-appearance') {
          if (result.success) {
            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED, errorMessage: null }).catch(() => {});
          } else {
            await this.appearanceRepo.update(assetId, { status: AssetStatus.FAILED, errorMessage: result.error || '生成失败' }).catch(() => {});
          }
        } else if (assetType === 'scene') {
          const sa = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
          if (sa) {
            await this.sceneAssetRepo.update(sa.id, {
              status: result.success ? AssetStatus.COMPLETED : AssetStatus.FAILED,
              errorMessage: result.success ? null : (result.error || '生成失败'),
            } as any).catch(() => {});
          }
        } else if (assetType === 'prop') {
          const pa = await this.propAssetRepo.findOne({ where: { propId: assetId } });
          if (pa) {
            await this.propAssetRepo.update(pa.id, {
              status: result.success ? AssetStatus.COMPLETED : AssetStatus.FAILED,
              errorMessage: result.success ? null : (result.error || '生成失败'),
            } as any).catch(() => {});
          }
        }
        // Localize remote images to local storage
        if (result.success) {
          await this.localizeAssetImages(assetType, assetId, projectId, userId).catch((e) =>
            this.logger.warn(`Localize failed: ${e.message}`),
          );
        }

        if (assetType === 'character-appearance' && result.success) {
          const latestApp = await this.appearanceRepo.findOne({ where: { id: assetId } });
          this.wsService.sendAssetUpdate(userId, {
            projectId,
            assetType: wsAssetType,
            assetId,
            status: 'completed',
            imageUrl: latestApp?.imageUrl || result.imageUrl,
            sideImageUrl: latestApp?.sideImageUrl || undefined,
            backImageUrl: latestApp?.backImageUrl || undefined,
            faceCloseupUrl: latestApp?.faceCloseupUrl || undefined,
            characterSheetUrl: latestApp?.characterSheetUrl || undefined,
          });
        } else {
          const localImageUrl = result.imageUrl;
          if (assetType === 'scene') {
            const sa = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
            this.wsService.sendAssetUpdate(userId, {
              projectId, assetType: wsAssetType, assetId,
              status: 'completed',
              imageUrl: sa?.imageUrl || localImageUrl,
            });
          } else if (assetType === 'prop') {
            const pa = await this.propAssetRepo.findOne({ where: { propId: assetId } });
            this.wsService.sendAssetUpdate(userId, {
              projectId, assetType: wsAssetType, assetId,
              status: 'completed',
              imageUrl: pa?.imageUrl || localImageUrl,
            });
          } else {
            this.wsService.sendAssetUpdate(userId, {
              projectId,
              assetType: wsAssetType,
              assetId,
              status: result.success ? 'completed' : 'failed',
              imageUrl: localImageUrl,
              errorMessage: result.error,
            });
          }
        }
      } catch (err: any) {
        if (assetType === 'character-appearance') {
          await this.appearanceRepo.update(assetId, { status: AssetStatus.FAILED, errorMessage: err.message || '生成异常' }).catch(() => {});
        }
        this.wsService.sendAssetUpdate(userId, {
          projectId,
          assetType: wsAssetType,
          assetId,
          status: 'failed',
          errorMessage: err.message,
        });
      } finally {
        this.releaseImageSlot();
      }
    });
  }

  async regenerateSingleAsset(
    projectId: string,
    userId: string,
    assetType: string,
    assetId: string,
    imageModel?: string,
    viewMode?: 'front' | 'three-views' | 'character-three-views' | 'custom' | 'single-view' | 'crop' | 'edit-sheet',
    customPrompt?: string,
    extraParams?: { cropImageUrl?: string; cropRegion?: any; targetViewType?: string; annotatedImageUrl?: string; useCustomPromptVerbatim?: boolean },
  ): Promise<{ success: boolean; imageUrl?: string; error?: string }> {
    this.logger.log(`[${projectId}] Regenerating ${assetType} ${assetId} for user ${userId}, model=${imageModel || 'default'}, viewMode=${viewMode || 'all'}, hasCustomPrompt=${!!customPrompt}, verbatim=${!!extraParams?.useCustomPromptVerbatim}, hasAnnotation=${!!extraParams?.annotatedImageUrl}`);

    // 铁律：用户传入的 customPrompt 永远逐字交给生图模型（中文亦可），不翻译、不追加任何修饰。
    // 历史代码里存在 useCustomPromptVerbatim 开关，现在一律视为 true：只要有 customPrompt 就 verbatim。
    const verbatim = !!customPrompt;

    try {
      const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
      const styleResolved = await this.resolveVisualStyle(project.visualStyle);
      project.visualStyle = styleResolved.text;
      const styleRefImages = styleResolved.refImages;
      const anchorImage = styleResolved.anchorImage;

      if (assetType === 'character-appearance') {
        const app = await this.appearanceRepo.findOneOrFail({
          where: { id: assetId },
          relations: ['character'],
        });
        const baseDesc = `${app.character.name}: ${app.description}`;

        // Annotation-based regeneration: use annotated image as primary reference
        if (extraParams?.annotatedImageUrl) {
          const annotPrompt = (verbatim && customPrompt)
            ? customPrompt
            : (customPrompt || await this.llm.generateImagePrompt(baseDesc, project.visualStyle, 'character'));
          const refImages = [extraParams.annotatedImageUrl, ...(app.imageUrl ? [app.imageUrl] : [])].slice(0, 4);
          const targetField = viewMode === 'edit-sheet' ? 'characterSheetUrl' : 'imageUrl';
          const size = viewMode === 'edit-sheet' ? '2560x1440' : '1024x1536';
          this.logger.log(`[${assetId}] Annotation-based regen (target=${targetField}, refs=${refImages.length})`);
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(annotPrompt, refImages, imageModel, { size }),
            { label: `regen-annotated-${assetId}` },
          );
          if (results.length > 0) {
            await this.appearanceRepo.update(assetId, { [targetField]: results[0].imageUrl, status: AssetStatus.COMPLETED });
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '标注修改生成失败' };
        }

        if (app.type === '基础形象') {
          // viewMode: 'three-views' — generate character design sheet from front view
          if (viewMode === 'three-views') {
            if (!app.imageUrl) {
              return { success: false, error: '请先生成正视图' };
            }
            const frontUrl = app.imageUrl;
            await this.generateCharacterSheet(assetId, baseDesc, frontUrl, project.visualStyle, imageModel, app.sheetDescription || undefined, app.character.id);
            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
            return { success: true, imageUrl: frontUrl };
          }

          // viewMode: 'character-three-views' — generate side/back/face closeup views
          if (viewMode === 'character-three-views') {
            if (!app.imageUrl) {
              return { success: false, error: '请先生成正视图' };
            }
            const frontUrl = app.imageUrl;
            const targetView = extraParams?.targetViewType;
            const viewsToGenerate = targetView
              ? [targetView]
              : ['side', 'back', 'face'];

            for (const vt of viewsToGenerate) {
              let viewPromptDesc: string;
              let fieldName: string;
              if (vt === 'side') {
                viewPromptDesc = `${baseDesc}, side view, profile view, full body, same character turned 90 degrees to the side`;
                fieldName = 'sideImageUrl';
              } else if (vt === 'back') {
                viewPromptDesc = `${baseDesc}, back view, rear view, full body, same character seen from behind showing back of head and clothing details`;
                fieldName = 'backImageUrl';
              } else {
                viewPromptDesc = `${baseDesc}, close-up portrait, head and shoulders only, facial features detail, looking at camera`;
                fieldName = 'faceCloseupUrl';
              }

              try {
                const viewPrompt = await this.llm.generateImagePrompt(viewPromptDesc, project.visualStyle, 'character');
                const results = await this.modai.withRetry(
                  () => this.img2imgWithModel(viewPrompt, [frontUrl], imageModel, { size: '1024x1536' }),
                  { label: `char-${vt}-${assetId}` },
                );
                if (results.length > 0) {
                  await this.appearanceRepo.update(assetId, { [fieldName]: results[0].imageUrl });
                  this.logger.log(`[${assetId}] Character ${vt} view generated`);
                }
              } catch (e: any) {
                this.logger.warn(`Character ${vt} view failed for ${assetId}: ${e.message}`);
              }
            }

            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
            return { success: true, imageUrl: frontUrl };
          }

          // viewMode: 'front' or default — generate front view
          // app.description 已通过 enhanceCharacters 包含完整渲染规范（正面全身、纯白背景、视觉风格）
          // 不再硬追加任何后缀
          let frontPrompt: string;
          if (customPrompt) {
            frontPrompt = customPrompt;
          } else {
            frontPrompt = await this.llm.generateImagePrompt(
              baseDesc,
              project.visualStyle, 'character',
            );
          }
          // Save the prompt used
          await this.appearanceRepo.update(assetId, { lastPrompt: frontPrompt }).catch(() => {});

          const finalFrontPrompt = frontPrompt;
          const userRefImages = app.referenceImages?.length ? app.referenceImages : [];
          const frontResults = await this.modai.withRetry(
            () => userRefImages.length > 0
              ? this.img2imgWithModel(finalFrontPrompt, userRefImages, imageModel, { size: '1024x1536' })
              : this.generateImageWithModel(finalFrontPrompt, imageModel, { size: '1024x1536' }),
            { label: `regen-char-front-${assetId}` },
          );
          if (frontResults.length > 0) {
            const frontUrl = frontResults[0].imageUrl;
            await this.appearanceRepo.update(assetId, { imageUrl: frontUrl });
            this.logger.log(`[${assetId}] Front view generated (model=${imageModel || 'default'})`);

            // If viewMode is 'front', only generate front view and stop
            if (viewMode === 'front') {
              await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
              return { success: true, imageUrl: frontUrl };
            }

            this.logger.log(`[${assetId}] Now generating character sheet...`);
            await this.generateCharacterSheet(assetId, baseDesc, frontUrl, project.visualStyle, imageModel, app.sheetDescription || undefined, app.character.id);
            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
            this.logger.log(`[${assetId}] Character sheet generation complete`);
            return { success: true, imageUrl: frontUrl };
          }
        } else {
          // Variant appearance
          if (viewMode === 'three-views') {
            if (!app.imageUrl) {
              return { success: false, error: '请先生成正视图' };
            }
            let baseViews: { sideImageUrl?: string; backImageUrl?: string; faceCloseupUrl?: string } | undefined;
            if (app.parentId) {
              const baseApp = await this.appearanceRepo.findOne({ where: { id: app.parentId } });
              if (baseApp) {
                baseViews = {
                  sideImageUrl: baseApp.sideImageUrl || undefined,
                  backImageUrl: baseApp.backImageUrl || undefined,
                  faceCloseupUrl: baseApp.faceCloseupUrl || undefined,
                };
                this.logger.log(`[${assetId}] Using base appearance views as reference (side=${!!baseViews.sideImageUrl}, back=${!!baseViews.backImageUrl}, face=${!!baseViews.faceCloseupUrl})`);
              }
            }
            await this.generateCharacterSheet(assetId, baseDesc, app.imageUrl, project.visualStyle, imageModel, app.sheetDescription || undefined, app.character.id);
            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
            return { success: true, imageUrl: app.imageUrl };
          }

          // viewMode: 'character-three-views' — generate side/back/face closeup for variant
          if (viewMode === 'character-three-views') {
            if (!app.imageUrl) {
              return { success: false, error: '请先生成正视图' };
            }
            const frontUrl = app.imageUrl;
            const targetView = extraParams?.targetViewType;
            const viewsToGenerate = targetView
              ? [targetView]
              : ['side', 'back', 'face'];

            for (const vt of viewsToGenerate) {
              let viewPromptDesc: string;
              let fieldName: string;
              if (vt === 'side') {
                viewPromptDesc = `${baseDesc}, side view, profile view, full body, same character turned 90 degrees to the side`;
                fieldName = 'sideImageUrl';
              } else if (vt === 'back') {
                viewPromptDesc = `${baseDesc}, back view, rear view, full body, same character seen from behind showing back of head and clothing details`;
                fieldName = 'backImageUrl';
              } else {
                viewPromptDesc = `${baseDesc}, close-up portrait, head and shoulders only, facial features detail, looking at camera`;
                fieldName = 'faceCloseupUrl';
              }

              try {
                const viewPrompt = await this.llm.generateImagePrompt(viewPromptDesc, project.visualStyle, 'character');
                const results = await this.modai.withRetry(
                  () => this.img2imgWithModel(viewPrompt, [frontUrl], imageModel, { size: '1024x1536' }),
                  { label: `char-variant-${vt}-${assetId}` },
                );
                if (results.length > 0) {
                  await this.appearanceRepo.update(assetId, { [fieldName]: results[0].imageUrl });
                  this.logger.log(`[${assetId}] Variant ${vt} view generated`);
                }
              } catch (e: any) {
                this.logger.warn(`Variant ${vt} view failed for ${assetId}: ${e.message}`);
              }
            }

            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
            return { success: true, imageUrl: frontUrl };
          }

          // viewMode: 'front' or default — generate front view via img2img from base
          let prompt: string;
          if (customPrompt) {
            prompt = customPrompt;
          } else {
            prompt = await this.llm.generateImagePrompt(baseDesc, project.visualStyle, 'character');
          }
          await this.appearanceRepo.update(assetId, { lastPrompt: prompt }).catch(() => {});
          let results: { imageUrl: string }[];
          // 不再硬追加 consistencyHint 与白底：
          // - 变体角色"保持基础形象人脸不变"应由 enhance 在描述里写明，让用户可见、可改
          // - 白底也由 enhance 写在描述末尾
          const regenCharPrompt = prompt;
          if (app.parentId) {
            const baseApp = await this.appearanceRepo.findOne({ where: { id: app.parentId } });
            const regenInputImages = baseApp?.imageUrl ? [baseApp.imageUrl!] : (anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []));
            if (regenInputImages.length > 0) {
              results = await this.modai.withRetry(
                () => this.modai.imageToImageGpt(regenCharPrompt, regenInputImages, { size: '1024x1536' })
                        .catch(() => this.modai.textToImageGpt(regenCharPrompt, { size: '1024x1536' })),
                { label: `regen-char-variant-${assetId}` },
              );
            } else {
              results = await this.modai.withRetry(
                () => this.modai.textToImageGpt(regenCharPrompt, { size: '1024x1536' }),
                { label: `regen-char-${assetId}` },
              );
            }
          } else {
            const regenBaseImages = anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []);
            results = await this.modai.withRetry(
              () => regenBaseImages.length > 0
                ? this.modai.imageToImageGpt(regenCharPrompt, regenBaseImages, { size: '1024x1536' })
                    .catch(() => this.modai.textToImageGpt(regenCharPrompt, { size: '1024x1536' }))
                : this.modai.textToImageGpt(regenCharPrompt, { size: '1024x1536' }),
              { label: `regen-char-${assetId}` },
            );
          }
          if (results.length > 0) {
            const frontUrl = results[0].imageUrl;
            await this.appearanceRepo.update(assetId, { imageUrl: frontUrl });

            if (viewMode === 'front') {
              await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
              return { success: true, imageUrl: frontUrl };
            }

            // Default mode: also generate three views with base reference
            let baseViewsDefault: { sideImageUrl?: string; backImageUrl?: string; faceCloseupUrl?: string } | undefined;
            if (app.parentId) {
              const baseApp = await this.appearanceRepo.findOne({ where: { id: app.parentId } });
              if (baseApp) {
                baseViewsDefault = {
                  sideImageUrl: baseApp.sideImageUrl || undefined,
                  backImageUrl: baseApp.backImageUrl || undefined,
                  faceCloseupUrl: baseApp.faceCloseupUrl || undefined,
                };
              }
            }
            await this.generateCharacterSheet(assetId, baseDesc, frontUrl, project.visualStyle, imageModel, app.sheetDescription || undefined, app.character.id);
            await this.appearanceRepo.update(assetId, { status: AssetStatus.COMPLETED });
            return { success: true, imageUrl: frontUrl };
          }
        }
      } else if (assetType === 'scene') {
        const scene = await this.sceneRepo.findOneOrFail({ where: { id: assetId } });

        // Annotation-based regeneration for scene
        if (extraParams?.annotatedImageUrl) {
          const annotPrompt = (verbatim && customPrompt)
            ? customPrompt
            : (customPrompt || await this.llm.generateImagePrompt(scene.description, project.visualStyle, 'scene'));
          const mainAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'wide' } })
            || await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
          const refImages = [extraParams.annotatedImageUrl, ...(mainAsset?.imageUrl ? [mainAsset.imageUrl] : [])].slice(0, 4);
          this.logger.log(`[${assetId}] Scene annotation-based regen (refs=${refImages.length})`);
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(annotPrompt, refImages, imageModel, { size: '1792x1024' }),
            { label: `regen-scene-annotated-${assetId}` },
          );
          if (results.length > 0 && mainAsset) {
            await this.sceneAssetRepo.update(mainAsset.id, { imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED, lastPrompt: annotPrompt } as any);
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '场景标注修改生成失败' };
        }

        if (viewMode === 'three-views') {
          const mainAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'wide' } })
            || await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
          if (!mainAsset?.imageUrl) {
            return { success: false, error: '请先生成远景主图' };
          }
          if (!mainAsset.viewType) {
            await this.sceneAssetRepo.update(mainAsset.id, { viewType: 'wide' } as any).catch(() => {});
          }
          await this.generateSceneMultiViews(assetId, scene, mainAsset.imageUrl, project.visualStyle, imageModel, mainAsset.id, { skipExisting: true });
          return { success: true, imageUrl: mainAsset.imageUrl };
        }

        if (viewMode === 'custom') {
          const mainAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'wide' } })
            || await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
          if (!mainAsset?.imageUrl) {
            return { success: false, error: '请先生成远景主图' };
          }
          const userInput = (customPrompt || 'custom').trim();
          const viewType = userInput.toLowerCase().replace(/\s+/g, '-');
          // verbatim：用户输入即最终 prompt，否则才让 LLM 扩写
          const prompt = verbatim
            ? userInput
            : await this.llm.generateImagePrompt(
                `${scene.description}, ${userInput} view angle`,
                project.visualStyle, 'scene',
              );
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(prompt, [mainAsset.imageUrl], imageModel, { size: '1792x1024' }),
            { label: `regen-scene-custom-${assetId}` },
          );
          if (results.length > 0) {
            const existing = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType } });
            if (existing) {
              await this.sceneAssetRepo.update(existing.id, {
                imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED, lastPrompt: prompt, errorMessage: null,
              } as any);
            } else {
              await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
                sceneId: assetId, name: userInput,
                imageUrl: results[0].imageUrl, viewType, lastPrompt: prompt, status: AssetStatus.COMPLETED,
                parentAssetId: mainAsset.id,
              } as any));
            }
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '自定义视角生成失败' };
        }

        if (viewMode === 'single-view') {
          const targetViewType = (customPrompt?.match(/\[viewType:(.+?)\]/) || [])[1] || 'medium';
          const descOnly = (customPrompt || '').replace(/\[viewType:.+?\]/, '').trim();

          // 找主图：bird-eye > wide > 任意第一张
          // 全景图特殊处理：用鸟瞰图作参考；其它视角也从鸟瞰图衍生
          const birdEye = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'bird-eye' } });
          const wideFallback = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'wide' } });
          const anyAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
          const mainAsset = birdEye || wideFallback || anyAsset;

          if (!mainAsset?.imageUrl) {
            return { success: false, error: '请先生成鸟瞰主图，多视角和全景都基于鸟瞰图衍生' };
          }

          // 全景图用更大的尺寸
          const isPanorama = targetViewType === 'panorama-720' || targetViewType === 'panoramic';
          const outSize = isPanorama ? '2560x1280' : '1792x1024';

          // prompt 拼接策略：
          // - 用户传了 customPrompt（descOnly）→ 完整逐字使用
          // - 全景图是 img2img，参考图已含场景信息，只用 PANORAMA_SPEC 不叠加场景描述
          // - 其它视角默认拼"场景描述 + 视角"
          let prompt: string;
          if (descOnly) {
            prompt = descOnly;
          } else if (isPanorama) {
            prompt = PANORAMA_SPEC;
          } else {
            prompt = `${scene.description}，${targetViewType} 视角`;
          }
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(prompt, [mainAsset.imageUrl], imageModel, { size: outSize }),
            { label: `regen-scene-single-${assetId}-${targetViewType}` },
          );
          if (results.length > 0) {
            const existing = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: targetViewType } });
            const baseName = isPanorama ? '720全景' : targetViewType;
            if (existing) {
              await this.sceneAssetRepo.update(existing.id, {
                imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED,
                lastPrompt: prompt, errorMessage: null, parentAssetId: mainAsset.id,
                description: descOnly || null,
              } as any);
            } else {
              await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
                sceneId: assetId, name: baseName,
                imageUrl: results[0].imageUrl, viewType: targetViewType,
                lastPrompt: prompt, status: AssetStatus.COMPLETED,
                parentAssetId: mainAsset.id, description: descOnly || undefined,
              } as any));
            }
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '单视角生成失败' };
        }

        if (viewMode === 'crop') {
          const cropImageUrl = extraParams?.cropImageUrl;
          const cropRegion = extraParams?.cropRegion;
          if (!cropImageUrl) {
            return { success: false, error: '缺少裁剪图片' };
          }
          const mainAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'wide' } })
            || await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
          // verbatim 且有 customPrompt 时直接用，否则让 LLM 扩写
          const prompt = (verbatim && customPrompt)
            ? customPrompt
            : await this.llm.generateImagePrompt(
                customPrompt || `detailed close-up of a specific region from scene: ${scene.description}`,
                project.visualStyle, 'scene',
              );
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(prompt, [cropImageUrl], imageModel, { size: '1792x1024' }),
            { label: `regen-scene-crop-${assetId}` },
          );
          if (results.length > 0) {
            const viewType = `crop-${Date.now()}`;
            await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
              sceneId: assetId,
              name: '裁剪细节',
              imageUrl: results[0].imageUrl,
              viewType,
              lastPrompt: prompt,
              status: AssetStatus.COMPLETED,
              parentAssetId: mainAsset?.id || null,
              cropRegion: cropRegion || null,
              description: customPrompt || undefined,
            } as any));
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '裁剪区域生成失败' };
        }

        let prompt: string;
        if (customPrompt) {
          prompt = customPrompt;
        } else {
          prompt = await this.llm.generateImagePrompt(scene.description, project.visualStyle, 'scene');
        }

        const sceneMainAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: assetId, viewType: 'wide' } })
          || await this.sceneAssetRepo.findOne({ where: { sceneId: assetId } });
        const sceneRefImages = sceneMainAsset?.referenceImages?.length ? sceneMainAsset.referenceImages : [];
        const sceneImgInputs = sceneRefImages.length > 0 ? sceneRefImages : (anchorImage ? [anchorImage] : (styleRefImages.length > 0 ? [styleRefImages[0]] : []));
        const results = await this.modai.withRetry(
          () => sceneImgInputs.length > 0
            ? this.img2imgWithModel(prompt, sceneImgInputs, imageModel, { size: '1792x1024' })
                .catch(() => this.generateImageWithModel(prompt, imageModel, { size: '1792x1024' }))
            : this.generateImageWithModel(prompt, imageModel, { size: '1792x1024' }),
          { label: `regen-scene-${assetId}` },
        );
        if (results.length > 0) {
          let wideAssetId: string;
          const existingAsset = sceneMainAsset;
          if (existingAsset) {
            await this.sceneAssetRepo.update(existingAsset.id, {
              imageUrl: results[0].imageUrl,
              status: AssetStatus.COMPLETED,
              viewType: 'wide',
              lastPrompt: prompt,
              errorMessage: null,
            } as any);
            wideAssetId = existingAsset.id;
          } else {
            const saved = await this.sceneAssetRepo.save(this.sceneAssetRepo.create({
              sceneId: assetId,
              name: '远景',
              imageUrl: results[0].imageUrl,
              viewType: 'wide',
              lastPrompt: prompt,
              status: AssetStatus.COMPLETED,
            }));
            wideAssetId = saved.id;
          }

          if (viewMode === 'front') {
            return { success: true, imageUrl: results[0].imageUrl };
          }

          await this.generateSceneMultiViews(assetId, scene, results[0].imageUrl, project.visualStyle, imageModel, wideAssetId);
          return { success: true, imageUrl: results[0].imageUrl };
        }
      } else if (assetType === 'prop') {
        const prop = await this.propRepo.findOneOrFail({ where: { id: assetId } });

        // Annotation-based regeneration for prop
        if (extraParams?.annotatedImageUrl) {
          const annotPrompt = (verbatim && customPrompt)
            ? customPrompt
            : (customPrompt || await this.llm.generateImagePrompt(prop.description, project.visualStyle, 'prop'));
          const mainAsset = await this.propAssetRepo.findOne({ where: { propId: assetId, viewType: 'front' } })
            || await this.propAssetRepo.findOne({ where: { propId: assetId } });
          const refImages = [extraParams.annotatedImageUrl, ...(mainAsset?.imageUrl ? [mainAsset.imageUrl] : [])].slice(0, 4);
          this.logger.log(`[${assetId}] Prop annotation-based regen (refs=${refImages.length})`);
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(annotPrompt, refImages, imageModel, { size: '1024x1536' }),
            { label: `regen-prop-annotated-${assetId}` },
          );
          if (results.length > 0 && mainAsset) {
            await this.propAssetRepo.update(mainAsset.id, { imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED, lastPrompt: annotPrompt } as any);
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '道具标注修改生成失败' };
        }

        if (viewMode === 'three-views') {
          const mainAsset = await this.propAssetRepo.findOne({ where: { propId: assetId, viewType: 'front' } })
            || await this.propAssetRepo.findOne({ where: { propId: assetId } });
          if (!mainAsset?.imageUrl) {
            return { success: false, error: '请先生成正面主图' };
          }
          if (!mainAsset.viewType) {
            await this.propAssetRepo.update(mainAsset.id, { viewType: 'front' } as any).catch(() => {});
          }
          await this.generatePropMultiViews(assetId, prop, mainAsset.imageUrl, project.visualStyle, imageModel);
          return { success: true, imageUrl: mainAsset.imageUrl };
        }

        if (viewMode === 'custom') {
          const mainAsset = await this.propAssetRepo.findOne({ where: { propId: assetId, viewType: 'front' } })
            || await this.propAssetRepo.findOne({ where: { propId: assetId } });
          if (!mainAsset?.imageUrl) {
            return { success: false, error: '请先生成正面主图' };
          }
          const userInput = (customPrompt || 'custom').trim();
          const viewType = userInput.toLowerCase().replace(/\s+/g, '-');
          // verbatim：用户输入即最终 prompt，否则才让 LLM 扩写
          const prompt = verbatim
            ? userInput
            : await this.llm.generateImagePrompt(
                `${prop.description}, ${userInput} view angle`,
                project.visualStyle, 'prop',
              );
          const results = await this.modai.withRetry(
            () => this.img2imgWithModel(prompt, [mainAsset.imageUrl], imageModel, { size: '1024x1536' }),
            { label: `regen-prop-custom-${assetId}` },
          );
          if (results.length > 0) {
            const existing = await this.propAssetRepo.findOne({ where: { propId: assetId, viewType } });
            if (existing) {
              await this.propAssetRepo.update(existing.id, {
                imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED, lastPrompt: prompt, errorMessage: null,
              } as any);
            } else {
              await this.propAssetRepo.save(this.propAssetRepo.create({
                propId: assetId, name: userInput,
                imageUrl: results[0].imageUrl, viewType, lastPrompt: prompt, status: AssetStatus.COMPLETED,
              } as any));
            }
            return { success: true, imageUrl: results[0].imageUrl };
          }
          return { success: false, error: '自定义视角生成失败' };
        }

        // 角色配饰：注入关联角色上下文 + 参考图（与 generatePropImages 逻辑对齐）
        let ownerContext = '';
        let charRefUrl: string | null = null;
        if (prop.category === '角色配饰' && prop.relatedCharacterIds?.length > 0) {
          for (const charId of prop.relatedCharacterIds) {
            const char = await this.characterRepo.findOne({ where: { id: charId }, relations: ['appearances'] });
            if (!char) continue;
            const baseApp = char.appearances?.find(a => a.type === '基础形象' && a.imageUrl);
            if (baseApp?.imageUrl) {
              ownerContext = `\n此道具为角色配饰，使用者：${char.name}。生成时确保道具风格与角色形象一致。`;
              charRefUrl = baseApp.imageUrl;
              break;
            }
          }
        }

        let prompt: string;
        if (customPrompt) {
          prompt = customPrompt;
        } else {
          prompt = await this.llm.generateImagePrompt(prop.description + ownerContext, project.visualStyle, 'prop');
        }

        const propMainAsset = await this.propAssetRepo.findOne({ where: { propId: assetId, viewType: 'front' } })
          || await this.propAssetRepo.findOne({ where: { propId: assetId } });
        const propRefImages = propMainAsset?.referenceImages?.length ? propMainAsset.referenceImages : [];
        // 参考图优先级：用户手动设置 > 角色基础形象 > 风格锚图 > 风格参考图
        const propImgInputs = propRefImages.length > 0
          ? propRefImages
          : charRefUrl ? [charRefUrl]
          : anchorImage ? [anchorImage]
          : (styleRefImages.length > 0 ? [styleRefImages[0]] : []);
        const results = await this.modai.withRetry(
          () => propImgInputs.length > 0
            ? this.img2imgWithModel(prompt, propImgInputs, imageModel, { size: '1024x1536' })
                .catch(() => this.generateImageWithModel(prompt, imageModel, { size: '1024x1536' }))
            : this.generateImageWithModel(prompt, imageModel, { size: '1024x1536' }),
          { label: `regen-prop-${assetId}` },
        );
        if (results.length > 0) {
          const existingAsset = propMainAsset;
          if (existingAsset) {
            await this.propAssetRepo.update(existingAsset.id, {
              imageUrl: results[0].imageUrl,
              status: AssetStatus.COMPLETED,
              viewType: 'front',
              lastPrompt: prompt,
              errorMessage: null,
            } as any);
          } else {
            await this.propAssetRepo.save(this.propAssetRepo.create({
              propId: assetId,
              name: `${prop.name}-正面`,
              imageUrl: results[0].imageUrl,
              viewType: 'front',
              lastPrompt: prompt,
              status: AssetStatus.COMPLETED,
            }));
          }

          if (viewMode === 'front') {
            return { success: true, imageUrl: results[0].imageUrl };
          }

          await this.generatePropMultiViews(assetId, prop, results[0].imageUrl, project.visualStyle, imageModel);
          return { success: true, imageUrl: results[0].imageUrl };
        }
      } else if (assetType === 'shot') {
        const shot = await this.shotRepo.findOneOrFail({ where: { id: assetId } });
        // verbatim：直接用用户编辑过的 customPrompt 或 shot.description（中文亦可）
        // 否则才让 LLM 翻译并融入镜头语言
        const promptInput = customPrompt || shot.description;
        const prompt = verbatim
          ? promptInput
          : await this.llm.generateImagePrompt(
              promptInput,
              project.visualStyle,
              'shot',
              {
                shotType: shot.shotType,
                cameraMovement: shot.cameraMovement,
                colorMood: shot.colorMood,
              },
            );
        const shotSize = project.aspectRatio === '9:16' ? '1024x1536' : '1536x1024';

        // 参考图优先级：用户手动 ref > 取景器合成图 > 场景全景图 + 角色 > 风格参考
        let shotInputImages: string[] = [];
        if (shot.referenceImages?.length) {
          shotInputImages = shot.referenceImages;
        } else if (shot.backgroundCropUrl) {
          shotInputImages = [shot.backgroundCropUrl];
        } else {
          let bgRef: string | null = null;
          if (shot.sceneId) {
            const scene = await this.sceneRepo.findOne({ where: { id: shot.sceneId }, relations: ['assets'] });
            const pano = scene?.assets?.find((a: any) => (a.viewType === 'panorama-720' || a.viewType === 'panoramic') && a.imageUrl);
            if (pano) bgRef = pano.imageUrl;
          }
          const chars = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
          const charRefs = (shot.characterIds || [])
            .map((cid) => chars.find((c) => c.id === cid))
            .filter(Boolean)
            .map((c) => c!.appearances?.[0]?.imageUrl)
            .filter(Boolean) as string[];
          shotInputImages = ([bgRef, ...charRefs].filter(Boolean) as string[]).slice(0, 5);
        }

        const results = await this.modai.withRetry(
          () => shotInputImages.length > 0
            ? this.img2imgWithModel(prompt, shotInputImages, imageModel, { size: shotSize })
            : this.generateImageWithModel(prompt, imageModel, { size: shotSize }),
          { label: `regen-shot-${assetId}` },
        );
        if (results.length > 0) {
          await this.shotRepo.update(assetId, { imageUrl: results[0].imageUrl, status: AssetStatus.COMPLETED });
          return { success: true, imageUrl: results[0].imageUrl };
        }
      }

      return { success: false, error: '未知资产类型' };
    } catch (err: any) {
      this.logger.error(`[${projectId}] Regenerate error: ${err.message}`, err.stack?.slice(0, 300));
      return { success: false, error: err.message || '生成失败' };
    }
  }

  // ==================== 工具方法 ====================

  /**
   * 从 Story Bible + Project 中提取视觉相关约束，注入到 enhance/prompt 流程中
   */
  private buildBibleVisualContext(bible: StoryBible, project?: any): string {
    const parts: string[] = [];
    const data = bible as any;

    if (data.tone) {
      parts.push(`- 全剧情绪基调与镜头气质：${data.tone}`);
    }

    if (data.worldview) {
      if (data.worldview.timeAndSpace) {
        parts.push(`- 时代与空间：${data.worldview.timeAndSpace}`);
      }
      if (data.worldview.keyLocations?.length) {
        const locs = data.worldview.keyLocations.map((l: any) => `${l.name}(${l.description || ''})`).join('；');
        parts.push(`- 关键场所：${locs}`);
      }
      if (data.worldview.worldRules?.length) {
        parts.push(`- 世界规则：${data.worldview.worldRules.join('；')}`);
      }
    }

    if (data.forbidden?.length) {
      parts.push(`- 视觉禁则（绝对不能出现）：${data.forbidden.join('；')}`);
    }

    if (data.characters?.length) {
      const charExteriors = data.characters
        .filter((c: any) => c.exterior)
        .map((c: any) => `${c.name || c.role}：${c.exterior}`)
        .slice(0, 8);
      if (charExteriors.length > 0) {
        parts.push(`- 角色外貌锚点（生成时必须保持一致）：\n  ${charExteriors.join('\n  ')}`);
      }
    }

    // 注入项目的 visualKeywords
    const summary = project?.scriptSummary as any;
    if (Array.isArray(summary?.visualKeywords) && summary.visualKeywords.length) {
      parts.push(`- 美术关键词：${summary.visualKeywords.join('、')}`);
    }

    return parts.join('\n');
  }

  private parseEpisodes(script: string, expectedCount: number): { number: number; title: string; content: string }[] {
    const episodes: { number: number; title: string; content: string }[] = [];

    // Strip trailing summary/notes sections only (keep --- separators within script body)
    let cleanScript = script.replace(/#{1,4}\s*总结笔记[\s\S]*$/m, '').trim();
    // Only strip trailing --- separator if it appears in the last 20% of the text (likely a footer)
    const trailingDashMatch = cleanScript.match(/\n-{3,}\s*\n?[\s\S]*$/m);
    if (trailingDashMatch && trailingDashMatch.index !== undefined && trailingDashMatch.index > cleanScript.length * 0.8) {
      cleanScript = cleanScript.slice(0, trailingDashMatch.index).trim();
    }

    // Pattern 1: "第X集：标题" (AI-generated format)
    const pattern1 = /第(\d+)集[：:]\s*(.+?)(?=第\d+集[：:]|$)/gs;
    let match;
    while ((match = pattern1.exec(cleanScript)) !== null) {
      episodes.push({
        number: parseInt(match[1]),
        title: match[2].split('\n')[0].trim(),
        content: match[2].trim(),
      });
    }
    if (episodes.length > 0) return episodes;

    // Pattern 2: Numbered scenes like "**1. 场景名**" or "**1.场景名**" (uploaded script format)
    const scenePattern = /^\*{0,2}(\d+)[.\s．、]+\s*(.+?)\*{0,2}\s*$/gm;
    const sceneMatches: { number: number; title: string; index: number }[] = [];
    while ((match = scenePattern.exec(cleanScript)) !== null) {
      sceneMatches.push({
        number: parseInt(match[1]),
        title: match[2].replace(/\*+/g, '').trim(),
        index: match.index,
      });
    }

    if (sceneMatches.length >= 2) {
      for (let i = 0; i < sceneMatches.length; i++) {
        const start = sceneMatches[i].index;
        const end = i + 1 < sceneMatches.length ? sceneMatches[i + 1].index : cleanScript.length;
        const content = cleanScript.slice(start, end).trim();
        episodes.push({
          number: sceneMatches[i].number,
          title: sceneMatches[i].title,
          content,
        });
      }

      // If there are more scenes than expectedCount, group scenes into episodes
      if (episodes.length > expectedCount && expectedCount > 0) {
        const grouped: { number: number; title: string; content: string }[] = [];
        const scenesPerEpisode = Math.ceil(episodes.length / expectedCount);
        for (let i = 0; i < expectedCount && i * scenesPerEpisode < episodes.length; i++) {
          const chunk = episodes.slice(i * scenesPerEpisode, (i + 1) * scenesPerEpisode);
          grouped.push({
            number: i + 1,
            title: chunk.map(c => c.title).join(' / '),
            content: chunk.map(c => c.content).join('\n\n'),
          });
        }
        return grouped;
      }

      return episodes;
    }

    // Pattern 3: "第X场" or "场景X" format
    const pattern3 = /(?:第(\d+)场|场景\s*(\d+))[：:\s]*(.+?)(?=(?:第\d+场|场景\s*\d+)|$)/gs;
    while ((match = pattern3.exec(cleanScript)) !== null) {
      const num = parseInt(match[1] || match[2]);
      episodes.push({
        number: num,
        title: match[3].split('\n')[0].trim(),
        content: match[3].trim(),
      });
    }
    if (episodes.length > 0) return episodes;

    // Fallback: split by double newlines and distribute evenly
    const parts = cleanScript.split(/\n{2,}/).filter(p => p.trim().length > 0);
    const chunkSize = Math.ceil(parts.length / expectedCount);
    for (let i = 0; i < expectedCount && i * chunkSize < parts.length; i++) {
      const content = parts.slice(i * chunkSize, (i + 1) * chunkSize).join('\n\n');
      episodes.push({
        number: i + 1,
        title: `第${i + 1}集`,
        content,
      });
    }

    return episodes;
  }

  private inferStageStatus(
    stageId: string,
    project: Project,
  ): 'done' | 'running' | 'pending' {
    const hasScript = !!(project.originalScript && project.originalScript.length > 30);
    const hasEpisodes = (project.episodes?.length ?? 0) > 0;
    const hasStructured = project.episodes?.some(e => (e as any).structuredContent?.blocks?.length > 0) ?? false;
    const hasCharacters = (project.characters?.length ?? 0) > 0;
    const hasScenes = (project.scenes?.length ?? 0) > 0;
    const hasProps = (project.props?.length ?? 0) > 0;

    switch (stageId) {
      case 'bible':
      case 'outline':
        return (hasScript || hasEpisodes) ? 'done' : 'pending';
      case 'script':
        return hasScript ? 'done' : 'pending';
      case 'structurize':
        return hasStructured ? 'done' : 'pending';
      case 'characters':
        return hasCharacters ? 'done' : 'pending';
      case 'scenes':
        return hasScenes ? 'done' : 'pending';
      case 'props':
        return hasProps ? 'done' : 'pending';
      default:
        return 'pending';
    }
  }
}
