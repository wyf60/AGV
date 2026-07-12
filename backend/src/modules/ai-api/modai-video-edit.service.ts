import { Injectable, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { SettingsService } from '../settings/settings.service';
import {
  ProviderProtocol,
  ProviderType,
} from '../../entities/model-provider.entity';

/** All supported Volcengine AI MediaKit operations → relative endpoint path. */
export const VOLC_OPERATIONS: Record<string, string> = {
  'video.concat': '/volcengine/video/concat',
  'video.trim': '/volcengine/video/trim',
  'video.speed': '/volcengine/video/speed',
  'video.flip': '/volcengine/video/flip',
  'video.add-subtitle': '/volcengine/video/add-subtitle',
  'video.add-image': '/volcengine/video/add-image',
  'video.enhance': '/volcengine/video/enhance',
  'video.enhance-generative': '/volcengine/video/enhance-generative',
  'video.erase-subtitle': '/volcengine/video/erase-subtitle',
  'video.erase-subtitle-pro': '/volcengine/video/erase-subtitle-pro',
  'video.segment-scenes': '/volcengine/video/segment-scenes',
  'audio.concat': '/volcengine/audio/concat',
  'audio.trim': '/volcengine/audio/trim',
  'audio.extract': '/volcengine/audio/extract',
  'audio.mix': '/volcengine/audio/mix',
  'audio.speed': '/volcengine/audio/speed',
  'media.mux-audio-video': '/volcengine/media/mux-audio-video',
  'media.asr-subtitles': '/volcengine/media/asr-subtitles',
};

export interface VolcSubmitResult {
  taskId: string;
  providerTaskId?: string;
  operation: string;
  status: string; // PENDING / PROCESSING / COMPLETED / FAILED / CANCELLED
  pollUrl?: string;
}

export interface VolcPollResult {
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';
  resultFiles: string[];
  metadata?: Record<string, any>;
  error?: string;
}

/**
 * Adapter for a configured AI MediaKit-compatible service. Unlike the image
 * endpoints, these are genuinely asynchronous: submit returns a taskId, then the
 * client polls GET /volcengine/tasks?taskId=… until COMPLETED.
 *
 * NOTE: input media URLs MUST be publicly reachable by the platform. Locally
 * served files (localhost) will be rejected — configure FILE_BASE_URL / a real
 * OSS for uploaded assets before using these tools on them.
 */
@Injectable()
export class ModaiVideoEditService {
  private readonly logger = new Logger(ModaiVideoEditService.name);
  private readonly timeoutMs = 60_000;

  constructor(private readonly settingsService: SettingsService) {}

  isConfigured(): boolean {
    return !!this.getProvider();
  }

  /** Submit an async media-edit task. Returns the local taskId for polling. */
  async submit(operation: string, params: Record<string, any>): Promise<VolcSubmitResult> {
    const path = VOLC_OPERATIONS[operation];
    if (!path) {
      throw new HttpException(`不支持的操作：${operation}`, HttpStatus.BAD_REQUEST);
    }
    const json = await this.request('POST', path, params);
    const data = json?.data || {};
    if (!data.taskId) {
      throw new HttpException('提交成功但未返回 taskId', HttpStatus.BAD_GATEWAY);
    }
    return {
      taskId: String(data.taskId),
      providerTaskId: data.providerTaskId ? String(data.providerTaskId) : undefined,
      operation: data.operation || operation,
      status: data.status || 'PROCESSING',
      pollUrl: data.pollUrl,
    };
  }

  /** Poll a previously submitted task. */
  async poll(taskId: string): Promise<VolcPollResult> {
    if (!taskId) throw new HttpException('缺少 taskId', HttpStatus.BAD_REQUEST);
    const json = await this.request('GET', `/volcengine/tasks?taskId=${encodeURIComponent(taskId)}`);
    const data = json?.data || {};
    const rawStatus = String(data.status || 'PROCESSING').toUpperCase();
    const status = this.normalizeStatus(rawStatus);
    return {
      status,
      resultFiles: Array.isArray(data.resultFiles) ? data.resultFiles.filter(Boolean) : [],
      metadata: data.metadata,
      error: status === 'failed' ? data.error || json?.error || '处理失败' : undefined,
    };
  }

  private normalizeStatus(s: string): VolcPollResult['status'] {
    switch (s) {
      case 'COMPLETED':
        return 'completed';
      case 'FAILED':
        return 'failed';
      case 'CANCELLED':
        return 'cancelled';
      case 'PENDING':
        return 'pending';
      default:
        return 'processing';
    }
  }

  // ─── Low-level request ─────────────────────────────────────

  private async request(method: 'GET' | 'POST', path: string, body?: Record<string, any>): Promise<any> {
    const provider = this.getProvider();
    if (!provider) {
      throw new HttpException('聚合媒体接口未配置，请前往设置页添加提供商', HttpStatus.BAD_REQUEST);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let res: Response;
    try {
      res = await fetch(`${provider.baseUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${provider.apiKey}`,
          ...(provider.headers || {}),
        },
        ...(method === 'POST' ? { body: JSON.stringify(body || {}) } : {}),
        signal: controller.signal,
      });
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        throw new HttpException('请求超时，请稍后重试', HttpStatus.GATEWAY_TIMEOUT);
      }
      throw new HttpException('无法连接媒体处理平台', HttpStatus.BAD_GATEWAY);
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
      this.logger.error(`Volc ${method} ${path} failed: ${res.status} ${detail}`);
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
      ProviderType.VIDEO,
    );
  }

  private friendlyError(status: number, detail: string): string {
    const byStatus: Record<number, string> = {
      400: '请求参数有误（检查媒体 URL 是否公网可访问、时间范围等）',
      401: '媒体平台鉴权失败：API Key 无效或未配置',
      403: '无权限访问该任务或媒体 URL 被拒绝',
      404: '任务不存在',
      429: '调用过于频繁或并发超限，请稍后重试',
      500: '媒体平台内部错误，请稍后重试',
      501: '该媒体能力尚未接入',
    };
    const hint = byStatus[status] || `调用失败 (${status})`;
    return detail && detail !== hint ? `${hint} — ${detail}` : hint;
  }
}
