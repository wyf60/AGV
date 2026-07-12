import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Project, StoryBible } from '../../entities';
import { ScreenwriterAgent } from './screenwriter.agent';
import type { LoadedBible } from './screenwriter.types';

/**
 * StoryBibleService —— Bible 的"业主代表"
 *
 * 负责把 ScreenwriterAgent 的能力组织成业务用例：
 *   - generateForProject：从 0 起草（Bible + 全剧大纲），落库
 *   - regenerate：重新起草（version + 1）
 *   - get / patch：取出 / 用户手改
 */
@Injectable()
export class StoryBibleService {
  private readonly logger = new Logger(StoryBibleService.name);

  constructor(
    private readonly agent: ScreenwriterAgent,
    @InjectRepository(StoryBible) private readonly bibleRepo: Repository<StoryBible>,
    @InjectRepository(Project) private readonly projectRepo: Repository<Project>,
  ) {}

  /**
   * 项目首次生成（或重新生成） Bible + 全剧大纲。
   * 自动落库——之后剧本生成阶段直接读。
   */
  async generateForProject(projectId: string, options?: { force?: boolean }): Promise<StoryBible> {
    const project = await this.projectRepo.findOne({ where: { id: projectId } });
    if (!project) throw new NotFoundException(`Project ${projectId} not found`);

    const existing = await this.bibleRepo.findOne({ where: { projectId } });
    if (existing && !options?.force) {
      this.logger.log(`[bible] Project ${projectId} already has bible v${existing.version}, skipping`);
      return existing;
    }

    const rawSource = project.originalScript || project.rawUserDescription || project.userPrompt || project.name;
    const hasOriginalScript = !!project.originalScript;

    this.logger.log(`[bible] Drafting bible for project ${projectId} (hasScript=${hasOriginalScript})`);

    // —— 第一步：老赵起 Bible ——
    const drafted = await this.agent.draftStoryBible({
      rawSource,
      hasOriginalScript,
      intakeAnalysis: project.intakeAnalysis,
      contentDef: project.contentDef,
      projectName: project.name,
    });

    // —— 先把 Bible 主体落库（即使后面 outline 失败，Bible 也已保存） ——
    const entity = existing || this.bibleRepo.create({ projectId });
    entity.logline = drafted.logline;
    entity.worldview = drafted.worldview;
    entity.tone = drafted.tone;
    entity.themes = drafted.themes;
    entity.forbidden = drafted.forbidden;
    entity.characters = drafted.characters;
    entity.relationships = drafted.relationships;
    entity.actStructure = drafted.actStructure;
    entity.storyOutline = []; // 先空着
    entity.narrativeDevices = drafted.narrativeDevices;
    entity.version = existing ? existing.version + 1 : 1;
    entity.revisionNotes = drafted.authorNote;
    entity.generationContext = {
      intakeAnalysisSnapshot: project.intakeAnalysis,
      contentDefSnapshot: project.contentDef,
      hasOriginalScript,
      generatedAt: new Date().toISOString(),
    };
    let saved = await this.bibleRepo.save(entity);
    this.logger.log(`[bible] Bible v${saved.version} body saved (outline pending) for project ${projectId}`);

    // —— 再生成 outline（1 集模式跳过，失败时不抛——保留 bible，让前端可重试） ——
    const episodeCount = project.contentDef?.episodeCount || project.episodeCount || 1;
    const totalDur = project.contentDef?.totalDurationSec;
    const episodeDurationSec = project.contentDef?.avgEpisodeDurationSec
      || (totalDur && episodeCount ? Math.round(totalDur / episodeCount) : undefined);

    if (episodeCount <= 1) {
      this.logger.log(`[bible] Single episode project, skipping outline generation`);
    } else {
      try {
        const outline = await this.agent.draftFullOutline({
          projectName: project.name,
          bible: drafted,
          episodeCount,
          episodeDurationSec: episodeDurationSec ?? undefined,
          rawSourceSummary: hasOriginalScript ? truncate(rawSource, 2500) : undefined,
        });
        saved.storyOutline = outline;
        saved = await this.bibleRepo.save(saved);
        this.logger.log(`[bible] Outline (${outline.length} eps) saved for project ${projectId}`);
      } catch (err: any) {
        this.logger.error(`[bible] Outline generation failed: ${err.message}. Bible body is preserved.`);
      }
    }

    return saved;
  }

  async findByProject(projectId: string): Promise<StoryBible | null> {
    return this.bibleRepo.findOne({ where: { projectId } });
  }

  /** 当前 Bible 转成 LoadedBible 给 Agent 用 */
  toLoadedBible(b: StoryBible): LoadedBible {
    return {
      logline: b.logline || '',
      worldview: b.worldview || { timeAndSpace: '', worldRules: [], keyLocations: [] },
      tone: b.tone || '',
      themes: b.themes || [],
      forbidden: b.forbidden || [],
      characters: b.characters || [],
      relationships: b.relationships || [],
      actStructure: b.actStructure || { acts: [] },
      narrativeDevices: b.narrativeDevices || [],
      authorNote: b.revisionNotes || '',
    };
  }

  /** 用户手改 Bible 局部字段 */
  async patch(projectId: string, patch: Partial<StoryBible>): Promise<StoryBible> {
    const existing = await this.bibleRepo.findOne({ where: { projectId } });
    if (!existing) throw new NotFoundException(`Bible not found for project ${projectId}`);

    const editableFields: (keyof StoryBible)[] = [
      'logline', 'worldview', 'tone', 'themes', 'forbidden',
      'characters', 'relationships', 'actStructure', 'storyOutline',
      'narrativeDevices', 'revisionNotes',
    ];
    for (const k of editableFields) {
      if (patch[k] !== undefined) (existing as any)[k] = patch[k];
    }
    return this.bibleRepo.save(existing);
  }
}

function truncate(s: string, max: number): string {
  if (!s) return '';
  return s.length > max ? s.slice(0, max) + '\n...[已截断]' : s;
}
