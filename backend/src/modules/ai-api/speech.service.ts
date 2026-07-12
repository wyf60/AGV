import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ModaiService } from './modai.service';

export type SttProvider = 'auto' | 'whisper' | 'doubao' | 'azure' | 'gemini';

@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);
  private readonly whisperUrl: string;
  private whisperAvailable: boolean | null = null;

  constructor(
    private readonly modai: ModaiService,
    private readonly config: ConfigService,
  ) {
    this.whisperUrl = config.get('WHISPER_URL', '');
    if (this.whisperUrl) {
      void this.checkWhisperHealth();
    } else {
      this.whisperAvailable = false;
      this.logger.log('Local Whisper sidecar disabled (WHISPER_URL unset)');
    }
  }

  private async checkWhisperHealth() {
    try {
      const resp = await fetch(`${this.whisperUrl}/health`, {
        signal: AbortSignal.timeout(3000),
      });
      this.whisperAvailable = resp.ok;
      if (this.whisperAvailable) {
        this.logger.log(`Local Whisper server available at ${this.whisperUrl}`);
      }
    } catch {
      this.whisperAvailable = false;
      this.logger.warn(
        `Local Whisper server not available at ${this.whisperUrl}`,
      );
    }
  }

  async transcribe(
    audioBuffer: Buffer,
    options: { provider?: SttProvider; format?: string } = {},
  ): Promise<string> {
    const { provider = 'auto', format = 'webm' } = options;

    const providers = this.resolveProviders(provider);
    const tried: string[] = [];
    const errors: string[] = [];

    for (const p of providers) {
      tried.push(p);
      try {
        this.logger.log(
          `[STT] Trying provider: ${p}, format: ${format}, audioSize: ${audioBuffer.length} bytes`,
        );
        const text = await this.callProvider(p, audioBuffer, format);
        if (text?.trim()) {
          this.logger.log(
            `[STT] Success with ${p}: "${text.trim().slice(0, 80)}"`,
          );
          if (p === 'whisper') this.whisperAvailable = true;
          return text.trim();
        }
        this.logger.warn(`[STT] ${p} returned empty text`);
        errors.push(`${p}: 未识别到语音内容`);
      } catch (err: any) {
        const msg = err.message || String(err);
        this.logger.warn(`[STT] ${p} failed: ${msg}`);
        errors.push(`${p}: ${msg}`);
      }
    }

    const firstError = errors[0] || '请检查网络后重试';
    throw new Error(`语音识别失败，已尝试: ${tried.join(', ')}。${firstError}`);
  }

  private resolveProviders(preferred: SttProvider): string[] {
    if (preferred !== 'auto') return [preferred];
    const order: string[] = [];
    if (this.whisperAvailable !== false) order.push('whisper');
    order.push('doubao', 'azure', 'gemini');
    return order;
  }

  private async callProvider(
    provider: string,
    audioBuffer: Buffer,
    format: string,
  ): Promise<string> {
    switch (provider) {
      case 'whisper':
        return this.transcribeWhisperLocal(audioBuffer, format);
      case 'doubao':
        return this.modai.speechToTextDoubao(audioBuffer, { format });
      case 'azure':
        return this.modai.speechToTextAzure(audioBuffer, { format });
      case 'gemini':
        return this.modai.speechToTextGemini(audioBuffer, { format });
      default:
        throw new Error(`Unknown STT provider: ${provider}`);
    }
  }

  private async transcribeWhisperLocal(
    audioBuffer: Buffer,
    format: string,
  ): Promise<string> {
    const formData = new FormData();
    const arrayBuf = audioBuffer.buffer.slice(
      audioBuffer.byteOffset,
      audioBuffer.byteOffset + audioBuffer.byteLength,
    ) as ArrayBuffer;
    const blob = new Blob([arrayBuf], { type: `audio/${format}` });
    formData.append('file', blob, `audio.${format}`);
    formData.append('model', 'Systran/faster-whisper-large-v3');
    formData.append('language', 'zh');

    const resp = await fetch(`${this.whisperUrl}/v1/audio/transcriptions`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(30000),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      throw new Error(`Whisper HTTP ${resp.status}: ${errText.slice(0, 200)}`);
    }

    const data = await resp.json();
    return data.text || '';
  }

  getAvailableProviders(): { id: string; name: string; available: boolean }[] {
    return [
      {
        id: 'whisper',
        name: 'Whisper (本地)',
        available: this.whisperAvailable === true,
      },
      { id: 'doubao', name: '豆包语音识别', available: true },
      { id: 'azure', name: 'Azure Whisper', available: true },
      { id: 'gemini', name: 'Gemini 语音识别', available: true },
    ];
  }
}
