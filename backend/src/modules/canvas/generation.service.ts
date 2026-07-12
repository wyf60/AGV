import {
  Injectable,
  Logger,
  BadRequestException,
  HttpException,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  GenerationHistory,
  GenerationMode,
  GenerationStatus,
} from '../../entities/generation-history.entity';
import {
  ModelPlatformService,
  type ModelVideoPollResult,
} from '../ai-api/model-platform.service';
import { LlmService } from '../ai-api/llm.service';
import { ModaiImageService } from '../ai-api/modai-image.service';
import { IopaintService } from '../ai-api/iopaint.service';
import { resolveModaiModel, type ModaiModelDef } from '../ai-api/modai-models';
import {
  ModaiVideoEditService,
  type VolcSubmitResult,
  type VolcPollResult,
} from '../ai-api/modai-video-edit.service';

export interface GenerateRequest {
  mode: string;
  model: string;
  prompt: string;
  referenceImages?: string[];
  batchCount?: number;
  nodeId: string;
  canvasProjectId: string;
  /** Optional video parameters (fall back to sensible defaults). */
  aspectRatio?: string;
  duration?: number;
  resolution?: string;
  /** Optional image parameters (conan ModAI models). */
  params?: {
    aspectRatio?: string;
    imageSize?: string; // Gemini 1K/2K/4K
    size?: string; // GPT WxH/auto
    quality?: string; // GPT low/medium/high
    count?: number; // images to generate
    negativePrompt?: string; // Gemini
  };
}

export interface ImageGenResult {
  imageUrl: string;
  imageUrls?: string[];
  mjTaskId?: string;
  metadata?: Record<string, any>;
}

/**
 * Legacy model ID aliases for backward compatibility.
 * New models should be configured in the database via /api/settings/model-providers.
 */
const MODEL_ALIASES: Record<string, string> = {
  'gpt-image': 'gpt-image-2',
  'gpt-image-3': 'gpt-image-2',
  'gemini-3-pro': 'gemini-3-pro-image',
  'gemini-pro': 'gemini-3-pro-image',
  'gemini-flash': 'gemini-3.1-flash-image',
  'seedance-2.0': 'doubao-seedance-2-0-260128',
  'seedance-2.0-fast': 'doubao-seedance-2-0-fast-260128',
};

@Injectable()
export class GenerationService {
  private readonly logger = new Logger(GenerationService.name);

  constructor(
    @InjectRepository(GenerationHistory)
    private readonly historyRepo: Repository<GenerationHistory>,
    private readonly modelPlatform: ModelPlatformService,
    private readonly llmService: LlmService,
    private readonly modaiImage: ModaiImageService,
    private readonly modaiVideoEdit: ModaiVideoEditService,
    private readonly iopaint: IopaintService,
  ) {}

  /** LaMa object erase via the local IOPaint sidecar. */
  async eraseObject(imageUrl: string, mask: string): Promise<{ imageUrl: string }> {
    if (!imageUrl) throw new BadRequestException('缺少图片地址');
    if (!mask) throw new BadRequestException('缺少擦除蒙版');
    return { imageUrl: await this.iopaint.inpaint(imageUrl, mask) };
  }

  /** RealESRGAN super-resolution via the local IOPaint sidecar. */
  async superResolve(imageUrl: string, scale = 2): Promise<{ imageUrl: string }> {
    if (!imageUrl) throw new BadRequestException('缺少图片地址');
    return { imageUrl: await this.iopaint.superResolve(imageUrl, scale) };
  }

  async generate(req: GenerateRequest): Promise<any> {
    const mode = req.mode as GenerationMode;
    const batchCount = Math.min(req.batchCount || 1, 4);

    this.logger.log(
      `Canvas generate: mode=${mode} model=${req.model} batch=${batchCount} node=${req.nodeId}`,
    );

    if (batchCount > 1) {
      const results: any[] = [];
      for (let i = 0; i < batchCount; i++) {
        const result = await this.generateSingle(mode, req);
        results.push(result);
      }
      return { results };
    }

    return this.generateSingle(mode, req);
  }

  async pollTask(taskId: string): Promise<ModelVideoPollResult> {
    try {
      return await this.modelPlatform.pollVideoTask(taskId);
    } catch (err: any) {
      const message = err?.message || '视频任务轮询失败';
      this.logger.error(`Poll task ${taskId} failed: ${message}`);
      return { status: 'failed', error: message };
    }
  }

  // ─── conan ModAI image tools (synchronous) ────────────────

  async reversePrompt(imageUrl: string, method: 'gemini' | 'mj' = 'gemini'): Promise<{ prompts: string[] }> {
    if (!imageUrl) throw new BadRequestException('缺少图片地址');
    if (method === 'mj') {
      return { prompts: await this.modaiImage.mjDescribe(imageUrl) };
    }
    return { prompts: [await this.modaiImage.geminiReversePrompt(imageUrl)] };
  }

  async upscaleImage(parentTaskId: string, gridIndex: number): Promise<{ imageUrl: string }> {
    if (!parentTaskId) throw new BadRequestException('缺少 parentTaskId');
    const r = await this.modaiImage.mjUpscale(parentTaskId, gridIndex);
    return { imageUrl: r.images[0] };
  }

  async blendImages(
    imageUrls: string[],
    aspectRatio?: string,
  ): Promise<ImageGenResult> {
    if (!Array.isArray(imageUrls) || imageUrls.length < 2) {
      throw new BadRequestException('Blend 需要至少 2 张图片');
    }
    const r = await this.modaiImage.mjBlend(imageUrls, aspectRatio);
    return { imageUrl: r.images[0], imageUrls: r.images, mjTaskId: r.taskId, metadata: r.metadata };
  }

  async removeBackground(
    imageUrl: string,
    provider: 'conan' | 'volcengine' = 'conan',
    scene?: 'general' | 'human' | 'product',
  ): Promise<{ imageUrl: string }> {
    if (!imageUrl) throw new BadRequestException('缺少图片地址');
    // Prefer the local IOPaint rembg plugin: it runs locally, so it handles
    // localhost / data: images. The conan platform needs a *public* URL and
    // rejects the data: URI we fall back to for local files, so it only works
    // for already-public images in production.
    if (this.iopaint.isConfigured()) {
      return { imageUrl: await this.iopaint.removeBackground(imageUrl) };
    }
    return { imageUrl: await this.modaiImage.removeBackground(imageUrl, provider, scene) };
  }

  /** Interactive (click-to-segment) cutout via the local IOPaint SAM plugin. */
  async cutoutByClicks(
    imageUrl: string,
    clicks: [number, number, number][],
  ): Promise<{ imageUrl: string }> {
    if (!imageUrl) throw new BadRequestException('缺少图片地址');
    return { imageUrl: await this.iopaint.interactiveCutout(imageUrl, clicks) };
  }

  /** Live preview overlay (translucent fill + edge) for the click-to-cutout UI. */
  async cutoutPreview(
    imageUrl: string,
    clicks: [number, number, number][],
  ): Promise<{ maskUrl: string }> {
    if (!imageUrl) throw new BadRequestException('缺少图片地址');
    return { maskUrl: await this.iopaint.segmentPreview(imageUrl, clicks) };
  }

  // ─── Volcengine media editing (async submit + poll) ───────

  /** Submit a media-edit task; returns the local taskId to poll. */
  async submitVideoEdit(operation: string, params: Record<string, any>): Promise<VolcSubmitResult> {
    if (!operation) throw new BadRequestException('缺少 operation');
    return this.modaiVideoEdit.submit(operation, params || {});
  }

  /** Poll a media-edit task. */
  async pollVideoEdit(taskId: string): Promise<VolcPollResult> {
    return this.modaiVideoEdit.poll(taskId);
  }

  async getHistory(canvasProjectId: string): Promise<GenerationHistory[]> {
    return this.historyRepo.find({
      where: { canvasProjectId },
      order: { createdAt: 'DESC' },
      take: 100,
    });
  }

  private resolveModel(frontendId: string): string {
    return MODEL_ALIASES[frontendId] || frontendId;
  }

  private async generateSingle(mode: GenerationMode, req: GenerateRequest): Promise<any> {
    const startTime = Date.now();

    const history = this.historyRepo.create({
      canvasProjectId: req.canvasProjectId,
      nodeId: req.nodeId,
      mode,
      model: req.model,
      prompt: req.prompt,
      params: { referenceImages: req.referenceImages },
      status: GenerationStatus.RUNNING,
    });
    const saved = await this.historyRepo.save(history);

    try {
      let result: any;

      switch (mode) {
        case GenerationMode.TEXT2IMG:
          result = await this.handleText2Img(req);
          break;
        case GenerationMode.IMG2IMG:
          result = await this.handleImg2Img(req);
          break;
        case GenerationMode.TEXT2VIDEO:
          result = await this.handleText2Video(req);
          break;
        case GenerationMode.IMG2VIDEO:
          result = await this.handleImg2Video(req);
          break;
        case GenerationMode.TEXT2TEXT:
        case GenerationMode.IMG2TEXT:
          result = await this.handleTextGeneration(mode, req);
          break;
        default:
          throw new BadRequestException(`Unsupported mode: ${mode}`);
      }

      const duration = Date.now() - startTime;
      await this.historyRepo.update(saved.id, {
        status: result.taskId ? GenerationStatus.RUNNING : GenerationStatus.COMPLETED,
        resultUrl: result.imageUrl || result.videoUrl || null,
        resultText: result.text || null,
        durationMs: duration,
      });

      return result;
    } catch (err: any) {
      const duration = Date.now() - startTime;
      const message = err?.message || '生成失败';
      await this.historyRepo.update(saved.id, {
        status: GenerationStatus.FAILED,
        errorMessage: message,
        durationMs: duration,
      });
      this.logger.error(`Canvas generate failed: mode=${mode} model=${req.model} - ${message}`);
      // Preserve known HTTP errors (e.g. BadRequest) but make sure the real
      // failure reason is surfaced to the client instead of a generic 500.
      if (err instanceof HttpException) throw err;
      throw new InternalServerErrorException(message);
    }
  }

  // ─── Image Generation via Model Platform ──────────────────

  private async handleText2Img(req: GenerateRequest): Promise<ImageGenResult> {
    // Prefer the conan ModAI platform when the model is registered there.
    const modai = resolveModaiModel(req.model);
    if (modai) {
      return this.runModaiImage(modai, req, []);
    }

    const model = this.resolveModel(req.model);
    const sizeMap: Record<string, string> = {
      'gpt-image-2': '1024x1024',
    };

    const results = await this.modelPlatform.generateImage(req.prompt, model, {
      size: sizeMap[model] || '1024x1024',
      quality: 'high',
    });

    if (!results || results.length === 0) {
      throw new Error('图片生成未返回结果');
    }

    return { imageUrl: results[0].imageUrl };
  }

  private async handleImg2Img(req: GenerateRequest): Promise<ImageGenResult> {
    const refImages = req.referenceImages || [];
    if (refImages.length === 0) {
      throw new BadRequestException('图生图需要至少一张参考图');
    }

    const modai = resolveModaiModel(req.model);
    if (modai) {
      return this.runModaiImage(modai, req, refImages);
    }

    const model = this.resolveModel(req.model);
    const results = await this.modelPlatform.editImage(
      req.prompt,
      model,
      refImages,
      { size: '1024x1024', quality: 'high' },
    );

    if (!results || results.length === 0) {
      throw new Error('图生图未返回结果');
    }
    return { imageUrl: results[0].imageUrl };
  }

  /** Route a request to the conan ModAI image platform by model family. */
  private async runModaiImage(
    def: ModaiModelDef,
    req: GenerateRequest,
    refImages: string[],
  ): Promise<ImageGenResult> {
    const p = req.params || {};
    const isI2I = refImages.length > 0;
    let result: { images: string[]; taskId?: string; metadata?: Record<string, any> };

    if (def.family === 'gemini') {
      const params = {
        aspectRatio: p.aspectRatio,
        imageSize: p.imageSize,
        sampleCount: p.count,
        negativePrompt: p.negativePrompt,
      };
      result = isI2I
        ? await this.modaiImage.geminiImageToImage(req.prompt, refImages, params, def.id)
        : await this.modaiImage.geminiTextToImage(req.prompt, params, def.id);
    } else if (def.family === 'gpt') {
      const params = { size: p.size, aspectRatio: p.aspectRatio, quality: p.quality, numImages: p.count };
      result = isI2I
        ? await this.modaiImage.gptImageToImage(req.prompt, refImages, params, def.id)
        : await this.modaiImage.gptTextToImage(req.prompt, params, def.id);
    } else {
      // Midjourney. I2I = image prompt (URL prepended to the prompt).
      const ar = p.aspectRatio ? ` --ar ${p.aspectRatio}` : '';
      const prompt = isI2I ? `${refImages[0]} ${req.prompt}${ar}` : `${req.prompt}${ar}`;
      result = await this.modaiImage.mjImagine(prompt, def.id);
    }

    if (!result.images || result.images.length === 0) {
      throw new Error('图片生成未返回结果');
    }
    // Note: do NOT surface taskId as `taskId` (that flags video polling). Images
    // are synchronous; expose the MJ task id separately for later upscale.
    return {
      imageUrl: result.images[0],
      imageUrls: result.images,
      mjTaskId: result.taskId,
      metadata: result.metadata,
    };
  }

  // ─── Video Generation via Model Platform (Seedance 2.0) ───

  private async handleText2Video(
    req: GenerateRequest,
  ): Promise<{ videoUrl: string; taskId: string }> {
    const model = this.resolveModel(req.model);
    const isFast = model.includes('fast');

    this.logger.log(`[Text2Video] Using model platform: model=${model}`);

    const submitResult = await this.modelPlatform.submitVideoTask(req.prompt, model, {
      resolution: req.resolution || (isFast ? '720p' : '1080p'),
      aspectRatio: req.aspectRatio || '16:9',
      duration: req.duration || 5,
    });

    return { videoUrl: '', taskId: submitResult.taskId };
  }

  private async handleImg2Video(
    req: GenerateRequest,
  ): Promise<{ videoUrl: string; taskId: string }> {
    const refImages = req.referenceImages || [];
    if (refImages.length === 0) {
      throw new BadRequestException('图生视频需要至少一张参考图');
    }

    const model = this.resolveModel(req.model);
    const isFast = model.includes('fast');

    this.logger.log(`[Img2Video] Using model platform: model=${model}, ref=${refImages[0]}`);

    const submitResult = await this.modelPlatform.submitVideoTask(req.prompt, model, {
      imageUrl: refImages[0],
      resolution: req.resolution || (isFast ? '720p' : '1080p'),
      aspectRatio: req.aspectRatio || '16:9',
      duration: req.duration || 5,
    });

    return { videoUrl: '', taskId: submitResult.taskId };
  }

  // ─── Text Generation via LLM Service ──────────────────────

  private async handleTextGeneration(
    mode: GenerationMode,
    req: GenerateRequest,
  ): Promise<{ text: string }> {
    const systemHint =
      mode === GenerationMode.IMG2TEXT
        ? '你是一个专业的视觉描述助手。根据用户提供的图片相关信息，生成详细的文本描述。'
        : '你是一个专业的创意写作助手。根据用户的提示生成高质量的文本内容。';

    const text = await this.llmService.chat('screenwriter', [
      { role: 'user', content: `${systemHint}\n\n${req.prompt}` },
    ], {
      model: req.model || 'deepseek-v4-flash',
      maxTokens: 2000,
      temperature: 0.8,
    });

    return { text };
  }
}
