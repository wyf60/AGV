import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  Character,
  CharacterAppearance,
  Scene,
  SceneAsset,
  Prop,
  PropAsset,
  Project,
  StoryBible,
  Episode,
  ArtDeliverable,
} from '../../entities';
import { LlmService } from '../ai-api/llm.service';
import { ModaiService } from '../ai-api/modai.service';
import {
  VisualStyleGuide,
  VisualAnalysisResult,
  ArtDeliverableSuggestion,
  VisualWarning,
  ArtDeliverableType,
  DELIVERABLE_SPECS,
} from './visual-director.types';

@Injectable()
export class VisualDirectorService {
  private readonly logger = new Logger(VisualDirectorService.name);

  constructor(
    @InjectRepository(Project) private projectRepo: Repository<Project>,
    @InjectRepository(StoryBible) private bibleRepo: Repository<StoryBible>,
    @InjectRepository(Character) private characterRepo: Repository<Character>,
    @InjectRepository(CharacterAppearance) private appearanceRepo: Repository<CharacterAppearance>,
    @InjectRepository(Scene) private sceneRepo: Repository<Scene>,
    @InjectRepository(SceneAsset) private sceneAssetRepo: Repository<SceneAsset>,
    @InjectRepository(Prop) private propRepo: Repository<Prop>,
    @InjectRepository(PropAsset) private propAssetRepo: Repository<PropAsset>,
    @InjectRepository(Episode) private episodeRepo: Repository<Episode>,
    @InjectRepository(ArtDeliverable) private deliverableRepo: Repository<ArtDeliverable>,
    private readonly llm: LlmService,
    private readonly modai: ModaiService,
  ) {
    this.fixStuckDeliverables();
  }

  private async fixStuckDeliverables(): Promise<void> {
    try {
      const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
      const stuck = await this.deliverableRepo
        .createQueryBuilder()
        .update()
        .set({ status: 'failed' as any, errorMessage: '生成超时（服务重启时清理）' })
        .where('status = :status AND "updatedAt" < :cutoff', {
          status: 'generating',
          cutoff: fiveMinAgo,
        })
        .execute();
      if (stuck.affected && stuck.affected > 0) {
        this.logger.log(`Fixed ${stuck.affected} stuck deliverable(s) on startup`);
      }
    } catch (err: any) {
      this.logger.warn(`Failed to fix stuck deliverables: ${err.message}`);
    }
  }

  /**
   * Synthesize a VisualStyleGuide from Story Bible + project data (persisted to DB)
   */
  async synthesizeStyleGuide(projectId: string, forceRefresh = false): Promise<VisualStyleGuide> {
    if (!forceRefresh) {
      const project = await this.projectRepo.findOne({ where: { id: projectId } });
      if (project?.visualStyleGuide) {
        return project.visualStyleGuide as unknown as VisualStyleGuide;
      }
    }

    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const bible = await this.bibleRepo.findOne({ where: { projectId } });

    const summary = project.scriptSummary as any;
    const bibleData = bible as any;

    const prompt = `You are a professional Visual Director for a film/animation production. Based on the following project information, synthesize a comprehensive Visual Style Guide.

PROJECT VISUAL STYLE: ${project.visualStyle || 'not specified'}
ASPECT RATIO: ${(project as any).aspectRatio || '16:9'}

${bibleData?.tone ? `TONE & MOOD: ${bibleData.tone}` : ''}
${bibleData?.worldview?.timeAndSpace ? `ERA & SETTING: ${bibleData.worldview.timeAndSpace}` : ''}
${bibleData?.themes?.length ? `THEMES: ${bibleData.themes.join(', ')}` : ''}
${bibleData?.forbidden?.length ? `FORBIDDEN ELEMENTS: ${bibleData.forbidden.join('; ')}` : ''}
${Array.isArray(summary?.visualKeywords) && summary.visualKeywords.length ? `VISUAL KEYWORDS: ${summary.visualKeywords.join(', ')}` : ''}
${summary?.tone ? `NARRATIVE TONE: ${summary.tone}` : ''}
${summary?.background ? `BACKGROUND: ${summary.background}` : ''}

Output a JSON object with these fields:
{
  "palette": ["color1", "color2", ...],  // 3-6 dominant colors for the project
  "lightingLanguage": "description of lighting approach",
  "materialPreference": "dominant material/texture language",
  "eraConstraints": ["constraint1", ...],  // historical accuracy rules
  "forbidden": ["item1", ...],  // things that must never appear
  "cameraStyle": "camera/composition language",
  "referenceKeywords": ["keyword1", ...],  // 5-8 art direction keywords
  "tone": "overall emotional/visual tone in one sentence"
}`;

    try {
      const result = await this.llm.chatJson('artist', [{ role: 'user', content: prompt }], { maxTokens: 2048 });
      if (result && typeof result === 'object') {
        const guide: VisualStyleGuide = {
          palette: result.palette || [],
          lightingLanguage: result.lightingLanguage || '',
          materialPreference: result.materialPreference || '',
          eraConstraints: result.eraConstraints || [],
          forbidden: result.forbidden || bibleData?.forbidden || [],
          cameraStyle: result.cameraStyle || '',
          referenceKeywords: result.referenceKeywords || (Array.isArray(summary?.visualKeywords) ? summary.visualKeywords : []),
          tone: result.tone || bibleData?.tone || '',
        };
        await this.projectRepo.update(projectId, { visualStyleGuide: guide as any });
        return guide;
      }
    } catch (err) {
      this.logger.warn(`Failed to synthesize style guide for ${projectId}: ${err.message}`);
    }

    const fallback: VisualStyleGuide = {
      palette: [],
      lightingLanguage: '',
      materialPreference: '',
      eraConstraints: [],
      forbidden: bibleData?.forbidden || [],
      cameraStyle: '',
      referenceKeywords: Array.isArray(summary?.visualKeywords) ? summary.visualKeywords : [],
      tone: bibleData?.tone || '',
    };
    return fallback;
  }

  /**
   * Analyze project assets and suggest deliverables (persisted to DB)
   */
  async analyzeAndSuggest(projectId: string, forceRefresh = false): Promise<VisualAnalysisResult> {
    if (!forceRefresh) {
      const project = await this.projectRepo.findOne({ where: { id: projectId } });
      if (project?.visualAnalysisCache) {
        return project.visualAnalysisCache as unknown as VisualAnalysisResult;
      }
    }

    const styleGuide = await this.synthesizeStyleGuide(projectId, forceRefresh);
    const characters = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
    const scenes = await this.sceneRepo.find({ where: { projectId } });
    const props = await this.propRepo.find({ where: { projectId } });
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    const sceneIds = scenes.map(s => s.id);
    const sceneAssets = sceneIds.length > 0
      ? await this.sceneAssetRepo.find({ where: { sceneId: In(sceneIds) } })
      : [];
    const propIds = props.map(p => p.id);
    const propAssets = propIds.length > 0
      ? await this.propAssetRepo.find({ where: { propId: In(propIds) } })
      : [];

    const suggestions: ArtDeliverableSuggestion[] = [];
    const warnings: VisualWarning[] = [];

    // 1. Height Chart: if 2+ main characters with images
    const mainChars = characters.filter(c => c.type === '主角' || c.type === '配角');
    const charsWithImages = mainChars.filter(c =>
      c.appearances?.some(a => a.imageUrl),
    );
    if (charsWithImages.length >= 2) {
      suggestions.push({
        type: 'height-chart',
        title: '多角色身高比例图',
        reason: `检测到 ${charsWithImages.length} 个主要角色已有形象图，建议生成身高比例对照图以锁定角色间比例关系`,
        priority: 'high',
        params: { characterIds: charsWithImages.map(c => c.id) },
      });
    }

    // 2. Costume Overview: if any character has 2+ appearances
    for (const char of characters) {
      const variantCount = char.appearances?.filter(a => a.imageUrl)?.length || 0;
      if (variantCount >= 2) {
        suggestions.push({
          type: 'costume-overview',
          title: `${char.name} 多形象总览`,
          reason: `${char.name} 有 ${variantCount} 套造型已生成形象图，建议生成多造型对比总览以确保面部一致性`,
          priority: 'high',
          params: { characterId: char.id },
        });
      }
    }

    // 3. Turnaround: for main characters that only have front view
    for (const char of mainChars) {
      const baseApp = char.appearances?.find(a => a.type === '基础形象' && a.imageUrl);
      if (baseApp && !baseApp.sideImageUrl && !baseApp.backImageUrl) {
        suggestions.push({
          type: 'turnaround',
          title: `${char.name} 标准转面图`,
          reason: `${char.name} 目前只有正面图，建议生成标准 5 角度转面图以确保后续分镜角度一致`,
          priority: 'medium',
          params: { characterId: char.id, appearanceId: baseApp.id },
        });
      }
    }

    // 3b. Expression Sheet: for main characters with images
    for (const char of charsWithImages) {
      suggestions.push({
        type: 'expression-sheet',
        title: `${char.name} 表情图示`,
        reason: `${char.name} 已有基础形象，建议生成表情图示（6基础+性格特征表情）以规范后续分镜表演`,
        priority: 'medium',
        params: { characterId: char.id },
      });
    }

    // 3c. Character Design Sheet: comprehensive per-character sheet
    for (const char of charsWithImages) {
      const variantCount = char.appearances?.filter(a => a.imageUrl)?.length || 1;
      suggestions.push({
        type: 'character-design-sheet',
        title: `${char.name} 综合设定图`,
        reason: `为 ${char.name} 生成综合设定图（全身+转面+表情+细节+色板）${variantCount >= 2 ? `，含 ${variantCount} 套造型变体` : ''}`,
        priority: 'high',
        params: { characterId: char.id },
      });
    }

    // 4. Character-Prop Scale: prioritize accessory props with character associations
    if (props.length > 0 && charsWithImages.length > 0) {
      const accessoryProps = props.filter(p =>
        p.category === '角色配饰' && p.relatedCharacterIds?.length > 0
      );
      const keyProps = (accessoryProps.length > 0 ? accessoryProps : props).filter(p => {
        const assets = propAssets.filter(a => a.propId === p.id && a.imageUrl);
        return assets.length > 0;
      });
      if (keyProps.length > 0) {
        suggestions.push({
          type: 'char-prop-scale',
          title: '角色-道具比例图',
          reason: `${keyProps.length} 个${accessoryProps.length > 0 ? '角色配饰' : '道具'}已有图像，建议生成角色持有道具的比例参考图`,
          priority: 'medium',
          params: { propIds: keyProps.map(p => p.id) },
        });
      }
    }

    // 5. Character-Scene Scale: for main scenes with images
    const scenesWithImages = scenes.filter(s =>
      sceneAssets.some(a => a.sceneId === s.id && a.imageUrl),
    );
    if (scenesWithImages.length > 0 && charsWithImages.length > 0) {
      const mainScenes = scenesWithImages.slice(0, 3);
      suggestions.push({
        type: 'char-scene-scale',
        title: '角色-场景比例图',
        reason: `${scenesWithImages.length} 个场景已有远景图，建议为主要场景生成角色在场景中的比例参考`,
        priority: 'medium',
        params: { sceneIds: mainScenes.map(s => s.id) },
      });
    }

    // 6. Color Script: if we have enough scene images
    if (scenesWithImages.length >= 3) {
      suggestions.push({
        type: 'color-script',
        title: '全剧色彩脚本',
        reason: `已有 ${scenesWithImages.length} 个场景图像，建议生成色彩脚本以规划全剧情绪色彩弧线`,
        priority: 'medium',
        params: { sceneIds: scenesWithImages.map(s => s.id) },
      });
    }

    // 7. Lineup: analyze script for group scenes
    if (episodes.length > 0 && mainChars.length >= 3) {
      suggestions.push({
        type: 'lineup',
        title: '多角色站位图',
        reason: `${mainChars.length} 个主要角色，建议为关键群戏场景生成站位调度参考图`,
        priority: 'low',
        params: { characterIds: mainChars.map(c => c.id) },
      });
    }

    // 8. Panorama: for main/key scenes
    const keyScenes = scenesWithImages.filter(s => {
      const episodeCount = episodes.filter(e => (e as any).sceneIds?.includes(s.id)).length;
      return episodeCount >= 2 || s.name.includes('主') || scenes.indexOf(s) < 3;
    });
    if (keyScenes.length > 0) {
      for (const scene of keyScenes.slice(0, 3)) {
        suggestions.push({
          type: 'panorama-equirect',
          title: `${scene.name} 全景图`,
          reason: `${scene.name} 是高频出现场景，建议生成 360 度全景图用于后续取机位`,
          priority: 'low',
          params: { sceneId: scene.id },
        });
      }
    }

    // Warnings
    if (styleGuide.forbidden.length > 0) {
      warnings.push({
        severity: 'info',
        category: 'forbidden',
        message: `视觉禁则已生效：${styleGuide.forbidden.join('；')}`,
      });
    }

    if (styleGuide.eraConstraints.length > 0) {
      warnings.push({
        severity: 'info',
        category: 'era',
        message: `时代约束：${styleGuide.eraConstraints.join('；')}`,
      });
    }

    const panoramaScenes = scenesWithImages.map(s => ({
      id: s.id,
      name: s.name,
      recommended: keyScenes.some(ks => ks.id === s.id),
    }));

    const result = { styleGuide, suggestions, warnings, panoramaScenes };
    await this.projectRepo.update(projectId, { visualAnalysisCache: result as any }).catch(() => {});
    return result;
  }

  /**
   * Build prompt for a specific deliverable type
   */
  buildDeliverablePrompt(
    type: ArtDeliverableType,
    params: Record<string, any>,
    styleGuide: VisualStyleGuide,
  ): string {
    const spec = DELIVERABLE_SPECS[type];
    const styleAppend = styleGuide.referenceKeywords.length > 0
      ? `, ${styleGuide.referenceKeywords.slice(0, 4).join(', ')}`
      : '';

    switch (type) {
      case 'height-chart':
        return `character height comparison reference sheet, ${params.characterDescriptions || 'multiple characters'} standing side by side on the SAME flat baseline, clean white background, left-side vertical height ruler marked every 10cm from 0 to 210cm, all characters facing forward in neutral standing pose, CLEARLY SEPARATED with even spacing between each character (NO overlapping), sorted by height from shortest (left) to tallest (right), each character labeled with name and height in cm below their feet, front view, full body, professional character design reference sheet${styleAppend}`;

      case 'char-prop-scale':
        return `character prop scale reference, ${params.characterDescription || 'character'} holding ${params.propDescription || 'prop item'}, full body standing pose showing correct size proportion between character and prop, white background, clean reference sheet style${styleAppend}`;

      case 'char-scene-scale':
        return `${params.sceneDescription || 'environment scene'}, with ${params.characterDescription || 'character figure'} standing in the scene showing correct human-to-environment scale proportion, wide establishing shot, scale reference${styleAppend}`;

      case 'lineup':
        return `scene blocking reference diagram, ${params.sceneDescription || 'interior scene'}, ${params.characterPositions || 'multiple characters positioned at various locations'}, showing spatial relationships between characters, 3/4 overhead view, clear character distinction by silhouette and costume${styleAppend}`;

      case 'costume-overview':
        return `character costume variation sheet, same character ${params.characterDescription || ''} shown in ${params.costumeCount || 3} different outfits side by side, consistent face and body proportions across all variations, white background, labeled reference sheet layout${styleAppend}`;

      case 'color-script':
        return `color script for a ${params.genre || 'dramatic'} film, ${params.sceneCount || 8} sequential color mood thumbnail panels arranged in a horizontal strip showing emotional color progression: ${params.colorProgression || 'warm to cool to warm'}, cinematic color palette reference, minimal detail, focus on atmosphere and color mood${styleAppend}`;

      case 'turnaround':
        return `character turnaround reference sheet, ${params.characterDescription || 'character'}, 5 rotation views in one image: front view, 3/4 front view, side profile, 3/4 back view, back view, consistent proportions and design across all angles, neutral standing pose, white background, professional character design sheet${styleAppend}`;

      case 'panorama-equirect':
        return `equirectangular 360 degree panoramic view of ${params.sceneDescription || 'environment'}, seamless left-right wrap, full environment visible in all directions including ceiling and floor, ${styleGuide.lightingLanguage || 'natural lighting'}, highly detailed environment${styleAppend}`;

      case 'panorama-cubemap':
        return `${params.faceDirection || 'front'} view of ${params.sceneDescription || 'environment'}, looking ${params.faceDirection || 'forward'}, cubemap face, 90 degree field of view, ${styleGuide.lightingLanguage || 'natural lighting'}, seamless edges${styleAppend}`;

      case 'expression-sheet':
        return `character expression reference sheet, ${params.characterDescription || 'character'}, ${params.expressionCount || 8} different facial expressions shown as bust portraits in a grid layout (2 rows x 4 columns), expressions: ${params.expressionList || 'happy, angry, sad, fear, surprise, calm, determined, gentle smile'}, SAME character with consistent face features and hairstyle across ALL expressions, each expression labeled in Chinese below, white background, professional animation expression sheet${styleAppend}`;

      case 'character-design-sheet': {
        const eraConstraint = params.era ? `, MUST strictly follow ${params.era} era aesthetics - no modern elements allowed` : '';
        if (params.variantCount && params.variantCount >= 2) {
          return `professional character variation design sheet, ${params.characterDescription || 'character'}${eraConstraint}, ${params.variantCount} outfit variations shown side by side in columns, each variant has: full body hero shot + 3-angle turnaround views (front, side, back) below, shared color palette and character profile at bottom center, detail close-ups of key accessories/costume elements, clean white background, CN+EN bilingual headers "角色造型变化参考图 / CHARACTER VARIATION SHEET", professional pre-production art style${styleAppend}`;
        }
        return `professional single character design sheet for ${params.characterDescription || 'character'}${eraConstraint}, layout: center full body hero shot, left side 5-angle turnaround (front, 3/4 front, side, 3/4 back, back), right side expression grid (${params.expressionCount || 8} expressions as bust portraits), bottom left detail close-ups (costume/accessories), bottom center color palette + character profile text (include character name and role in Chinese), bottom right 2-3 representative action poses, clean white background, CN+EN bilingual headers "角色设定图 / CHARACTER DESIGN SHEET", professional pre-production art style${styleAppend}`;
      }

      default:
        return params.description || '';
    }
  }

  /**
   * Get visual context string for injection into generateImagePrompt
   */
  async getVisualContext(projectId: string): Promise<string> {
    const bible = await this.bibleRepo.findOne({ where: { projectId } });
    if (!bible) return '';

    const project = await this.projectRepo.findOne({ where: { id: projectId } });
    const data = bible as any;
    const summary = (project as any)?.scriptSummary;

    const parts: string[] = [];
    if (data.tone) parts.push(`Tone: ${data.tone}`);
    if (data.forbidden?.length) parts.push(`Forbidden: ${data.forbidden.join('; ')}`);
    if (data.worldview?.timeAndSpace) parts.push(`Era: ${data.worldview.timeAndSpace}`);
    if (Array.isArray(summary?.visualKeywords) && summary.visualKeywords.length) parts.push(`Keywords: ${summary.visualKeywords.join(', ')}`);

    return parts.join('\n');
  }

  // ==================== Art Deliverable CRUD & Generation ====================

  async listDeliverables(projectId: string, category?: string): Promise<ArtDeliverable[]> {
    const where: any = { projectId };
    if (category) {
      where.category = category;
    }
    return this.deliverableRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async generateDeliverable(
    projectId: string,
    type: ArtDeliverableType,
    params: Record<string, any>,
  ): Promise<ArtDeliverable> {
    const styleGuide = await this.synthesizeStyleGuide(projectId);
    const project = await this.projectRepo.findOneOrFail({ where: { id: projectId } });
    const spec = DELIVERABLE_SPECS[type];

    const enrichedParams = await this.enrichParams(projectId, type, params);

    if (spec.requiresRef && (!enrichedParams.referenceImageUrls || enrichedParams.referenceImageUrls.length === 0)) {
      const missingNames = enrichedParams._missingCharacters || [];
      const msg = missingNames.length > 0
        ? `请先为以下角色生成基础形象图：${missingNames.join('、')}`
        : '缺少必要的参考图片，请先生成相关角色/场景的基础图像';
      throw new Error(msg);
    }

    const prompt = this.buildDeliverablePrompt(type, enrichedParams, styleGuide);

    const deliverable = this.deliverableRepo.create({
      projectId,
      type,
      title: params.title || spec.label,
      description: spec.description,
      status: 'generating',
      params: enrichedParams,
      lastPrompt: prompt,
      sourceAssetIds: enrichedParams._sourceAssetIds || null,
      category: spec.category,
    });
    const saved = await this.deliverableRepo.save(deliverable);

    this.generateDeliverableAsync(saved, prompt, type, enrichedParams, project).catch(err => {
      this.logger.error(`Deliverable generation failed: ${err.message}`);
    });

    return saved;
  }

  async reviseDeliverable(
    deliverableId: string,
    revisionNotes: string,
  ): Promise<ArtDeliverable> {
    const existing = await this.deliverableRepo.findOneOrFail({ where: { id: deliverableId } });
    const project = await this.projectRepo.findOneOrFail({ where: { id: existing.projectId } });
    const styleGuide = await this.synthesizeStyleGuide(existing.projectId);
    const spec = DELIVERABLE_SPECS[existing.type as ArtDeliverableType];

    const revisedPrompt = `${existing.lastPrompt}\n\nREVISION INSTRUCTIONS (must follow): ${revisionNotes}`;

    const deliverable = this.deliverableRepo.create({
      projectId: existing.projectId,
      type: existing.type,
      title: existing.title,
      description: existing.description,
      status: 'generating',
      params: existing.params,
      lastPrompt: revisedPrompt,
      sourceAssetIds: existing.sourceAssetIds,
      category: existing.category,
      revisionNotes,
      version: (existing.version || 1) + 1,
    });
    const saved = await this.deliverableRepo.save(deliverable);

    const enrichedParams = existing.params || {};
    this.generateDeliverableAsync(saved, revisedPrompt, existing.type as ArtDeliverableType, enrichedParams, project).catch(err => {
      this.logger.error(`Deliverable revision failed: ${err.message}`);
    });

    return saved;
  }

  private readonly GENERATION_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

  private async generateDeliverableAsync(
    deliverable: ArtDeliverable,
    prompt: string,
    type: ArtDeliverableType,
    params: Record<string, any>,
    project: any,
  ): Promise<void> {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('生成超时（5分钟），请重试')), this.GENERATION_TIMEOUT_MS),
    );

    try {
      await Promise.race([
        this.doGenerateDeliverable(deliverable, prompt, type, params),
        timeoutPromise,
      ]);
    } catch (err: any) {
      this.logger.error(`Deliverable ${deliverable.id} generation error: ${err.message}`);
      await this.deliverableRepo.update(deliverable.id, {
        status: 'failed',
        errorMessage: err.message || '生成失败',
      } as any).catch(() => {});
    }
  }

  private async doGenerateDeliverable(
    deliverable: ArtDeliverable,
    prompt: string,
    type: ArtDeliverableType,
    params: Record<string, any>,
  ): Promise<void> {
    const spec = DELIVERABLE_SPECS[type];

    if (type === 'panorama-cubemap') {
      const faces = ['front', 'right', 'back', 'left', 'top', 'bottom'];
      const imageUrls: string[] = [];
      const mainImageUrl = params.referenceImageUrl;

      for (const face of faces) {
        const faceParams = { ...params, faceDirection: face };
        const facePrompt = this.buildDeliverablePrompt(type, faceParams, params._styleGuide || {} as any);

        let results;
        if (mainImageUrl) {
          results = await this.modai.withRetry(
            () => this.modai.imageToImageGpt(facePrompt, [mainImageUrl], { size: '1024x1024' }),
            { label: `cubemap-${face}-${deliverable.id}` },
          );
        } else {
          results = await this.modai.withRetry(
            () => this.modai.textToImageGpt(facePrompt, { size: '1024x1024' }),
            { label: `cubemap-${face}-${deliverable.id}` },
          );
        }

        if (results.length > 0) {
          imageUrls.push(results[0].imageUrl);
        }
      }

      await this.deliverableRepo.update(deliverable.id, {
        status: 'completed',
        imageUrls,
        imageUrl: imageUrls[0] || null,
      } as any);
    } else {
      const referenceImages = params.referenceImageUrls as string[] | undefined;
      let results;

      if (referenceImages?.length) {
        results = await this.modai.withRetry(
          () => this.modai.imageToImageGpt(prompt, referenceImages, { size: spec.size as any }),
          { label: `deliverable-${type}-${deliverable.id}` },
        );
      } else {
        results = await this.modai.withRetry(
          () => this.modai.textToImageGpt(prompt, { size: spec.size as any }),
          { label: `deliverable-${type}-${deliverable.id}` },
        );
      }

      if (results.length > 0) {
        await this.deliverableRepo.update(deliverable.id, {
          status: 'completed',
          imageUrl: results[0].imageUrl,
        } as any);
      } else {
        await this.deliverableRepo.update(deliverable.id, {
          status: 'failed',
          errorMessage: '图像生成无结果',
        } as any);
      }
    }
  }

  async cancelDeliverable(deliverableId: string): Promise<void> {
    await this.deliverableRepo.update(deliverableId, {
      status: 'failed',
      errorMessage: '用户取消',
    } as any);
  }

  async regenerateDeliverable(deliverableId: string): Promise<ArtDeliverable> {
    const existing = await this.deliverableRepo.findOneOrFail({ where: { id: deliverableId } });
    const type = existing.type as ArtDeliverableType;
    const project = await this.projectRepo.findOneOrFail({ where: { id: existing.projectId } });
    const styleGuide = await this.synthesizeStyleGuide(existing.projectId);

    const enrichedParams = await this.enrichParams(existing.projectId, type, existing.params || {});
    const prompt = this.buildDeliverablePrompt(type, enrichedParams, styleGuide);

    const deliverable = this.deliverableRepo.create({
      projectId: existing.projectId,
      type: existing.type,
      title: existing.title,
      description: existing.description,
      status: 'generating',
      params: existing.params,
      lastPrompt: prompt,
      sourceAssetIds: enrichedParams.sourceAssetIds || existing.sourceAssetIds,
      category: existing.category,
      version: (existing.version || 1) + 1,
    });
    const saved = await this.deliverableRepo.save(deliverable);

    this.generateDeliverableAsync(saved, prompt, type, enrichedParams, project).catch(err => {
      this.logger.error(`Deliverable regeneration failed: ${err.message}`);
    });

    return saved;
  }

  async deleteDeliverable(deliverableId: string): Promise<void> {
    await this.deliverableRepo.delete(deliverableId);
  }

  private async enrichParams(
    projectId: string,
    type: ArtDeliverableType,
    params: Record<string, any>,
  ): Promise<Record<string, any>> {
    const enriched = { ...params };
    const sourceAssetIds: string[] = [];
    const missingCharacters: string[] = [];

    switch (type) {
      case 'height-chart': {
        const chars = await this.characterRepo.find({
          where: { projectId },
          relations: ['appearances'],
        });
        const targetIds = params.characterIds as string[] | undefined;
        const mainChars = targetIds
          ? chars.filter(c => targetIds.includes(c.id))
          : chars.filter(c => c.type === '主角' || c.type === '配角');

        const withImages: typeof mainChars = [];
        for (const c of mainChars) {
          const app = c.appearances?.find(a => a.imageUrl);
          if (app) {
            withImages.push(c);
            sourceAssetIds.push(c.id);
          } else {
            missingCharacters.push(c.name);
          }
        }

        const descriptions = withImages.map(c => {
          const app = c.appearances?.find(a => a.type === '基础形象') || c.appearances?.[0];
          const height = params.heights?.[c.id] || '';
          return `${c.name}${height ? ` (${height}cm)` : ''}: ${app?.description || c.description || ''}`;
        });
        enriched.characterDescriptions = descriptions.join('; ');
        enriched.referenceImageUrls = withImages
          .map(c => c.appearances?.find(a => a.imageUrl)?.imageUrl)
          .filter(Boolean);
        break;
      }

      case 'expression-sheet': {
        const charId = params.characterId;
        if (charId) {
          const char = await this.characterRepo.findOne({
            where: { id: charId },
            relations: ['appearances'],
          });
          if (char) {
            const app = char.appearances?.find(a => a.imageUrl);
            if (app) {
              sourceAssetIds.push(char.id);
              enriched.characterDescription = app.description || char.description || char.name;
              enriched.referenceImageUrls = [app.imageUrl!];
              enriched.expressionCount = params.expressions?.length || 8;
              enriched.expressionList = params.expressions?.join(', ') ||
                'happy, angry, sad, fear, surprise, calm, determined, gentle smile';
            } else {
              missingCharacters.push(char.name);
            }
          }
        }
        break;
      }

      case 'character-design-sheet': {
        const charId = params.characterId;
        if (charId) {
          const char = await this.characterRepo.findOne({
            where: { id: charId },
            relations: ['appearances'],
          });
          if (char) {
            const appsWithImages = char.appearances?.filter(a => a.imageUrl) || [];
            if (appsWithImages.length > 0) {
              sourceAssetIds.push(char.id);
              const project = await this.projectRepo.findOne({ where: { id: projectId } });
              const summary = project?.scriptSummary as any;
              const era = summary?.background || summary?.setting || '';
              const baseApp = appsWithImages.find(a => a.type === '基础形象') || appsWithImages[0];

              // Fetch related accessory props
              const relatedProps = await this.propRepo.find({ where: { projectId } });
              const accessories = relatedProps.filter(p =>
                p.category === '角色配饰' && p.relatedCharacterIds?.includes(charId)
              );
              const accessoryDesc = accessories.length > 0
                ? `配饰道具: ${accessories.map(p => `${p.name}(${p.description?.slice(0, 40) || ''})`).join(', ')}`
                : '';

              const descParts = [
                char.name,
                char.type,
                era ? `时代背景: ${era}` : '',
                char.description || '',
                baseApp?.description ? `造型: ${baseApp.description}` : '',
                accessoryDesc,
              ].filter(Boolean);
              enriched.characterDescription = descParts.join(', ');
              enriched.era = era;
              enriched.variantCount = appsWithImages.length;
              enriched.referenceImageUrls = appsWithImages.map(a => a.imageUrl!);
              enriched.expressionCount = params.expressions?.length || 8;
            } else {
              missingCharacters.push(char.name);
            }
          }
        }
        break;
      }

      case 'costume-overview': {
        if (params.characterId) {
          const char = await this.characterRepo.findOne({
            where: { id: params.characterId },
            relations: ['appearances'],
          });
          if (char) {
            const appsWithImages = char.appearances?.filter(a => a.imageUrl) || [];
            if (appsWithImages.length > 0) {
              sourceAssetIds.push(char.id);
              enriched.characterDescription = char.description || char.name;
              enriched.costumeCount = appsWithImages.length;
              enriched.referenceImageUrls = appsWithImages.map(a => a.imageUrl!);
            } else {
              missingCharacters.push(char.name);
            }
          }
        }
        break;
      }

      case 'turnaround': {
        if (params.appearanceId) {
          const app = await this.appearanceRepo.findOne({ where: { id: params.appearanceId } });
          if (app) {
            enriched.characterDescription = app.description || '';
            if (app.imageUrl) {
              enriched.referenceImageUrls = [app.imageUrl];
              sourceAssetIds.push(app.id);
            } else {
              missingCharacters.push('该角色形象');
            }
          }
        } else if (params.characterId) {
          const char = await this.characterRepo.findOne({
            where: { id: params.characterId },
            relations: ['appearances'],
          });
          if (char) {
            const app = char.appearances?.find(a => a.imageUrl);
            if (app) {
              enriched.characterDescription = app.description || char.description || char.name;
              enriched.referenceImageUrls = [app.imageUrl!];
              sourceAssetIds.push(char.id);
            } else {
              missingCharacters.push(char.name);
            }
          }
        }
        break;
      }

      case 'char-prop-scale': {
        if (params.propIds?.length) {
          const prop = await this.propRepo.findOne({ where: { id: params.propIds[0] } });
          const chars = await this.characterRepo.find({
            where: { projectId },
            relations: ['appearances'],
          });
          // Prefer the prop's related character, fall back to main character
          let targetChar = prop?.relatedCharacterIds?.length
            ? chars.find(c => prop.relatedCharacterIds.includes(c.id))
            : undefined;
          if (!targetChar) targetChar = chars.find(c => c.type === '主角');

          enriched.propDescription = prop?.description || prop?.name || '';
          enriched.characterDescription = targetChar?.appearances?.[0]?.description || targetChar?.description || '';
          const charImg = targetChar?.appearances?.find(a => a.imageUrl)?.imageUrl;
          if (charImg) {
            enriched.referenceImageUrls = [charImg];
            sourceAssetIds.push(targetChar!.id);
          } else if (targetChar) {
            missingCharacters.push(targetChar.name);
          }
        }
        break;
      }

      case 'char-scene-scale': {
        if (params.sceneIds?.length) {
          const scene = await this.sceneRepo.findOne({ where: { id: params.sceneIds[0] } });
          const sceneAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: params.sceneIds[0] } });
          const chars = await this.characterRepo.find({
            where: { projectId },
            relations: ['appearances'],
          });
          const mainChar = chars.find(c => c.type === '主角');
          enriched.sceneDescription = scene?.description || scene?.name || '';
          enriched.characterDescription = mainChar?.name || '';
          const refs: string[] = [];
          if (sceneAsset?.imageUrl) {
            refs.push(sceneAsset.imageUrl);
            sourceAssetIds.push(sceneAsset.id);
          }
          const charImg = mainChar?.appearances?.find(a => a.imageUrl)?.imageUrl;
          if (charImg) {
            refs.push(charImg);
            sourceAssetIds.push(mainChar!.id);
          }
          enriched.referenceImageUrls = refs.length > 0 ? refs : undefined;
        }
        break;
      }

      case 'color-script': {
        const scenes = await this.sceneRepo.find({ where: { projectId } });
        enriched.sceneCount = Math.min(scenes.length, 12);
        const colorHints = scenes.slice(0, 12).map(s => {
          const timeMatch = s.name.match(/(日|夜|晨|暮|黄昏)/);
          return timeMatch ? timeMatch[0] : '';
        }).filter(Boolean);
        enriched.colorProgression = colorHints.length > 0
          ? colorHints.join(' -> ')
          : 'warm daylight to cool twilight to dark night';
        break;
      }

      case 'panorama-equirect':
      case 'panorama-cubemap': {
        if (params.sceneId) {
          const scene = await this.sceneRepo.findOne({ where: { id: params.sceneId } });
          const sceneAsset = await this.sceneAssetRepo.findOne({ where: { sceneId: params.sceneId } });
          enriched.sceneDescription = scene?.description || scene?.name || '';
          if (sceneAsset?.imageUrl) {
            enriched.referenceImageUrl = sceneAsset.imageUrl;
            enriched.referenceImageUrls = [sceneAsset.imageUrl];
            sourceAssetIds.push(sceneAsset.id);
          }
        }
        break;
      }

      case 'lineup': {
        const chars = await this.characterRepo.find({
          where: { projectId },
          relations: ['appearances'],
        });
        const mainChars = chars.filter(c => c.type === '主角' || c.type === '配角');
        const withImages = mainChars.filter(c => c.appearances?.some(a => a.imageUrl));
        const without = mainChars.filter(c => !c.appearances?.some(a => a.imageUrl));

        withImages.forEach(c => sourceAssetIds.push(c.id));
        without.forEach(c => missingCharacters.push(c.name));

        enriched.characterPositions = withImages.map(c => `${c.name}`).join(', ') + ' in a group scene';
        enriched.sceneDescription = 'dramatic group scene with clear spatial arrangement';
        enriched.referenceImageUrls = withImages
          .map(c => c.appearances?.find(a => a.imageUrl)?.imageUrl)
          .filter(Boolean);
        break;
      }
    }

    enriched._sourceAssetIds = sourceAssetIds;
    enriched._missingCharacters = missingCharacters;
    return enriched;
  }

  // ==================== QC & Consistency Check ====================

  /**
   * Post-generation quality check: analyze generated assets for consistency issues
   */
  async runQualityCheck(projectId: string): Promise<{ issues: VisualWarning[]; score: number; summary: string }> {
    const characters = await this.characterRepo.find({ where: { projectId }, relations: ['appearances'] });
    const scenes = await this.sceneRepo.find({ where: { projectId } });
    const props = await this.propRepo.find({ where: { projectId } });
    const qcSceneIds = scenes.map(s => s.id);
    const sceneAssets = qcSceneIds.length > 0
      ? await this.sceneAssetRepo.find({ where: { sceneId: In(qcSceneIds) } })
      : [];
    const qcPropIds = props.map(p => p.id);
    const propAssets = qcPropIds.length > 0
      ? await this.propAssetRepo.find({ where: { propId: In(qcPropIds) } })
      : [];
    const bible = await this.bibleRepo.findOne({ where: { projectId } });

    const issues: VisualWarning[] = [];
    let score = 100;

    // Check 1: Characters with no generated images
    const charsWithoutImages = characters.filter(c =>
      !c.appearances?.some(a => a.imageUrl),
    );
    if (charsWithoutImages.length > 0) {
      issues.push({
        severity: 'warning',
        category: 'missing',
        message: `${charsWithoutImages.length} 个角色尚未生成形象图：${charsWithoutImages.map(c => c.name).join('、')}`,
        relatedAssets: charsWithoutImages.map(c => c.id),
      });
      score -= charsWithoutImages.length * 5;
    }

    // Check 2: Scenes with no images
    const scenesWithoutImages = scenes.filter(s =>
      !sceneAssets.some(a => a.sceneId === s.id && a.imageUrl),
    );
    if (scenesWithoutImages.length > 0) {
      issues.push({
        severity: 'warning',
        category: 'missing',
        message: `${scenesWithoutImages.length} 个场景尚未生成场景图：${scenesWithoutImages.map(s => s.name).join('、')}`,
        relatedAssets: scenesWithoutImages.map(s => s.id),
      });
      score -= scenesWithoutImages.length * 3;
    }

    // Check 3: Props with no images
    const propsWithoutImages = props.filter(p =>
      !propAssets.some(a => a.propId === p.id && a.imageUrl),
    );
    if (propsWithoutImages.length > 0) {
      issues.push({
        severity: 'info',
        category: 'missing',
        message: `${propsWithoutImages.length} 个道具尚未生成道具图`,
        relatedAssets: propsWithoutImages.map(p => p.id),
      });
      score -= propsWithoutImages.length * 2;
    }

    // Check 4: Era constraint violations (check generated prompts)
    const bibleData = bible as any;
    if (bibleData?.forbidden?.length) {
      const allPrompts = [
        ...characters.flatMap(c => c.appearances?.map(a => a.lastPrompt || '') || []),
        ...sceneAssets.map(a => (a as any).lastPrompt || ''),
        ...propAssets.map(a => (a as any).lastPrompt || ''),
      ].filter(Boolean);

      for (const forbidden of bibleData.forbidden) {
        const violating = allPrompts.filter(p =>
          p.toLowerCase().includes(forbidden.toLowerCase()),
        );
        if (violating.length > 0) {
          issues.push({
            severity: 'error',
            category: 'forbidden',
            message: `检测到禁用元素"${forbidden}"可能出现在 ${violating.length} 个生成 prompt 中`,
          });
          score -= 10;
        }
      }
    }

    // Check 5: Main characters need turnaround views
    const mainCharsWithOnlyFront = characters.filter(c => {
      if (c.type !== '主角') return false;
      const baseApp = c.appearances?.find(a => a.type === '基础形象');
      return baseApp?.imageUrl && !baseApp.sideImageUrl && !baseApp.backImageUrl;
    });
    if (mainCharsWithOnlyFront.length > 0) {
      issues.push({
        severity: 'info',
        category: 'consistency',
        message: `${mainCharsWithOnlyFront.length} 个主角只有正面图，建议生成转面图以确保后续分镜角度一致性`,
        relatedAssets: mainCharsWithOnlyFront.map(c => c.id),
      });
    }

    // Check 6: Multiple main characters need height comparison
    const mainCharsWithImages = characters.filter(c =>
      (c.type === '主角' || c.type === '配角') && c.appearances?.some(a => a.imageUrl),
    );
    if (mainCharsWithImages.length >= 3) {
      const deliverables = await this.deliverableRepo.find({ where: { projectId, type: 'height-chart' } });
      if (!deliverables.some(d => d.status === 'completed')) {
        issues.push({
          severity: 'info',
          category: 'proportion',
          message: `${mainCharsWithImages.length} 个主要角色已有形象但缺少身高比例参考图，可能导致分镜中比例不一致`,
          relatedAssets: mainCharsWithImages.map(c => c.id),
        });
      }
    }

    score = Math.max(0, Math.min(100, score));

    const summary = score >= 90
      ? '视觉资产准备充分，可以进入分镜阶段'
      : score >= 70
        ? '基本就绪，建议补充部分缺失素材后进入分镜'
        : score >= 50
          ? '多个关键素材缺失，建议先完善后再进入分镜'
          : '大量视觉资产缺失，请优先完成基础图像生成';

    return { issues, score, summary };
  }
}
