import {
  Controller,
  Post,
  Get,
  Delete,
  Query,
  Param,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
  Body,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  UseGuards,
} from '@nestjs/common';
import {
  FileInterceptor,
  FileFieldsInterceptor,
} from '@nestjs/platform-express';
import { SpeechService } from './speech.service';
import { ModaiService } from './modai.service';
import { ApemanTtsService } from './apeman-tts.service';
import { IndexttsService } from './indextts.service';
import type { SttProvider } from './speech.service';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

const execAsync = promisify(exec);

export interface UnifiedVoice {
  id: string;
  name: string;
  provider: string;
  gender?: string;
  genderLabel?: string;
  age?: string;
  language?: string;
  previewUrl?: string;
  tags?: string[];
}

const VOICES_DIR = path.resolve(__dirname, '../../../data/voices');

@UseGuards(OptionalJwtGuard)
@Controller('api/speech')
export class SpeechController {
  private readonly logger = new Logger(SpeechController.name);

  constructor(
    private readonly speechService: SpeechService,
    private readonly modai: ModaiService,
    private readonly apeman: ApemanTtsService,
    private readonly indextts: IndexttsService,
  ) {
    if (!fs.existsSync(VOICES_DIR)) {
      fs.mkdirSync(VOICES_DIR, { recursive: true });
    }
  }

  @Post('transcribe')
  @UseInterceptors(FileInterceptor('audio'))
  async transcribe(
    @UploadedFile() file: Express.Multer.File,
    @Body('provider') provider?: SttProvider,
  ) {
    if (!file) throw new BadRequestException('请上传音频文件');

    if (file.size > 10 * 1024 * 1024) {
      throw new BadRequestException('音频文件不能超过10MB');
    }

    const format = this.inferFormat(file.mimetype, file.originalname);

    try {
      const text = await this.speechService.transcribe(file.buffer, {
        provider: provider || 'auto',
        format,
      });
      return { text, provider: provider || 'auto' };
    } catch (err: any) {
      throw new HttpException(
        { message: err.message || '语音识别失败', error: 'STT_FAILED' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Get('providers')
  getProviders() {
    return this.speechService.getAvailableProviders();
  }

  @Get('voices')
  async getVoices(@Query('provider') provider: string) {
    if (!provider) throw new BadRequestException('provider 参数必填');

    // apeman is always hardcoded, no file needed
    if (provider === 'apeman') {
      const voices = this.apeman.getVoices();
      return {
        provider: 'apeman',
        voices: voices.map((v) => ({
          id: v.id,
          name: v.name,
          provider: 'apeman',
          gender: v.gender,
          genderLabel: v.genderLabel,
          age: v.category,
          tags: v.category ? [v.category] : [],
        })) as UnifiedVoice[],
      };
    }

    if (!['doubao', 'minimax', 'mimo'].includes(provider)) {
      throw new BadRequestException(`未知的 provider: ${provider}`);
    }

    // Try reading from local JSON file first
    const filePath = path.join(VOICES_DIR, `${provider}.json`);
    if (fs.existsSync(filePath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
        return cached;
      } catch {
        this.logger.warn(`读取本地音色文件失败: ${filePath}, 将从 API 拉取`);
      }
    }

    // File doesn't exist — fetch from API and persist
    return this.fetchAndPersistVoices(provider);
  }

  @Post('voices/refresh')
  async refreshVoices(@Query('provider') provider: string) {
    if (!provider && provider !== 'all') {
      throw new BadRequestException(
        'provider 参数必填 (doubao|minimax|mimo|all)',
      );
    }

    const providers =
      provider === 'all' ? ['doubao', 'minimax', 'mimo'] : [provider];
    const results: Record<string, any> = {};

    for (const p of providers) {
      if (!['doubao', 'minimax', 'mimo'].includes(p)) continue;
      try {
        results[p] = await this.fetchAndPersistVoices(p);
      } catch (err: any) {
        results[p] = { error: err.message };
      }
    }

    return { success: true, refreshed: Object.keys(results), data: results };
  }

  private async fetchAndPersistVoices(provider: string) {
    try {
      let result: any;

      switch (provider) {
        case 'doubao': {
          const voices = await this.modai.getVoicesDoubao();
          result = {
            provider: 'doubao',
            voices: voices.map((v) => this.normalizeVoice(v, 'doubao')),
          };
          break;
        }
        case 'minimax': {
          const { voices, categories } = await this.modai.getVoicesMinimax();
          result = {
            provider: 'minimax',
            voices: voices.map((v) => this.normalizeVoice(v, 'minimax')),
            categories,
          };
          break;
        }
        case 'mimo': {
          const { voices, categories } = await this.modai.getVoicesMimo();
          result = {
            provider: 'mimo',
            voices: voices.map((v) => this.normalizeVoice(v, 'mimo')),
            categories,
          };
          break;
        }
        default:
          throw new Error(`未知的 provider: ${provider}`);
      }

      // Persist to local JSON file
      const filePath = path.join(VOICES_DIR, `${provider}.json`);
      const jsonContent = JSON.stringify(result, null, 2);
      fs.writeFileSync(filePath, jsonContent, 'utf-8');
      this.logger.log(
        `音色列表已保存: ${filePath} (${result.voices.length} 条)`,
      );

      // Also sync to frontend public directory for instant local loading
      const frontendVoicesDir = path.resolve(
        __dirname,
        '../../../../frontend/public/voices',
      );
      try {
        if (!fs.existsSync(frontendVoicesDir)) {
          fs.mkdirSync(frontendVoicesDir, { recursive: true });
        }
        fs.writeFileSync(
          path.join(frontendVoicesDir, `${provider}.json`),
          jsonContent,
          'utf-8',
        );
        this.logger.log(`音色列表已同步到前端: ${provider}.json`);
      } catch (syncErr: any) {
        this.logger.warn(`同步到前端失败: ${syncErr.message}`);
      }

      return result;
    } catch (err: any) {
      throw new HttpException(
        { message: err.message || '获取音色列表失败' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Post('tts-preview')
  async ttsPreview(
    @Body() body: { provider: string; voiceId: string; text?: string },
  ) {
    const { provider, voiceId, text = '你好，这是一段语音预览测试。' } = body;
    if (!provider || !voiceId) {
      throw new BadRequestException('provider 和 voiceId 必填');
    }

    try {
      let audioUrl: string | undefined;

      switch (provider) {
        case 'doubao': {
          const result = await this.modai.textToSpeechDoubao(text, voiceId);
          audioUrl = result.resultFiles?.[0];
          break;
        }
        case 'minimax': {
          const result = await this.modai.textToSpeechMinimax(text, voiceId);
          audioUrl = result.resultFiles?.[0];
          break;
        }
        case 'mimo': {
          const result = await this.modai.textToSpeechMimo(text, voiceId);
          audioUrl = result.resultFiles?.[0];
          break;
        }
        case 'apeman': {
          const result = await this.apeman.textToSpeech(text, voiceId);
          audioUrl = result.audioUrl;
          break;
        }
        default:
          throw new BadRequestException(`未知的 provider: ${provider}`);
      }

      if (!audioUrl) throw new Error('TTS 未返回音频');
      return { audioUrl };
    } catch (err: any) {
      throw new HttpException(
        { message: err.message || 'TTS预览失败' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Get('my-voices')
  async getMyVoices(
    @Query('provider') provider: string,
    @Query('source') source?: 'voice_design' | 'voice_clone',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    if (!provider) throw new BadRequestException('provider 参数必填');

    try {
      switch (provider) {
        case 'minimax': {
          const result = await this.modai.getMyVoicesMinimax({
            source,
            page: page ? Number(page) : 1,
            limit: limit ? Number(limit) : 20,
          });
          // Filter out locally hidden voices
          const hiddenFile = path.join(
            VOICES_DIR,
            'my-voices-minimax-hidden.json',
          );
          let hiddenIds: string[] = [];
          try {
            const hd = await fsPromises.readFile(hiddenFile, 'utf-8');
            hiddenIds = JSON.parse(hd);
          } catch {}
          const allVoices = result.voices.map((v: any) => ({
            id: v.voiceId,
            name: v.voiceName,
            provider: 'minimax',
            source: v.source,
            previewUrl: v.previewAudioUrl,
          }));
          const filteredVoices = allVoices.filter(
            (v: any) => !hiddenIds.includes(v.id),
          );
          return {
            provider: 'minimax',
            voices: filteredVoices,
            total: filteredVoices.length,
          };
        }
        case 'indextts': {
          const myVoicesFile = path.join(VOICES_DIR, 'my-voices-indextts.json');
          let voices: any[] = [];
          try {
            const data = await fsPromises.readFile(myVoicesFile, 'utf-8');
            voices = JSON.parse(data);
          } catch {}
          return {
            provider: 'indextts',
            voices,
            total: voices.length,
          };
        }
        default:
          throw new BadRequestException(`${provider} 不支持我的音色列表`);
      }
    } catch (err: any) {
      throw new HttpException(
        { message: err.message || '获取我的音色失败' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Post('clone/minimax')
  async cloneMinimax(
    @Body()
    body: {
      voiceName: string;
      prompt: string;
      previewText: string;
      description?: string;
    },
  ) {
    const { voiceName, prompt, previewText, description } = body;
    if (!voiceName || !prompt || !previewText) {
      throw new BadRequestException('voiceName, prompt, previewText 必填');
    }

    try {
      const result = await this.modai.cloneVoiceMinimax(
        voiceName,
        prompt,
        previewText,
        { description },
      );
      return {
        success: true,
        voiceId: result.voiceId,
        previewAudioUrl: result.previewAudioUrl,
      };
    } catch (err: any) {
      throw new HttpException(
        { message: err.message || 'MiniMax音色克隆失败' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Post('clone/apeman')
  @UseInterceptors(FileInterceptor('audio'))
  async cloneApeman(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { text: string; referenceText: string; voiceName?: string },
  ) {
    const { text, referenceText } = body;
    if (!text || !referenceText) {
      throw new BadRequestException('text 和 referenceText 必填');
    }

    if (!file) throw new BadRequestException('请上传参考音频文件');

    try {
      // Convert uploaded audio (webm/any) to 16kHz mono wav for Apeman
      const tmpDir = os.tmpdir();
      const ts = Date.now();
      const inputPath = path.join(tmpDir, `clone_input_${ts}.webm`);
      const wavPath = path.join(tmpDir, `clone_wav_${ts}.wav`);

      await fsPromises.writeFile(inputPath, file.buffer);
      const ffmpegBin = process.env.FFMPEG_PATH || 'ffmpeg';
      await execAsync(
        `${ffmpegBin} -y -i "${inputPath}" -ar 16000 -ac 1 -f wav "${wavPath}"`,
        { timeout: 15000 },
      );

      const wavBuffer = await fsPromises.readFile(wavPath);
      const audioHexString = wavBuffer.toString('hex');

      // Calculate duration in ms from wav file size: (fileSize - 44 header) / (sampleRate * 2 bytes) * 1000
      const audioDuration = Math.round(
        ((wavBuffer.length - 44) / (16000 * 2)) * 1000,
      );

      // Cleanup temp files
      await fsPromises.unlink(inputPath).catch(() => {});
      await fsPromises.unlink(wavPath).catch(() => {});

      const result = await this.apeman.oneShotTts(text, {
        text: referenceText,
        audioHexString,
        sampleRate: 16000,
        audioDuration,
      });

      // Save audioHexString as local file for frontend playback
      let playableUrl = result.audioUrl;
      if (result.audioHexString) {
        const outputDir = path.join(process.cwd(), 'uploads', 'clone-audio');
        if (!fs.existsSync(outputDir))
          fs.mkdirSync(outputDir, { recursive: true });
        const filename = `clone_${Date.now()}.wav`;
        const outputPath = path.join(outputDir, filename);
        await fsPromises.writeFile(
          outputPath,
          Buffer.from(result.audioHexString, 'hex'),
        );
        playableUrl = `http://localhost:4000/api/files/static/clone-audio/${filename}`;
      }

      return {
        success: true,
        audioUrl: playableUrl,
        audioDuration: result.audioDuration,
      };
    } catch (err: any) {
      this.logger.error(`[CloneApeman] Error: ${err.message}`, err.stack);
      throw new HttpException(
        { message: `服务内部错误: ${err.message || '未知错误'}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Get('indextts/health')
  async indexttsHealth() {
    const ok = await this.indextts.healthCheck();
    return { available: ok };
  }

  @Post('clone/indextts')
  @UseInterceptors(
    FileFieldsInterceptor([
      { name: 'audio', maxCount: 1 },
      { name: 'emoAudio', maxCount: 1 },
    ]),
  )
  async cloneIndextts(
    @UploadedFiles()
    files: { audio?: Express.Multer.File[]; emoAudio?: Express.Multer.File[] },
    @Body()
    body: {
      text: string;
      voiceName?: string;
      emoAlpha?: string;
      useEmoText?: string;
      emoText?: string;
    },
  ) {
    const { text, voiceName, emoAlpha, useEmoText, emoText } = body;
    if (!text) throw new BadRequestException('text 必填');

    const audioFile = files?.audio?.[0];
    if (!audioFile) throw new BadRequestException('请上传参考音频文件');

    try {
      const emoAudioFile = files?.emoAudio?.[0];

      const result = await this.indextts.cloneVoice(
        audioFile.buffer,
        audioFile.originalname || 'ref.wav',
        text,
        {
          emoAudio: emoAudioFile?.buffer,
          emoAudioFilename: emoAudioFile?.originalname,
          emoAlpha: emoAlpha ? parseFloat(emoAlpha) : undefined,
          useEmoText: useEmoText === 'true',
          emoText: emoText || undefined,
        },
      );

      // Save reference audio as "my voice" for future use
      const voiceId = `idx_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const refDir = path.join(
        process.cwd(),
        'uploads',
        'my-voices',
        'indextts',
      );
      if (!fs.existsSync(refDir)) fs.mkdirSync(refDir, { recursive: true });
      const refFilename = `${voiceId}.wav`;
      const refPath = path.join(refDir, refFilename);
      await fsPromises.writeFile(refPath, audioFile.buffer);

      const myVoicesFile = path.join(VOICES_DIR, 'my-voices-indextts.json');
      let voices: any[] = [];
      try {
        const existing = await fsPromises.readFile(myVoicesFile, 'utf-8');
        voices = JSON.parse(existing);
      } catch {}
      voices.push({
        id: voiceId,
        name: voiceName || `IndexTTS-${Date.now().toString().slice(-6)}`,
        provider: 'indextts',
        refAudioPath: `my-voices/indextts/${refFilename}`,
        previewUrl: result.audioUrl,
        createdAt: new Date().toISOString(),
      });
      await fsPromises.writeFile(myVoicesFile, JSON.stringify(voices, null, 2));

      this.logger.log(`[CloneIndexTTS] Voice saved: ${voiceId} "${voiceName}"`);

      return {
        success: true,
        audioUrl: result.audioUrl,
        filename: result.filename,
        voiceId,
      };
    } catch (err: any) {
      this.logger.error(`[CloneIndexTTS] Error: ${err.message}`, err.stack);
      throw new HttpException(
        { message: `IndexTTS 克隆失败: ${err.message || '未知错误'}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Post('tts/indextts')
  async ttsIndextts(@Body() body: { voiceId: string; text: string }) {
    const { voiceId, text } = body;
    if (!voiceId) throw new BadRequestException('voiceId 必填');
    if (!text) throw new BadRequestException('text 必填');

    const myVoicesFile = path.join(VOICES_DIR, 'my-voices-indextts.json');
    let voices: any[] = [];
    try {
      const data = await fsPromises.readFile(myVoicesFile, 'utf-8');
      voices = JSON.parse(data);
    } catch {}
    const voice = voices.find((v) => v.id === voiceId);
    if (!voice) throw new BadRequestException('音色不存在');

    try {
      const result = await this.indextts.synthesizeWithRef(
        voice.refAudioPath,
        text,
      );
      return {
        success: true,
        audioUrl: result.audioUrl,
        filename: result.filename,
      };
    } catch (err: any) {
      this.logger.error(`[TTS-IndexTTS] Error: ${err.message}`, err.stack);
      throw new HttpException(
        { message: `IndexTTS 合成失败: ${err.message || '未知错误'}` },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  @Delete('my-voices/:voiceId')
  async deleteMyVoice(
    @Param('voiceId') voiceId: string,
    @Query('provider') provider: string,
  ) {
    if (!voiceId) throw new BadRequestException('voiceId 必填');
    if (!provider) throw new BadRequestException('provider 参数必填');

    try {
      switch (provider) {
        case 'minimax': {
          const hiddenFile = path.join(
            VOICES_DIR,
            'my-voices-minimax-hidden.json',
          );
          let hiddenIds: string[] = [];
          try {
            const hd = await fsPromises.readFile(hiddenFile, 'utf-8');
            hiddenIds = JSON.parse(hd);
          } catch {}
          if (!hiddenIds.includes(voiceId)) {
            hiddenIds.push(voiceId);
          }
          await fsPromises.writeFile(
            hiddenFile,
            JSON.stringify(hiddenIds, null, 2),
          );
          return { success: true };
        }
        case 'indextts': {
          const myVoicesFile = path.join(VOICES_DIR, 'my-voices-indextts.json');
          let voices: any[] = [];
          try {
            const data = await fsPromises.readFile(myVoicesFile, 'utf-8');
            voices = JSON.parse(data);
          } catch {}
          const voice = voices.find((v) => v.id === voiceId);
          voices = voices.filter((v) => v.id !== voiceId);
          await fsPromises.writeFile(
            myVoicesFile,
            JSON.stringify(voices, null, 2),
          );
          // Delete the reference audio file
          if (voice?.refAudioPath) {
            const refPath = path.join(
              process.cwd(),
              'uploads',
              voice.refAudioPath,
            );
            await fsPromises.unlink(refPath).catch(() => {});
          }
          return { success: true };
        }
        default:
          throw new BadRequestException(`${provider} 不支持删除音色`);
      }
    } catch (err: any) {
      throw new HttpException(
        { message: err.message || '删除音色失败' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private normalizeVoice(v: any, provider: string): UnifiedVoice {
    return {
      id: v.id,
      name: v.name || v.label || v.id,
      provider,
      gender: v.gender,
      genderLabel: v.genderLabel,
      age: v.age || v.category,
      language: v.language,
      previewUrl: v.previewAudioUrl || v.previewUrl,
      tags: v.tags || (v.category ? [v.category] : []),
    };
  }

  private inferFormat(mimetype: string, filename?: string): string {
    if (mimetype?.includes('webm')) return 'webm';
    if (mimetype?.includes('wav')) return 'wav';
    if (mimetype?.includes('mp3') || mimetype?.includes('mpeg')) return 'mp3';
    if (mimetype?.includes('ogg')) return 'ogg';
    if (mimetype?.includes('m4a') || mimetype?.includes('mp4')) return 'm4a';
    if (filename?.endsWith('.webm')) return 'webm';
    if (filename?.endsWith('.wav')) return 'wav';
    return 'webm';
  }
}
