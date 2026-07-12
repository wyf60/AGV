import { Injectable, Logger } from '@nestjs/common';
import { FileService } from '../file/file.service';
import { SettingsService } from '../settings/settings.service';
import {
  ProviderProtocol,
  ProviderType,
} from '../../entities/model-provider.entity';

export interface ModelImageResult {
  imageUrl: string;
}

export interface ModelVideoSubmitResult {
  taskId: string;
  status: string;
}

export interface ModelVideoPollResult {
  status: 'processing' | 'succeeded' | 'failed';
  videoUrl?: string;
  progress?: number;
  error?: string;
}

interface ResolvedProvider {
  baseUrl: string;
  apiKey: string;
  modelId: string;
  headers?: Record<string, string>;
}

@Injectable()
export class ModelPlatformService {
  private readonly logger = new Logger(ModelPlatformService.name);

  constructor(
    private fileService: FileService,
    private settingsService: SettingsService,
  ) {}

  /**
   * Resolve model to provider config: first try DB, then fall back to .env.
   */
  private async resolveProvider(
    modelId: string,
    capability: ProviderType,
  ): Promise<ResolvedProvider> {
    const dbMatch = await this.settingsService.resolveProvider(
      modelId,
      capability,
      ProviderProtocol.OPENAI,
    );
    if (dbMatch) {
      return {
        baseUrl: dbMatch.provider.baseUrl,
        apiKey: dbMatch.provider.apiKey,
        modelId: dbMatch.resolvedModel,
        headers: dbMatch.provider.headers || undefined,
      };
    }

    throw new Error('未配置可用的模型接口。请前往设置页添加并启用模型提供商。');
  }

  private buildHeaders(provider: ResolvedProvider, contentType = 'application/json') {
    return {
      'Content-Type': contentType,
      Authorization: `Bearer ${provider.apiKey}`,
      ...provider.headers,
    };
  }

  private async saveBase64Image(b64: string, folder = 'canvas'): Promise<string> {
    const buffer = Buffer.from(b64, 'base64');
    const key = await this.fileService.upload(buffer, 'generated.png', folder);
    return this.fileService.getPublicUrl(key);
  }

  /**
   * Cloud video providers (e.g. Doubao Seedance) cannot download our localhost /
   * private-network URLs — they return "resource download failed". Inline such
   * images as a base64 data URI (Seedance accepts data URIs for image_url).
   * Public URLs are passed through unchanged.
   */
  private async toRemoteSafeImage(url: string): Promise<string> {
    if (!url || url.startsWith('data:')) return url;
    const isLocal =
      /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url) ||
      url.includes('/api/files/static/');
    if (!isLocal) return url;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`读取参考图失败: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const ext = (url.split('.').pop()?.split('?')[0] || 'png').toLowerCase();
    const mime =
      ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
        : ext === 'webp' ? 'image/webp'
          : ext === 'gif' ? 'image/gif'
            : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  }

  // ─── Image Generation ─────────────────────────────────────

  async generateImage(
    prompt: string,
    model: string,
    options: { size?: string; quality?: string; n?: number } = {},
  ): Promise<ModelImageResult[]> {
    const provider = await this.resolveProvider(model, ProviderType.IMAGE);
    const isGemini = provider.modelId.startsWith('gemini');
    const body: Record<string, any> = { model: provider.modelId, prompt };

    if (!isGemini) {
      body.size = options.size || '1024x1024';
      body.quality = options.quality || 'high';
      if (options.n && options.n > 1) body.n = options.n;
    }

    this.logger.log(`[generateImage] provider=${provider.baseUrl}, model=${provider.modelId}`);

    const res = await fetch(`${provider.baseUrl}/images/generations`, {
      method: 'POST',
      headers: this.buildHeaders(provider),
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      this.logger.error(`Image generation failed: ${res.status} ${errText}`);
      throw new Error(this.friendlyError('图片生成失败', res.status, errText));
    }

    const data = await res.json();
    if (data.data && Array.isArray(data.data)) {
      const results: ModelImageResult[] = [];
      for (const item of data.data) {
        if (item.b64_json) {
          const url = await this.saveBase64Image(item.b64_json);
          results.push({ imageUrl: url });
        } else if (item.url) {
          const localUrl = await this.fileService.downloadAndSave(item.url, 'canvas');
          results.push({ imageUrl: localUrl });
        }
      }
      if (results.length > 0) return results;
    }

    throw new Error('图片生成未返回有效数据');
  }

  async editImage(
    prompt: string,
    model: string,
    imageUrls: string[],
    options: { size?: string; quality?: string } = {},
  ): Promise<ModelImageResult[]> {
    const provider = await this.resolveProvider(model, ProviderType.IMAGE);
    const { size = '1024x1024' } = options;

    this.logger.log(`[editImage] provider=${provider.baseUrl}, model=${provider.modelId}, refs=${imageUrls.length}`);

    const formData = new FormData();
    formData.append('model', provider.modelId);
    formData.append('prompt', prompt);
    formData.append('size', size);
    formData.append('input_fidelity', 'high');

    for (const url of imageUrls) {
      const imgRes = await fetch(url);
      if (!imgRes.ok) continue;
      const imgBuf = await imgRes.arrayBuffer();
      const ext = url.split('.').pop()?.split('?')[0] || 'jpg';
      const blob = new Blob([imgBuf], { type: `image/${ext === 'jpg' ? 'jpeg' : ext}` });
      formData.append('image[]', blob, `ref.${ext}`);
    }

    const res = await fetch(`${provider.baseUrl}/images/edits`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${provider.apiKey}`, ...provider.headers },
      body: formData,
    });

    if (!res.ok) {
      const errText = await res.text();
      this.logger.error(`Image edit failed: ${res.status} ${errText}`);
      throw new Error(this.friendlyError('图生图失败', res.status, errText));
    }

    const data = await res.json();
    if (data.data && Array.isArray(data.data)) {
      const results: ModelImageResult[] = [];
      for (const item of data.data) {
        if (item.b64_json) {
          const url = await this.saveBase64Image(item.b64_json);
          results.push({ imageUrl: url });
        } else if (item.url) {
          const localUrl = await this.fileService.downloadAndSave(item.url, 'canvas');
          results.push({ imageUrl: localUrl });
        }
      }
      if (results.length > 0) return results;
    }

    throw new Error('图生图未返回有效数据');
  }

  // ─── Video Generation (async task) ─────────────────────────

  async submitVideoTask(
    prompt: string,
    model: string,
    options: {
      imageUrl?: string;
      duration?: number;
      aspectRatio?: string;
      resolution?: string;
      negativePrompt?: string;
    } = {},
  ): Promise<ModelVideoSubmitResult> {
    const provider = await this.resolveProvider(model, ProviderType.VIDEO);
    const { imageUrl, duration = 5, aspectRatio = '16:9', resolution = '720p', negativePrompt } = options;

    this.logger.log(`[submitVideo] provider=${provider.baseUrl}, model=${provider.modelId}, hasImage=${!!imageUrl}`);

    const payload: Record<string, any> = {
      model: provider.modelId,
      prompt,
      size: resolution,
      ratio: aspectRatio,
      duration,
    };

    if (imageUrl) payload.image_url = await this.toRemoteSafeImage(imageUrl);
    if (negativePrompt) payload.negative_prompt = negativePrompt;

    const requestBody = {
      model: provider.modelId,
      kind: 'video',
      size: resolution,
      duration_sec: duration,
      payload,
    };

    const res = await fetch(`${provider.baseUrl}/tasks/video`, {
      method: 'POST',
      headers: this.buildHeaders(provider),
      body: JSON.stringify(requestBody),
    });

    if (!res.ok) {
      const errText = await res.text();
      this.logger.error(`Video submit failed: ${res.status} ${errText}`);
      throw new Error(this.friendlyError('视频生成提交失败', res.status, errText));
    }

    const data = await res.json();
    if (!data.success) {
      throw new Error(`视频生成被拒绝: ${data.message || data.error || '未知错误'}`);
    }

    const taskId = data.data?.id;
    if (!taskId) throw new Error('视频生成未返回任务ID');

    this.logger.log(`[submitVideo] Task submitted: id=${taskId}`);
    return { taskId: String(taskId), status: 'processing' };
  }

  /**
   * Poll a video task through the same centrally managed provider.
   */
  async pollVideoTask(taskId: string, providerBaseUrl?: string): Promise<ModelVideoPollResult> {
    const provider = providerBaseUrl
      ? this.settingsService.getCachedProviderByBaseUrl(providerBaseUrl)
      : this.settingsService.getCachedProvider(
          ProviderProtocol.OPENAI,
          ProviderType.VIDEO,
        );
    if (!provider) {
      return { status: 'failed', error: '未找到该视频任务对应的模型提供商配置' };
    }

    const res = await fetch(`${provider.baseUrl}/tasks/${taskId}`, {
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        ...(provider.headers || {}),
      },
    });

    if (!res.ok) {
      const errText = await res.text();
      this.logger.error(`Video poll failed: ${res.status} ${errText}`);
      return { status: 'failed', error: this.friendlyError('视频任务轮询失败', res.status, errText) };
    }

    const data = await res.json();
    if (!data.success) {
      return { status: 'failed', error: data.message || data.error || '轮询返回失败' };
    }

    const task = data.data;
    const status = task?.status;

    if (status === 'succeeded') {
      // Gateway returns the video under `output_payload.data[].url`; keep older
      // `output.*` shapes as fallbacks for safety.
      const out = task.output_payload || task.output || {};
      const rawUrl =
        out.data?.[0]?.url ||
        out.video_url ||
        out.url ||
        task.video_url ||
        '';
      if (!rawUrl) {
        return { status: 'failed', error: '视频生成成功但未返回下载链接' };
      }
      const videoUrl = await this.fileService.downloadAndSave(rawUrl, 'canvas');
      this.logger.log(`[pollVideo] Task ${taskId} succeeded, saved to ${videoUrl}`);
      return { status: 'succeeded', videoUrl, progress: 100 };
    }

    if (status === 'failed') {
      const errMsg = task.error_message || task.error || '视频生成失败';
      this.logger.error(`[pollVideo] Task ${taskId} failed: ${errMsg}`);
      return { status: 'failed', error: errMsg };
    }

    return { status: 'processing', progress: status === 'running' ? 50 : 10 };
  }

  private parseErrorMessage(text: string): string {
    try {
      const parsed = JSON.parse(text);
      return parsed.message || parsed.error?.message || parsed.error || text.slice(0, 100);
    } catch {
      return text.slice(0, 100);
    }
  }

  /**
   * Build a human-friendly Chinese error message from an HTTP status + body.
   * Maps common status codes so the UI shows actionable reasons instead of
   * raw provider JSON.
   */
  private friendlyError(action: string, status: number, body: string): string {
    const detail = this.parseErrorMessage(body);
    const byStatus: Record<number, string> = {
      400: '请求参数有误（可能是提示词或图片不符合要求）',
      401: '模型鉴权失败：API Key 未配置或无效',
      402: '账户额度不足或欠费',
      403: '无权限调用该模型（请检查 Key 或模型开通情况）',
      404: '模型或接口不存在（请检查模型配置）',
      408: '模型响应超时，请稍后重试',
      413: '上传内容过大（图片或提示词超限）',
      415: '不支持的文件格式',
      422: '内容未通过审核或参数不被支持',
      429: '调用过于频繁或达到限流，请稍后重试',
      500: '模型服务内部错误，请稍后重试',
      502: '模型网关错误（502），请稍后重试',
      503: '模型服务暂不可用（503），请稍后重试',
      504: '模型网关超时（504），请稍后重试',
    };
    const hint = byStatus[status] || `调用失败 (${status})`;
    return `${action}：${hint}${detail ? ` — ${detail}` : ''}`;
  }
}
