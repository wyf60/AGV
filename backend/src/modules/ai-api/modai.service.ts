import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { SettingsService } from '../settings/settings.service';
import { ProviderProtocol } from '../../entities/model-provider.entity';

export interface ModaiImageResult {
  imageUrl: string;
  taskId: string;
}

export interface ModaiVideoSubmitResult {
  taskId: string;
  operationName?: string;
  status: string;
}

export interface ModaiPollResult {
  status: 'PROCESSING' | 'COMPLETED' | 'FAILED';
  resultFiles?: string[];
  progress?: number;
  error?: string;
}

export interface ModaiTtsResult {
  taskId: string;
  resultFiles: string[];
}

export interface ModaiMusicSubmitResult {
  taskId: string;
  status: string;
}

export interface ModaiSoundEffectResult {
  taskId: string;
  resultFiles: string[];
}

export interface ModaiVoice {
  id: string;
  name?: string;
  label?: string;
  gender: string;
  genderLabel?: string;
  language?: string;
  category?: string;
}

@Injectable()
export class ModaiService {
  private readonly logger = new Logger(ModaiService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly settingsService: SettingsService,
  ) {}

  private get providerConfig() {
    const provider = this.settingsService.getCachedProvider(
      ProviderProtocol.MODAI,
    );
    if (!provider) {
      throw new Error('聚合媒体接口未配置，请前往设置页添加并启用提供商');
    }
    return provider;
  }

  private get baseUrl(): string {
    return this.providerConfig.baseUrl;
  }

  private get apiKey(): string {
    return this.providerConfig.apiKey;
  }

  private get headers() {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${this.apiKey}`,
      ...(this.providerConfig.headers || {}),
    };
  }

  // ==================== 文生图 ====================

  async textToImageGpt(
    prompt: string,
    options: { size?: string; quality?: string; numImages?: number } = {},
  ): Promise<ModaiImageResult[]> {
    const { size = '1024x1536', quality = 'medium', numImages = 1 } = options;
    const res = await fetch(`${this.baseUrl}/azure-openai/text-to-image`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        model: 'gpt-image-2',
        parameters: { size, quality, numImages },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '文生图失败');
    return data.data.resultFiles.map((url: string) => ({
      imageUrl: url,
      taskId: data.data.taskId,
    }));
  }

  async textToImageDoubao(
    prompt: string,
    options: { width?: number; height?: number; model?: string } = {},
  ): Promise<ModaiImageResult[]> {
    const { width = 1024, height = 1536, model = 'doubao-seedream-4.5' } = options;
    const res = await fetch(`${this.baseUrl}/doubao/text-to-image`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        model,
        parameters: { width, height, maxImages: 1 },
      }),
    });
    return this.parseSSEImages(res);
  }

  async textToImageGemini(
    prompt: string,
    options: { aspectRatio?: string; imageSize?: string } = {},
  ): Promise<ModaiImageResult[]> {
    const { aspectRatio = '9:16', imageSize = '2K' } = options;
    const res = await fetch(`${this.baseUrl}/gemini/text-to-image`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        parameters: { aspectRatio, imageSize, sampleCount: 1 },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '文生图失败');
    return data.data.resultFiles.map((url: string) => ({
      imageUrl: url,
      taskId: data.data.taskId,
    }));
  }

  // ==================== 图生图 ====================

  async imageToImageGpt(
    prompt: string,
    inputFileUrls: string[],
    options: { size?: string; quality?: string } = {},
  ): Promise<ModaiImageResult[]> {
    const { size = '1024x1536', quality = 'medium' } = options;
    const resolvedUrls = inputFileUrls.map((u) => this.resolveLocalImageUrl(u));
    const res = await fetch(`${this.baseUrl}/azure-openai/image-to-image`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        inputFileUrls: resolvedUrls,
        model: 'gpt-image-2',
        parameters: { size, quality, numImages: 1 },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '图生图失败');
    return data.data.resultFiles.map((url: string) => ({
      imageUrl: url,
      taskId: data.data.taskId,
    }));
  }

  // ==================== 视频生成 ====================

  async imageToVideoSeedance(
    prompt: string,
    inputFileUrls: string[],
    options: { aspectRatio?: string; duration?: number; resolution?: string } = {},
  ): Promise<ModaiVideoSubmitResult> {
    const { aspectRatio = '9:16', duration = -1, resolution = '1080p' } = options;
    // Cloud Seedance cannot download our localhost URLs ("resource download
    // failed"). Inline local files as base64 data URLs, like every other
    // image-consuming call (i2i / reverse / blend / upscale).
    const resolvedUrls = inputFileUrls.map((u) => this.resolveLocalImageUrl(u));
    const res = await fetch(`${this.baseUrl}/seedance/image-to-video`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        inputFileUrls: resolvedUrls,
        parameters: { aspect_ratio: aspectRatio, duration, resolution, with_audio: true },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '视频生成提交失败');
    return { taskId: data.data.taskId, status: 'processing' };
  }

  async textToVideoSeedance(
    prompt: string,
    options: { aspectRatio?: string; duration?: number; resolution?: string } = {},
  ): Promise<ModaiVideoSubmitResult> {
    const { aspectRatio = '9:16', duration = -1, resolution = '1080p' } = options;
    const res = await fetch(`${this.baseUrl}/seedance/text-to-video`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        parameters: { aspect_ratio: aspectRatio, duration, resolution, with_audio: true },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '视频生成提交失败');
    return { taskId: data.data.taskId, status: 'processing' };
  }

  async pollSeedanceTask(taskId: string): Promise<ModaiPollResult> {
    const res = await fetch(`${this.baseUrl}/seedance/poll-task`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ taskId }),
    });
    const data = await res.json();
    if (!data.success && data.data?.status === 'FAILED') {
      return { status: 'FAILED', error: data.data?.error || '生成失败' };
    }
    return {
      status: data.data?.status || 'PROCESSING',
      resultFiles: data.data?.resultFiles,
      progress: data.data?.progress,
    };
  }

  async imageToVideoVeo(
    prompt: string,
    inputFileUrls: string[],
    options: { aspectRatio?: string; duration?: number; resolution?: string } = {},
  ): Promise<ModaiVideoSubmitResult> {
    const { aspectRatio = '9:16', duration = 6, resolution = '720p' } = options;
    const res = await fetch(`${this.baseUrl}/veo3/image-to-video`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        inputFileUrls,
        parameters: { aspectRatio, duration, resolution },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '视频生成提交失败');
    return {
      taskId: data.data.taskId,
      operationName: data.data.metadata?.operationName,
      status: 'processing',
    };
  }

  async pollVeoTask(operationName: string, taskId: string): Promise<ModaiPollResult> {
    const res = await fetch(`${this.baseUrl}/veo3/poll-operation`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ operationName, taskId }),
    });
    const data = await res.json();
    return {
      status: data.data?.status || 'PROCESSING',
      resultFiles: data.data?.resultFiles,
      progress: data.data?.progress,
      error: data.data?.error,
    };
  }

  // ==================== TTS ====================

  async textToSpeechDoubao(
    text: string,
    voiceName = 'zh_female_vv_uranus_bigtts',
    options: { speechRate?: number; contextTexts?: string[] } = {},
  ): Promise<ModaiTtsResult> {
    const { speechRate = 0, contextTexts } = options;
    const body: any = { text, voiceName, speechRate, volume: 0 };
    if (contextTexts?.length) body.advanced = { contextTexts };

    const res = await fetch(`${this.baseUrl}/doubao/text-to-speech`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'TTS失败');
    return { taskId: data.data.taskId, resultFiles: data.data.resultFiles };
  }

  async textToSpeechMinimax(
    text: string,
    voiceId = 'male-qn-qingse',
    options: { speed?: number } = {},
  ): Promise<ModaiTtsResult> {
    const { speed = 1.0 } = options;
    const res = await fetch(`${this.baseUrl}/minimax/text-to-speech`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        text,
        model: 'speech-2.8-turbo',
        voice_setting: { voice_id: voiceId, speed },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'TTS失败');
    return { taskId: data.data.taskId, resultFiles: data.data.resultFiles };
  }

  async textToSpeechGemini(text: string, voiceName = 'Kore'): Promise<ModaiTtsResult> {
    const res = await fetch(`${this.baseUrl}/gemini/text-to-speech`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ text, voiceName, model: '3.1-flash' }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'TTS失败');
    return { taskId: data.data.taskId, resultFiles: data.data.resultFiles };
  }

  // ==================== 音色列表 ====================

  async getVoicesDoubao(): Promise<ModaiVoice[]> {
    const res = await fetch(`${this.baseUrl}/doubao/voices`, { headers: this.headers });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '获取音色失败');
    return data.data.voices;
  }

  async getVoicesMinimax(): Promise<{ voices: ModaiVoice[]; categories: any[] }> {
    const res = await fetch(`${this.baseUrl}/minimax/voices`, { headers: this.headers });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '获取音色失败');
    return { voices: data.data.voices, categories: data.data.categories };
  }

  async getVoicesMimo(): Promise<{ voices: ModaiVoice[]; categories: any[] }> {
    const res = await fetch(`${this.baseUrl}/mimo/voices`, { headers: this.headers });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '获取MiMo音色失败');
    return { voices: data.data.voices, categories: data.data.categories };
  }

  async textToSpeechMimo(text: string, voiceId = 'mimo_default'): Promise<ModaiTtsResult> {
    const res = await fetch(`${this.baseUrl}/mimo/text-to-speech`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ text, voiceId, model: 'mimo-v2.5-tts' }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'MiMo TTS失败');
    return { taskId: data.data.taskId, resultFiles: data.data.resultFiles };
  }

  async cloneVoiceMinimax(
    voiceName: string,
    prompt: string,
    previewText: string,
    options: { voiceId?: string; description?: string } = {},
  ): Promise<{ voiceId: string; previewAudioUrl?: string }> {
    const { voiceId, description } = options;
    const body: any = { voiceName, prompt, previewText };
    if (voiceId) body.voiceId = voiceId;
    if (description) body.description = description;
    body.aigcWatermark = false;

    const res = await fetch(`${this.baseUrl}/minimax/voice-design`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'MiniMax音色设计失败');
    return { voiceId: data.data.voiceId, previewAudioUrl: data.data.previewAudioUrl };
  }

  async getMyVoicesMinimax(
    options: { source?: 'voice_design' | 'voice_clone'; page?: number; limit?: number } = {},
  ): Promise<{ voices: any[]; total: number }> {
    const { source, page = 1, limit = 20 } = options;
    const params = new URLSearchParams();
    if (source) params.set('source', source);
    params.set('page', String(page));
    params.set('limit', String(limit));

    const res = await fetch(`${this.baseUrl}/minimax/voice-design?${params}`, {
      headers: this.headers,
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '获取我的音色失败');
    return { voices: data.data.voices || [], total: data.data.total || 0 };
  }

  async deleteVoiceMinimax(voiceId: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/minimax/voice-design/${voiceId}`, {
      method: 'DELETE',
      headers: this.headers,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text();
      throw new Error(`MiniMax 删除接口返回非JSON: ${res.status} ${text.slice(0, 100)}`);
    }
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '删除音色失败');
  }

  // ==================== 音效 ====================

  async textToSoundEffect(
    prompt: string,
    options: { durationSeconds?: number; promptInfluence?: number } = {},
  ): Promise<ModaiSoundEffectResult> {
    const { durationSeconds, promptInfluence = 0.3 } = options;
    const res = await fetch(`${this.baseUrl}/elevenlabs/text-to-sound-effect`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        prompt,
        parameters: {
          elevenLabsSoundEffect: {
            durationSeconds: durationSeconds ?? null,
            promptInfluence,
            loop: false,
          },
        },
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '音效生成失败');
    return { taskId: data.data.taskId, resultFiles: data.data.resultFiles };
  }

  // ==================== 音乐 ====================

  async generateMusic(
    prompt: string,
    options: { isInstrumental?: boolean; model?: string } = {},
  ): Promise<ModaiMusicSubmitResult> {
    const { isInstrumental = true, model = 'music-2.5+' } = options;
    const res = await fetch(`${this.baseUrl}/minimax/music-generation`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ prompt, model, isInstrumental }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '音乐生成失败');
    return { taskId: data.data.taskId, status: data.data.status };
  }

  async pollMusicStatus(taskId: string): Promise<ModaiPollResult> {
    const res = await fetch(`${this.baseUrl}/minimax/music-status?taskId=${taskId}`, {
      headers: this.headers,
    });
    const data = await res.json();
    return {
      status: data.data?.status || 'PROCESSING',
      resultFiles: data.data?.resultFiles,
      progress: data.data?.progress,
      error: data.data?.error,
    };
  }

  // ==================== 语音识别 (STT) ====================

  async speechToTextDoubao(
    audioBuffer: Buffer,
    options: { format?: string; sampleRate?: number } = {},
  ): Promise<string> {
    const { format = 'wav', sampleRate = 16000 } = options;
    const base64Audio = audioBuffer.toString('base64');
    const res = await fetch(`${this.baseUrl}/doubao/speech-to-text`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        audio: base64Audio,
        format,
        sampleRate,
        language: 'zh-CN',
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Doubao STT HTTP ${res.status}: ${res.statusText}`);
    }
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '豆包语音识别失败');
    return data.data?.text || data.data?.transcript || '';
  }

  async speechToTextAzure(
    audioBuffer: Buffer,
    options: { format?: string; language?: string } = {},
  ): Promise<string> {
    const { format = 'wav', language = 'zh' } = options;
    const base64Audio = audioBuffer.toString('base64');
    const res = await fetch(`${this.baseUrl}/azure-openai/speech-to-text`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        audio: base64Audio,
        model: 'whisper-1',
        language,
        format,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Azure STT HTTP ${res.status}: ${res.statusText}`);
    }
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Azure语音识别失败');
    return data.data?.text || data.data?.transcript || '';
  }

  async speechToTextGemini(
    audioBuffer: Buffer,
    options: { format?: string } = {},
  ): Promise<string> {
    const { format = 'wav' } = options;
    const base64Audio = audioBuffer.toString('base64');
    const res = await fetch(`${this.baseUrl}/gemini/speech-to-text`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        audio: base64Audio,
        format,
        language: 'zh-CN',
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Gemini STT HTTP ${res.status}: ${res.statusText}`);
    }
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'Gemini语音识别失败');
    return data.data?.text || data.data?.transcript || '';
  }

  // ==================== 工具 ====================

  async reversePrompt(imageUrl: string, options: { language?: string } = {}): Promise<string> {
    const resolved = this.resolveLocalImageUrl(imageUrl);
    const body: any = { imageUrl: resolved };
    if (options.language) body.language = options.language;
    const res = await fetch(`${this.baseUrl}/gemini/reverse-prompt`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || '反推提示词失败');
    return data.prompt;
  }

  // ==================== Midjourney ====================

  async textToImageMJ(
    prompt: string,
    options: { model?: string; requestId?: string } = {},
  ): Promise<{ taskId: string }> {
    const { model = 'midjourney-v6.1' } = options;
    const body: any = { prompt, model };
    if (options.requestId) body.requestId = options.requestId;
    const res = await fetch(`${this.baseUrl}/midjourney/imagine`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'MJ 文生图失败');
    return { taskId: data.taskId || data.data?.taskId };
  }

  async blendImagesMJ(
    imageUrls: string[],
    options: { ar?: string; model?: string } = {},
  ): Promise<{ taskId: string }> {
    if (imageUrls.length < 2 || imageUrls.length > 5) {
      throw new Error('MJ Blend 需要 2-5 张图片');
    }
    const arSuffix = options.ar ? ` --ar ${options.ar}` : '';
    const prompt = imageUrls.join(' ') + arSuffix;
    return this.textToImageMJ(prompt, { model: options.model });
  }

  async upscaleMJ(
    taskId: string,
    index: number,
    options: { model?: string } = {},
  ): Promise<{ taskId: string }> {
    const res = await fetch(`${this.baseUrl}/midjourney/upscale`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({
        taskId,
        index,
        model: options.model || 'midjourney-v6.1',
      }),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'MJ 子图放大失败');
    return { taskId: data.taskId || data.data?.taskId };
  }

  async describeMJ(
    imageUrl: string,
    options: { model?: string; requestId?: string } = {},
  ): Promise<{ taskId: string }> {
    const resolved = this.resolveLocalImageUrl(imageUrl);
    const body: any = { imageUrl: resolved, model: options.model || 'midjourney-v6.1' };
    if (options.requestId) body.requestId = options.requestId;
    const res = await fetch(`${this.baseUrl}/midjourney/describe`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.success) throw new Error(data.error || 'MJ 图反推失败');
    return { taskId: data.taskId || data.data?.taskId };
  }

  async pollMJTask(taskId: string): Promise<ModaiPollResult & { metadata?: any }> {
    const res = await fetch(`${this.baseUrl}/midjourney/poll-task`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify({ taskId }),
    });
    const data = await res.json();
    return {
      status: data.data?.status || data.status || 'PROCESSING',
      resultFiles: data.data?.resultFiles || data.resultFiles,
      metadata: data.data?.metadata || data.metadata,
      progress: data.data?.progress,
      error: data.data?.error || data.error,
    };
  }

  private resolveLocalImageUrl(url: string): string {
    const localPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/files\/static\/(.+)$/;
    const match = url.match(localPattern);
    if (match) {
      const key = decodeURIComponent(match[3]);
      const uploadDir = this.config.get('FILE_UPLOAD_DIR', path.resolve(process.cwd(), 'uploads'));
      const filePath = path.join(uploadDir, key);
      try {
        const buffer = fs.readFileSync(filePath);
        const ext = path.extname(key).toLowerCase();
        const mime = ext === '.png' ? 'image/png'
          : ext === '.webp' ? 'image/webp'
          : ext === '.gif' ? 'image/gif'
          : 'image/jpeg';
        return `data:${mime};base64,${buffer.toString('base64')}`;
      } catch (e) {
        this.logger.warn(`[reversePrompt] Failed to read local file ${filePath}, using URL as-is`);
        return url;
      }
    }
    return url;
  }

  // ==================== 异步轮询工具 ====================

  async waitForTask(
    pollFn: () => Promise<ModaiPollResult>,
    options: { intervalMs?: number; timeoutMs?: number; onProgress?: (p: number) => void } = {},
  ): Promise<string[]> {
    const { intervalMs = 8000, timeoutMs = 300_000, onProgress } = options;
    const start = Date.now();

    while (Date.now() - start < timeoutMs) {
      const result = await pollFn();
      if (result.status === 'COMPLETED') {
        return result.resultFiles || [];
      }
      if (result.status === 'FAILED') {
        throw new Error(result.error || '任务失败');
      }
      if (result.progress && onProgress) {
        onProgress(result.progress);
      }
      await this.sleep(intervalMs);
    }

    throw new Error('任务超时');
  }

  // ==================== 内部工具 ====================

  private async parseSSEImages(res: Response): Promise<ModaiImageResult[]> {
    const text = await res.text();
    const results: ModaiImageResult[] = [];

    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('event: image')) {
        const dataLine = lines[i + 1];
        if (dataLine?.startsWith('data: ')) {
          try {
            const parsed = JSON.parse(dataLine.substring(6));
            if (parsed.data?.imageUrl) {
              results.push({
                imageUrl: parsed.data.imageUrl,
                taskId: parsed.data.taskId,
              });
            }
          } catch {}
        }
      }
      if (line.startsWith('event: error')) {
        const dataLine = lines[i + 1];
        if (dataLine?.startsWith('data: ')) {
          try {
            const parsed = JSON.parse(dataLine.substring(6));
            throw new Error(parsed.data?.error || '生成失败');
          } catch (e) {
            if (e instanceof Error && e.message !== '生成失败') throw e;
            throw new Error('SSE 图像生成失败');
          }
        }
      }
    }

    if (results.length === 0) {
      throw new Error('未收到生成的图片');
    }
    return results;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((r) => setTimeout(r, ms));
  }

  async withRetry<T>(
    fn: () => Promise<T>,
    options: { maxRetries?: number; baseDelay?: number; label?: string } = {},
  ): Promise<T> {
    const { maxRetries = 3, baseDelay = 2000, label = 'API call' } = options;
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await fn();
      } catch (err: any) {
        lastError = err;
        const isRetryable =
          err.message?.includes('timeout') ||
          err.message?.includes('ECONNRESET') ||
          err.message?.includes('fetch failed') ||
          err.message?.includes('502') ||
          err.message?.includes('503') ||
          err.message?.includes('429');

        if (!isRetryable || attempt === maxRetries) {
          throw err;
        }

        const delay = baseDelay * Math.pow(2, attempt) + Math.random() * 1000;
        this.logger.warn(
          `[${label}] Attempt ${attempt + 1} failed: ${err.message}. Retrying in ${Math.round(delay)}ms...`,
        );
        await this.sleep(delay);
      }
    }

    throw lastError;
  }
}
