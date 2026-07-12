import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface ApemanVoice {
  id: string;
  name: string;
  gender?: string;
  genderLabel?: string;
  category?: string;
}

export interface ApemanTtsResult {
  audioUrl: string;
  audioHexString?: string;
  audioDuration?: number;
  audioId?: string;
}

const APEMAN_SPEAKERS: ApemanVoice[] = [
  // 创新组 — fudaonan/fudaonv/zixi 在离线服务不可用，暂不展示
  { id: 'joe', name: 'Joe', gender: 'male', genderLabel: '男声', category: '创新组' },
  // 斑马
  { id: 'badou', name: '八斗', gender: 'male', genderLabel: '男声', category: '斑马' },
  { id: 'xiaoxuan', name: '小宣', gender: 'female', genderLabel: '女声', category: '斑马' },
  { id: 'zack', name: 'Zack', gender: 'male', genderLabel: '男声', category: '斑马' },
  { id: 'shandian', name: '闪电', gender: 'male', genderLabel: '男声', category: '斑马' },
  { id: 'pipi_v2', name: '皮皮-v2', gender: 'male', genderLabel: '男声', category: '斑马' },
  // 海豚
  { id: 'xiaobai', name: '小白', gender: 'male', genderLabel: '男声', category: '海豚' },
  { id: 'xiaohei', name: '小黑', gender: 'male', genderLabel: '男声', category: '海豚' },
  { id: 'xiaochen', name: '小尘', gender: 'male', genderLabel: '男声', category: '海豚' },
];

@Injectable()
export class ApemanTtsService {
  private readonly logger = new Logger(ApemanTtsService.name);
  private readonly baseUrl: string;
  private readonly appKey: string;
  private readonly appId: string;

  private readonly onlineBaseUrl: string;

  constructor(private config: ConfigService) {
    this.baseUrl = config.get('APEMAN_TTS_URL', '');
    this.onlineBaseUrl = config.get('APEMAN_TTS_ONLINE_URL', '');
    this.appKey = config.get('APEMAN_APP_KEY', '');
    this.appId = config.get('APEMAN_APP_ID', '');
  }

  getVoices(): ApemanVoice[] {
    return APEMAN_SPEAKERS;
  }

  async textToSpeech(
    text: string,
    speaker: string,
    options: { speechRatio?: number; volumeRatio?: number; emotion?: string } = {},
  ): Promise<ApemanTtsResult> {
    if (!this.baseUrl || !this.appKey || !this.appId) {
      throw new Error('该 TTS 服务未配置');
    }
    const { speechRatio = 1.0, volumeRatio = 1.0, emotion = 'default' } = options;

    const requestId = `tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    const res = await fetch(`${this.baseUrl}/api/v1/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requestId,
        appKey: this.appKey,
        appId: this.appId,
        text,
        speaker,
        withTimestamps: false,
        audioFormat: { audioType: 'wav', sampleRate: 24000 },
        params: {},
        expressFeatures: { speechRatio, volumeRatio, emotion },
      }),
    });

    const data = await res.json();
    if (data.status !== 0) {
      throw new Error(data.message || 'Apeman TTS failed');
    }

    return {
      audioUrl: data.audioContent?.audioUrl || '',
      audioHexString: data.audioContent?.audioHexString,
      audioDuration: data.audioContent?.audioDuration,
      audioId: data.audioContent?.audioId,
    };
  }

  async oneShotTts(
    text: string,
    audioPrompt: {
      text: string;
      audioUrl?: string;
      audioHexString?: string;
      sampleRate?: number;
      audioDuration?: number;
    },
    options: { speechRatio?: number; volumeRatio?: number; speaker?: string } = {},
  ): Promise<ApemanTtsResult> {
    if (!this.onlineBaseUrl || !this.appKey || !this.appId) {
      throw new Error('该在线 TTS 服务未配置');
    }
    const { speechRatio = 1.0, volumeRatio = 1.0, speaker = 'xiaoyuan' } = options;

    const requestId = `oneshot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const refSampleRate = audioPrompt.sampleRate || 16000;

    const audioContent: any = {
      audioFormat: {
        audioType: 'wav',
        sampleRate: refSampleRate,
      },
    };
    if (audioPrompt.audioDuration) {
      audioContent.audioDuration = audioPrompt.audioDuration;
    }
    if (audioPrompt.audioUrl) {
      audioContent.audioUrl = audioPrompt.audioUrl;
    }
    if (audioPrompt.audioHexString) {
      audioContent.audioHexString = audioPrompt.audioHexString;
    }

    const payload = {
      requestId,
      appKey: this.appKey,
      appId: this.appId,
      text,
      speaker,
      withTimestamps: true,
      audioFormat: { audioType: 'wav', sampleRate: 24000 },
      params: {},
      expressFeatures: { speechRatio, volumeRatio, emotion: 'default' },
      audioPrompt: {
        text: audioPrompt.text,
        audioContent,
      },
    };
    this.logger.log(`[OneShot] Sending request: audioHexLen=${audioPrompt.audioHexString?.length || 0}, sampleRate=${refSampleRate}`);

    const res = await fetch(`${this.onlineBaseUrl}/api/v1/tts/one_shot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    const data = await res.json();
    if (data.status !== 0) {
      this.logger.warn(`[OneShot] Failed: status=${data.status}, message=${data.message}`);
      throw new Error(data.message || 'Apeman One-Shot TTS failed');
    }

    return {
      audioUrl: data.audioContent?.audioUrl || '',
      audioHexString: data.audioContent?.audioHexString,
      audioDuration: data.audioContent?.audioDuration,
      audioId: data.audioContent?.audioId,
    };
  }
}
