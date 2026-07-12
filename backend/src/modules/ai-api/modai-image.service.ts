import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { FileService } from '../file/file.service';
import { SettingsService } from '../settings/settings.service';
import {
  ProviderProtocol,
  ProviderType,
} from '../../entities/model-provider.entity';

export interface ModaiImageResult {
  /** Localized (re-hosted) result image URLs. */
  images: string[];
  taskId?: string;
  metadata?: Record<string, any>;
}

interface ImageParams {
  aspectRatio?: string;
  imageSize?: string; // Gemini: 1K/2K/4K
  size?: string; // GPT: WxH or auto
  quality?: string; // GPT: low/medium/high
  sampleCount?: number; // Gemini
  numImages?: number; // GPT
  negativePrompt?: string; // Gemini T2I
}

/**
 * Adapter for an explicitly configured ModAI-compatible image platform.
 *
 * Verified behavior (2026-06-18): all image endpoints respond synchronously —
 * the platform absorbs upstream async work and returns the finished result in
 * one call. We therefore do NOT poll for images. Envelope is
 *   { success, data: { resultFiles[], metadata, taskId } }
 * with a few endpoints exposing fields at the top level.
 */
@Injectable()
export class ModaiImageService {
  private readonly logger = new Logger(ModaiImageService.name);
  /** Generous timeout — MJ jobs can take up to ~2 minutes. */
  private readonly timeoutMs = 180_000;

  constructor(
    private readonly fileService: FileService,
    private readonly settingsService: SettingsService,
  ) {}

  isConfigured(): boolean {
    return !!this.getProvider();
  }

  // ─── Low-level POST with unified envelope handling ─────────

  private async post(path: string, body: Record<string, any>): Promise<any> {
    const provider = this.getProvider();
    if (!provider) {
      throw new HttpException('ModAI 服务未配置（需同时设置地址和密钥）', HttpStatus.BAD_REQUEST);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let res: Response;
    try {
      res = await fetch(`${provider.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
          ...(provider.headers || {}),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new HttpException('生成超时，请稍后重试', HttpStatus.GATEWAY_TIMEOUT);
      }
      throw new HttpException('无法连接模型平台', HttpStatus.BAD_GATEWAY);
    }
    clearTimeout(timer);

    const text = await res.text();
    let json: any = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      /* non-JSON */
    }

    if (!res.ok || json?.success === false) {
      const detail = json?.error || json?.message || text?.slice(0, 160) || '未知错误';
      this.logger.error(`ModAI ${path} failed: ${res.status} ${detail}`);
      throw new HttpException(
        this.friendlyError(res.status, detail),
        res.status >= 400 && res.status < 600 ? res.status : HttpStatus.BAD_GATEWAY,
      );
    }

    return json;
  }

  private getProvider() {
    return this.settingsService.getCachedProvider(
      ProviderProtocol.MODAI,
      ProviderType.IMAGE,
    );
  }

  /** Pull resultFiles from either data.resultFiles or top-level resultFiles. */
  private extractResultFiles(json: any): string[] {
    const files = json?.data?.resultFiles || json?.resultFiles || [];
    return Array.isArray(files) ? files.filter(Boolean) : [];
  }

  private extractMeta(json: any): Record<string, any> | undefined {
    return json?.data?.metadata || json?.metadata || undefined;
  }

  private extractTaskId(json: any): string | undefined {
    const id = json?.data?.taskId || json?.taskId;
    return id != null ? String(id) : undefined;
  }

  /** Re-host result images on our own storage so they survive upstream expiry. */
  private async localize(files: string[]): Promise<string[]> {
    const out: string[] = [];
    for (const f of files) {
      try {
        out.push(await this.fileService.downloadAndSave(f, 'canvas'));
      } catch {
        out.push(f); // fall back to the original URL
      }
    }
    return out;
  }

  private async toImageResult(json: any): Promise<ModaiImageResult> {
    const files = this.extractResultFiles(json);
    if (files.length === 0) {
      throw new HttpException('生成成功但未返回结果图', HttpStatus.BAD_GATEWAY);
    }
    return {
      images: await this.localize(files),
      taskId: this.extractTaskId(json),
      metadata: this.extractMeta(json),
    };
  }

  // ─── Gemini ────────────────────────────────────────────────

  async geminiTextToImage(prompt: string, params: ImageParams = {}, model?: string): Promise<ModaiImageResult> {
    const json = await this.post('/gemini/text-to-image', {
      prompt,
      ...(model ? { model } : {}),
      parameters: this.cleanParams({
        aspectRatio: params.aspectRatio,
        imageSize: params.imageSize,
        sampleCount: params.sampleCount,
        negativePrompt: params.negativePrompt,
      }),
    });
    return this.toImageResult(json);
  }

  async geminiImageToImage(
    prompt: string,
    inputFileUrls: string[],
    params: ImageParams = {},
    model?: string,
  ): Promise<ModaiImageResult> {
    const json = await this.post('/gemini/image-to-image', {
      prompt,
      inputFileUrls: await this.toRemoteSafeAll(inputFileUrls),
      ...(model ? { model } : {}),
      parameters: this.cleanParams({
        aspectRatio: params.aspectRatio,
        imageSize: params.imageSize,
        sampleCount: params.sampleCount,
      }),
    });
    return this.toImageResult(json);
  }

  async geminiReversePrompt(imageUrl: string): Promise<string> {
    const json = await this.post('/gemini/reverse-prompt', { imageUrl: await this.toRemoteSafe(imageUrl) });
    const prompt = json?.prompt || json?.data?.prompt;
    if (!prompt) throw new HttpException('反推未返回提示词', HttpStatus.BAD_GATEWAY);
    return String(prompt);
  }

  // ─── GPT Image (Azure OpenAI) ──────────────────────────────

  async gptTextToImage(prompt: string, params: ImageParams = {}, model = 'gpt-image-2'): Promise<ModaiImageResult> {
    const json = await this.post('/azure-openai/text-to-image', {
      prompt,
      model,
      parameters: this.cleanParams({
        size: params.size,
        aspectRatio: params.size ? undefined : params.aspectRatio,
        quality: params.quality,
        numImages: params.numImages,
      }),
    });
    return this.toImageResult(json);
  }

  async gptImageToImage(
    prompt: string,
    inputFileUrls: string[],
    params: ImageParams = {},
    model = 'gpt-image-2',
  ): Promise<ModaiImageResult> {
    const json = await this.post('/azure-openai/image-to-image', {
      prompt,
      inputFileUrls: await this.toRemoteSafeAll(inputFileUrls),
      model,
      parameters: this.cleanParams({
        size: params.size,
        aspectRatio: params.size ? undefined : params.aspectRatio,
        quality: params.quality,
        numImages: params.numImages,
      }),
    });
    return this.toImageResult(json);
  }

  // ─── Midjourney ────────────────────────────────────────────

  async mjImagine(prompt: string, model?: string): Promise<ModaiImageResult> {
    const json = await this.post('/midjourney/imagine', { prompt, ...(model ? { model } : {}) });
    return this.toImageResult(json);
  }

  /** Blend reuses imagine: join 2–5 image URLs with spaces (+ optional --ar). */
  async mjBlend(imageUrls: string[], aspectRatio?: string, model?: string): Promise<ModaiImageResult> {
    if (imageUrls.length < 2 || imageUrls.length > 5) {
      throw new HttpException('Blend 需要 2–5 张图片', HttpStatus.BAD_REQUEST);
    }
    const prompt = imageUrls.join(' ') + (aspectRatio ? ` --ar ${aspectRatio}` : '');
    const json = await this.post('/midjourney/imagine', { prompt, ...(model ? { model } : {}) });
    return this.toImageResult(json);
  }

  async mjUpscale(parentTaskId: string, gridIndex: number, model?: string): Promise<ModaiImageResult> {
    if (!parentTaskId || gridIndex < 1 || gridIndex > 4) {
      throw new HttpException('upscale 需要 parentTaskId 和 1–4 的 gridIndex', HttpStatus.BAD_REQUEST);
    }
    const json = await this.post('/midjourney/upscale', {
      parentTaskId,
      gridIndex,
      ...(model ? { model } : {}),
    });
    return this.toImageResult(json);
  }

  async mjDescribe(imageUrl: string, model?: string): Promise<string[]> {
    const json = await this.post('/midjourney/describe', { imageUrl: await this.toRemoteSafe(imageUrl), ...(model ? { model } : {}) });
    const desc = json?.data?.metadata?.descriptions || json?.metadata?.descriptions || [];
    if (!Array.isArray(desc) || desc.length === 0) {
      throw new HttpException('反推未返回候选提示词', HttpStatus.BAD_GATEWAY);
    }
    return desc.map((d: any) => String(d));
  }

  // ─── Background removal ────────────────────────────────────

  async removeBackground(
    imageUrl: string,
    provider: 'conan' | 'volcengine' = 'conan',
    scene?: 'general' | 'human' | 'product',
  ): Promise<string> {
    const json = await this.post('/image/remove-background', {
      image_url: await this.toRemoteSafe(imageUrl),
      provider,
      ...(provider === 'volcengine' && scene ? { scene } : {}),
    });
    const files = this.extractResultFiles(json);
    if (files.length === 0) throw new HttpException('抠图未返回结果', HttpStatus.BAD_GATEWAY);
    const [localized] = await this.localize([files[0]]);
    return localized;
  }

  // ─── Helpers ───────────────────────────────────────────────

  /**
   * The conan platform downloads image inputs by URL, so it cannot reach our
   * localhost / private-network URLs ("fetch failed"). Inline those as base64
   * data URIs (verified accepted by the platform); public URLs pass through.
   */
  private async toRemoteSafe(url: string): Promise<string> {
    if (!url || url.startsWith('data:')) return url;
    const isLocal =
      /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url) ||
      url.includes('/api/files/static/');
    if (!isLocal) return url;
    try {
      const res = await fetch(url);
      if (!res.ok) return url;
      const buf = Buffer.from(await res.arrayBuffer());
      const ext = (url.split('.').pop()?.split('?')[0] || 'png').toLowerCase();
      const mime =
        ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
          : ext === 'webp' ? 'image/webp'
            : ext === 'gif' ? 'image/gif'
              : 'image/png';
      return `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      return url;
    }
  }

  private toRemoteSafeAll(urls: string[]): Promise<string[]> {
    return Promise.all(urls.map((u) => this.toRemoteSafe(u)));
  }

  private cleanParams(p: Record<string, any>): Record<string, any> {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(p)) {
      if (v !== undefined && v !== null && v !== '') out[k] = v;
    }
    return out;
  }

  private friendlyError(status: number, detail: string): string {
    const byStatus: Record<number, string> = {
      400: '请求参数有误',
      401: '模型鉴权失败：API Key 无效或未配置',
      403: '无权限调用该模型或图片 URL 被拒绝',
      404: '接口或模型不存在',
      429: '调用过于频繁，请稍后重试',
      500: '模型服务内部错误，请稍后重试',
      502: '模型网关错误，请稍后重试',
      504: '模型处理超时，请稍后重试',
    };
    const hint = byStatus[status] || `调用失败 (${status})`;
    return detail && detail !== hint ? `${hint} — ${detail}` : hint;
  }
}
