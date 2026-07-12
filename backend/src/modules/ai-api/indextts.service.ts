import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';

export interface IndexTtsResult {
  audioUrl: string;
  filename: string;
}

export interface IndexTtsOptions {
  emoAudio?: Buffer;
  emoAudioFilename?: string;
  emoAlpha?: number;
  useEmoText?: boolean;
  emoText?: string;
}

@Injectable()
export class IndexttsService {
  private readonly logger = new Logger(IndexttsService.name);
  private readonly baseUrl: string;
  private readonly outputDir: string;

  constructor(private config: ConfigService) {
    this.baseUrl = this.config.get<string>('INDEXTTS_URL', '');
    this.outputDir = path.join(process.cwd(), 'uploads', 'indextts-audio');
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  async healthCheck(): Promise<boolean> {
    if (!this.baseUrl) return false;
    try {
      const res = await fetch(`${this.baseUrl}/health`);
      const data = (await res.json()) as any;
      return data.status === 'ok';
    } catch {
      return false;
    }
  }

  /**
   * Synthesize TTS using a previously saved reference audio file path.
   */
  async synthesizeWithRef(
    refAudioPath: string,
    text: string,
  ): Promise<IndexTtsResult> {
    const fullPath = path.join(process.cwd(), 'uploads', refAudioPath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`参考音频文件不存在: ${refAudioPath}`);
    }
    const refAudio = await fsPromises.readFile(fullPath);
    return this.cloneVoice(refAudio, path.basename(fullPath), text);
  }

  async cloneVoice(
    refAudio: Buffer,
    refAudioFilename: string,
    text: string,
    options: IndexTtsOptions = {},
  ): Promise<IndexTtsResult> {
    if (!this.baseUrl) {
      throw new Error('IndexTTS 未启用（请设置 INDEXTTS_URL 并启动服务）');
    }
    const { emoAudio, emoAudioFilename, emoAlpha, useEmoText, emoText } =
      options;

    const form = new FormData();
    form.append(
      'audio',
      new Blob([new Uint8Array(refAudio)], { type: 'audio/wav' }),
      refAudioFilename || 'ref.wav',
    );
    form.append('text', text);

    if (emoAudio && emoAudioFilename) {
      form.append(
        'emo_audio',
        new Blob([new Uint8Array(emoAudio)], { type: 'audio/wav' }),
        emoAudioFilename,
      );
    }
    if (emoAlpha !== undefined) {
      form.append('emo_alpha', String(emoAlpha));
    }
    if (useEmoText) {
      form.append('use_emo_text', 'true');
    }
    if (emoText) {
      form.append('emo_text', emoText);
    }

    this.logger.log(
      `[IndexTTS] Requesting clone: text="${text.slice(0, 40)}..." emoAlpha=${emoAlpha ?? 'default'}`,
    );

    const res = await fetch(`${this.baseUrl}/v1/tts/clone`, {
      method: 'POST',
      body: form,
    });

    if (!res.ok) {
      const errBody = await res.text();
      this.logger.error(`[IndexTTS] Clone failed: ${res.status} ${errBody}`);
      throw new Error(`IndexTTS 服务错误: ${errBody}`);
    }

    const outputFilename =
      res.headers.get('x-output-filename') || `indextts_${Date.now()}.wav`;
    const localPath = path.join(this.outputDir, outputFilename);
    const buffer = Buffer.from(await res.arrayBuffer());
    await fsPromises.writeFile(localPath, buffer);

    const fileBaseUrl = this.config.get<string>(
      'FILE_BASE_URL',
      'http://localhost:4000',
    );
    const audioUrl = `${fileBaseUrl}/api/files/static/indextts-audio/${outputFilename}`;
    this.logger.log(
      `[IndexTTS] Clone success: ${audioUrl} (${buffer.length} bytes)`,
    );

    return { audioUrl, filename: outputFilename };
  }
}
