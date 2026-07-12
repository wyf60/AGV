import { Controller, Post, Get, Patch, Param, Body, UseGuards, Req } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AIPipelineService } from './ai-pipeline.service';
import { StoryBibleService } from '../screenwriter-agent/story-bible.service';
import { LlmService } from '../ai-api/llm.service';
import { StoryboardShot, Episode, Character, Scene, Prop } from '../../entities';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

const DEV_USER_ID = 'dev-user-00000000';

function getUserId(req: any): string {
  return req.user?.userId || DEV_USER_ID;
}

@UseGuards(OptionalJwtGuard)
@Controller('api/pipeline')
export class AIPipelineController {
  constructor(
    private readonly pipelineService: AIPipelineService,
    private readonly bibleService: StoryBibleService,
    private readonly llm: LlmService,
    @InjectRepository(StoryboardShot) private readonly shotRepo: Repository<StoryboardShot>,
    @InjectRepository(Episode) private readonly episodeRepo: Repository<Episode>,
    @InjectRepository(Character) private readonly characterRepo: Repository<Character>,
    @InjectRepository(Scene) private readonly sceneRepo: Repository<Scene>,
    @InjectRepository(Prop) private readonly propRepo: Repository<Prop>,
  ) {}

  @Post(':projectId/start')
  async startPipeline(
    @Param('projectId') projectId: string,
    @Body() body: { enhance?: boolean },
    @Req() req: any,
  ) {
    return this.pipelineService.startFullPipeline(projectId, getUserId(req), { enhance: body?.enhance });
  }

  @Get(':projectId/progress')
  async getProgress(@Param('projectId') projectId: string) {
    return this.pipelineService.getProgress(projectId);
  }

  @Post(':projectId/retry-stage')
  async retryStage(
    @Param('projectId') projectId: string,
    @Body() body: { stageId: string },
    @Req() req: any,
  ) {
    return this.pipelineService.retrySingleStage(projectId, getUserId(req), body.stageId);
  }

  @Post(':projectId/preview-prompt')
  async previewPrompt(
    @Param('projectId') projectId: string,
    @Body() body: { description: string; visualStyle: string; enhance: boolean; assetType?: string },
  ) {
    const type = body.assetType || 'character';
    let prompt: string;
    if (body.enhance) {
      if (type === 'scene') {
        prompt = await this.llm.generateImagePrompt(body.description, body.visualStyle, 'scene');
      } else if (type === 'prop') {
        prompt = await this.llm.generateImagePrompt(body.description, body.visualStyle, 'prop');
      } else {
        prompt = await this.llm.generateImagePrompt(
          `${body.description}, front view, facing the camera directly, full body, standing pose`,
          body.visualStyle,
          'character',
        );
      }
    } else {
      if (type === 'scene') {
        prompt = await this.llm.translateImageDescription(body.description, 'wide establishing shot, cinematic composition');
      } else if (type === 'prop') {
        prompt = await this.llm.translateImageDescription(body.description, 'product photography, studio lighting, white background');
      } else {
        prompt = await this.llm.translateImageDescription(
          body.description,
          'front view facing camera directly, full body standing pose, pure white background, clean white backdrop',
        );
      }
    }
    return { prompt };
  }

  @Post(':projectId/translate-prompt')
  async translatePrompt(
    @Body() body: { prompt: string },
  ) {
    const translation = await this.llm.chat('artist', [{
      role: 'user',
      content: `将以下英文图像生成 prompt 翻译为中文，保持简洁通顺：\n\n${body.prompt}\n\n中文翻译：`,
    }], { maxTokens: 300, temperature: 0.3 });
    return { translation };
  }

  @Post(':projectId/regenerate-asset')
  async regenerateAsset(
    @Param('projectId') projectId: string,
    @Req() req: any,
    @Body() body: {
      assetType: string;
      assetId: string;
      imageModel?: string;
      viewMode?: 'front' | 'three-views' | 'character-three-views' | 'custom' | 'single-view' | 'crop' | 'edit-sheet';
      customPrompt?: string;
      useCustomPromptVerbatim?: boolean;
      annotatedImageUrl?: string;
      cropImageUrl?: string;
      cropRegion?: { x: number; y: number; width: number; height: number };
      targetViewType?: string;
    },
  ) {
    console.log(`[regenerate-asset] projectId=${projectId}, assetType=${body.assetType}, assetId=${body.assetId}, model=${body.imageModel || 'default'}, viewMode=${body.viewMode || 'all'}, hasCustomPrompt=${!!body.customPrompt}, verbatim=${!!body.useCustomPromptVerbatim}, hasAnnotation=${!!body.annotatedImageUrl}`);
    await this.pipelineService.markAssetGenerating(body.assetType, body.assetId);
    this.pipelineService.regenerateSingleAssetAsync(
      projectId,
      getUserId(req),
      body.assetType,
      body.assetId,
      body.imageModel,
      body.viewMode,
      body.customPrompt,
      { cropImageUrl: body.cropImageUrl, cropRegion: body.cropRegion, targetViewType: body.targetViewType, annotatedImageUrl: body.annotatedImageUrl, useCustomPromptVerbatim: body.useCustomPromptVerbatim },
    );
    return { success: true, status: 'generating' };
  }

  @Post(':projectId/chat')
  async chat(
    @Param('projectId') projectId: string,
    @Body() body: { message: string; stage?: string },
    @Req() req: any,
  ) {
    return this.pipelineService.handleUserChat(projectId, getUserId(req), body.message, body.stage);
  }

  @Get(':projectId/chat-history')
  async getChatHistory(@Param('projectId') projectId: string) {
    return this.pipelineService.getChatHistory(projectId);
  }

  @Post(':projectId/episodes/:episodeId/format-script')
  async formatEpisodeScript(
    @Param('projectId') projectId: string,
    @Param('episodeId') episodeId: string,
  ) {
    return this.pipelineService.formatEpisodeScript(projectId, episodeId);
  }

  @Post(':projectId/format-all-scripts')
  async formatAllScripts(@Param('projectId') projectId: string) {
    return this.pipelineService.formatAllEpisodeScripts(projectId);
  }

  @Post(':projectId/confirm-revision')
  async confirmRevision(@Param('projectId') projectId: string, @Req() req: any) {
    this.pipelineService.confirmRevision(projectId, getUserId(req));
    return { success: true, message: '开始修改剧本' };
  }

  @Post(':projectId/confirm-script')
  async confirmScript(@Param('projectId') projectId: string, @Req() req: any) {
    this.pipelineService.confirmScript(projectId, getUserId(req));
    return { success: true, message: '剧本已确认，开始结构化分析' };
  }

  @Post(':projectId/diff-structurize')
  async diffStructurize(@Param('projectId') projectId: string, @Req() req: any) {
    const result = await this.pipelineService.diffStructurize(projectId);
    return result;
  }

  @Post(':projectId/apply-structurize')
  async applyStructurize(
    @Param('projectId') projectId: string,
    @Req() req: any,
    @Body() body: any,
  ) {
    const message = await this.pipelineService.applyDiffStructurize(projectId, getUserId(req), body);
    return { success: true, message };
  }

  @Post(':projectId/approve-action')
  async approveAction(
    @Param('projectId') projectId: string,
    @Req() req: any,
    @Body() body: { actionId: string },
  ) {
    const result = await this.pipelineService.executeApprovedAction(projectId, getUserId(req), body.actionId);
    return { success: true, result };
  }

  @Post(':projectId/reject-action')
  async rejectAction(
    @Param('projectId') projectId: string,
    @Req() req: any,
    @Body() body: { actionId: string },
  ) {
    await this.pipelineService.rejectAction(projectId, getUserId(req), body.actionId);
    return { success: true };
  }

  @Post(':projectId/reparse-script')
  async reparseScript(@Param('projectId') projectId: string) {
    return this.pipelineService.reparseUploadedScript(projectId);
  }

  @Post(':projectId/structurize')
  async structurize(@Param('projectId') projectId: string) {
    return this.pipelineService.structurizeEpisodes(projectId);
  }

  @Post(':projectId/backfill-numbering')
  async backfillNumbering(@Param('projectId') projectId: string) {
    const episodes = await this.episodeRepo.find({ where: { projectId }, order: { number: 'ASC' } });
    let updated = 0;
    for (const ep of episodes) {
      const structured = ep.structuredContent as any;
      if (!structured?.blocks) continue;
      let sceneIdx = 0;
      let cutIdx = 0;
      for (const block of structured.blocks) {
        if (block.type === 'scene') {
          sceneIdx++;
          cutIdx = 0;
          block.sceneNumber = sceneIdx;
        } else {
          block.sceneNumber = sceneIdx;
          if (block.type === 'action' || block.type === 'camera') {
            cutIdx++;
            block.cutNumber = cutIdx;
          }
        }
      }
      ep.structuredContent = structured;
      await this.episodeRepo.save(ep);
      updated++;
    }
    return { success: true, updated, message: `${updated}集剧本编号已补充` };
  }

  @Post(':projectId/step2-assets')
  async step2Assets(@Param('projectId') projectId: string, @Req() req: any) {
    this.pipelineService.executeStep2Assets(projectId, getUserId(req));
    return { success: true, message: '形象生成已启动' };
  }

  @Post(':projectId/step3-storyboard')
  async step3Storyboard(@Param('projectId') projectId: string, @Req() req: any) {
    this.pipelineService.executeStep3Storyboard(projectId, getUserId(req));
    return { success: true, message: '分镜拆解已启动' };
  }

  @Post(':projectId/step4-videos')
  async step4Videos(@Param('projectId') projectId: string, @Req() req: any) {
    this.pipelineService.executeStep4Videos(projectId, getUserId(req));
    return { success: true, message: '视频生成已启动' };
  }

  @Get(':projectId/bible')
  async getBible(@Param('projectId') projectId: string) {
    const bible = await this.bibleService.findByProject(projectId);
    if (!bible) return { exists: false };
    return { exists: true, bible };
  }

  @Patch(':projectId/bible')
  async patchBible(
    @Param('projectId') projectId: string,
    @Body() patch: Record<string, any>,
  ) {
    const updated = await this.bibleService.patch(projectId, patch);
    return { success: true, bible: updated };
  }

  @Patch('shot/:shotId/numbering')
  async updateShotNumbering(
    @Param('shotId') shotId: string,
    @Body() body: { sceneNumber?: number; cutNumber?: number; subCut?: string },
  ) {
    const shot = await this.shotRepo.findOneOrFail({ where: { id: shotId } });
    if (body.sceneNumber !== undefined) shot.sceneNumber = body.sceneNumber;
    if (body.cutNumber !== undefined) shot.cutNumber = body.cutNumber;
    if (body.subCut !== undefined) shot.subCut = body.subCut;
    shot.shotLabel = `S${String(shot.sceneNumber).padStart(2, '0')}-C${String(shot.cutNumber).padStart(2, '0')}-${shot.subCut}`;
    await this.shotRepo.save(shot);
    return shot;
  }

  @Get(':projectId/appearance-map')
  async getAppearanceMap(@Param('projectId') projectId: string) {
    const shots = await this.shotRepo
      .createQueryBuilder('shot')
      .innerJoin('shot.episode', 'ep')
      .where('ep.projectId = :projectId', { projectId })
      .select(['shot.characterIds', 'shot.sceneId', 'shot.sceneNumber', 'shot.cutNumber', 'shot.shotLabel'])
      .getMany();

    const characterMap: Record<string, string[]> = {};
    const sceneMap: Record<string, string[]> = {};
    const propMap: Record<string, string[]> = {};

    const hasStoryboard = shots.some(s => s.shotLabel);
    if (hasStoryboard) {
      for (const shot of shots) {
        if (!shot.shotLabel) continue;
        for (const cid of shot.characterIds || []) {
          if (!characterMap[cid]) characterMap[cid] = [];
          if (!characterMap[cid].includes(shot.shotLabel)) {
            characterMap[cid].push(shot.shotLabel);
          }
        }
        if (shot.sceneId) {
          if (!sceneMap[shot.sceneId]) sceneMap[shot.sceneId] = [];
          if (!sceneMap[shot.sceneId].includes(shot.shotLabel)) {
            sceneMap[shot.sceneId].push(shot.shotLabel);
          }
        }
      }
    }

    const episodes = await this.episodeRepo.find({ where: { projectId } });
    const characters = await this.characterRepo.find({ where: { projectId } });
    const scenes = await this.sceneRepo.find({ where: { projectId } });
    const props = await this.propRepo.find({ where: { projectId } });
    const charNameToId = new Map(characters.map(c => [c.name, c.id]));
    const sceneNameToId = new Map(scenes.map(s => [s.name, s.id]));
    const propNameToId = new Map(props.map(p => [p.name, p.id]));

    for (const ep of episodes) {
      const structured = ep.structuredContent as any;
      if (!structured?.blocks) continue;
      let currentSceneLabel = '';
      let currentSceneId: string | null = null;
      let sceneIdx = 0;

      interface CutBlock { label: string; sceneLabel: string; texts: string[] }
      const cutBlocks: CutBlock[] = [];
      let currentCutLabel = '';

      for (const block of structured.blocks) {
        if (block.type === 'scene') {
          sceneIdx++;
          currentSceneLabel = `S${String(block.sceneNumber || sceneIdx).padStart(2, '0')}`;
          currentSceneId = sceneNameToId.get(block.location || block.content) || null;
          if (!hasStoryboard && currentSceneId) {
            if (!sceneMap[currentSceneId]) sceneMap[currentSceneId] = [];
            if (!sceneMap[currentSceneId].includes(currentSceneLabel)) sceneMap[currentSceneId].push(currentSceneLabel);
          }
        } else if ((block.type === 'action' || block.type === 'camera') && block.cutNumber) {
          currentCutLabel = `${currentSceneLabel}-C${String(block.cutNumber).padStart(2, '0')}`;
          cutBlocks.push({ label: currentCutLabel, sceneLabel: currentSceneLabel, texts: [block.content || ''] });
          if (!hasStoryboard && currentSceneId) {
            if (!sceneMap[currentSceneId]) sceneMap[currentSceneId] = [];
            if (!sceneMap[currentSceneId].includes(currentCutLabel)) sceneMap[currentSceneId].push(currentCutLabel);
          }
          if (!hasStoryboard && block.character) {
            const cid = charNameToId.get(block.character);
            if (cid) {
              if (!characterMap[cid]) characterMap[cid] = [];
              if (!characterMap[cid].includes(currentCutLabel)) characterMap[cid].push(currentCutLabel);
            }
          }
        } else {
          if (cutBlocks.length > 0) {
            cutBlocks[cutBlocks.length - 1].texts.push(block.content || '');
          }
          if (!hasStoryboard && block.character) {
            const cid = charNameToId.get(block.character);
            const label = currentCutLabel || currentSceneLabel;
            if (cid && label) {
              if (!characterMap[cid]) characterMap[cid] = [];
              if (!characterMap[cid].includes(label)) characterMap[cid].push(label);
            }
          }
        }
      }

      for (const cb of cutBlocks) {
        const combinedText = cb.texts.join(' ');
        if (!hasStoryboard) {
          for (const [name, id] of charNameToId) {
            if (combinedText.includes(name)) {
              if (!characterMap[id]) characterMap[id] = [];
              if (!characterMap[id].includes(cb.label)) characterMap[id].push(cb.label);
            }
          }
        }
        for (const [name, id] of propNameToId) {
          if (combinedText.includes(name)) {
            if (!propMap[id]) propMap[id] = [];
            if (!propMap[id].includes(cb.label)) propMap[id].push(cb.label);
          }
        }
      }
    }

    return { characterMap, sceneMap, propMap };
  }
}
