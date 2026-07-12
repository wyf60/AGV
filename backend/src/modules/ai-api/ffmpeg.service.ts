import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

const execAsync = promisify(exec);

export interface CompositionInput {
  videoSegments: { path: string; duration: number }[];
  dialogueTrack?: string;
  narrationTrack?: string;
  bgmTrack?: string;
  soundEffects?: { path: string; startTime: number }[];
  subtitles?: { text: string; startTime: number; endTime: number }[];
  outputPath: string;
}

export interface AudioMixInput {
  dialoguePath?: string;
  narrationPath?: string;
  bgmPath?: string;
  soundEffectPaths?: { path: string; startTime: number }[];
  dialogueVolume?: number;
  bgmVolume?: number;
  sfxVolume?: number;
  outputPath: string;
}

@Injectable()
export class FfmpegService {
  private readonly logger = new Logger(FfmpegService.name);
  private readonly ffmpegPath: string;
  private readonly tempDir: string;

  constructor(private config: ConfigService) {
    this.ffmpegPath = config.get('FFMPEG_PATH', 'ffmpeg');
    this.tempDir = config.get('FFMPEG_TEMP_DIR', path.join(os.tmpdir(), 'aichuangzuo-ffmpeg'));
    this.ensureTempDir();
  }

  private async ensureTempDir() {
    try {
      await fs.mkdir(this.tempDir, { recursive: true });
    } catch {}
  }

  async concatVideos(videoPaths: string[], outputPath: string): Promise<string> {
    const listFile = path.join(this.tempDir, `concat_${Date.now()}.txt`);
    const content = videoPaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n');
    await fs.writeFile(listFile, content);

    try {
      const cmd = `${this.ffmpegPath} -y -f concat -safe 0 -i "${listFile}" -c copy "${outputPath}"`;
      this.logger.debug(`Running: ${cmd}`);
      await execAsync(cmd, { timeout: 120_000 });
      return outputPath;
    } finally {
      await fs.unlink(listFile).catch(() => {});
    }
  }

  async mixAudio(input: AudioMixInput): Promise<string> {
    const {
      dialoguePath,
      narrationPath,
      bgmPath,
      soundEffectPaths = [],
      dialogueVolume = 1.0,
      bgmVolume = 0.3,
      sfxVolume = 0.6,
      outputPath,
    } = input;

    const inputs: string[] = [];
    const filters: string[] = [];
    let streamIdx = 0;

    if (dialoguePath) {
      inputs.push(`-i "${dialoguePath}"`);
      filters.push(`[${streamIdx}]volume=${dialogueVolume}[dialogue]`);
      streamIdx++;
    }

    if (narrationPath) {
      inputs.push(`-i "${narrationPath}"`);
      filters.push(`[${streamIdx}]volume=${dialogueVolume}[narration]`);
      streamIdx++;
    }

    if (bgmPath) {
      inputs.push(`-i "${bgmPath}"`);
      filters.push(`[${streamIdx}]volume=${bgmVolume}[bgm]`);
      streamIdx++;
    }

    for (let i = 0; i < soundEffectPaths.length; i++) {
      const sfx = soundEffectPaths[i];
      inputs.push(`-i "${sfx.path}"`);
      filters.push(
        `[${streamIdx}]volume=${sfxVolume},adelay=${Math.floor(sfx.startTime * 1000)}|${Math.floor(sfx.startTime * 1000)}[sfx${i}]`,
      );
      streamIdx++;
    }

    if (streamIdx === 0) throw new Error('No audio inputs provided');

    const mixStreams: string[] = [];
    if (dialoguePath) mixStreams.push('[dialogue]');
    if (narrationPath) mixStreams.push('[narration]');
    if (bgmPath) mixStreams.push('[bgm]');
    for (let i = 0; i < soundEffectPaths.length; i++) {
      mixStreams.push(`[sfx${i}]`);
    }

    filters.push(`${mixStreams.join('')}amix=inputs=${mixStreams.length}:duration=longest[out]`);

    const filterComplex = filters.join(';');
    const cmd = `${this.ffmpegPath} -y ${inputs.join(' ')} -filter_complex "${filterComplex}" -map "[out]" -c:a aac -b:a 192k "${outputPath}"`;
    this.logger.debug(`Running audio mix: ${cmd}`);
    await execAsync(cmd, { timeout: 60_000 });
    return outputPath;
  }

  async addAudioToVideo(
    videoPath: string,
    audioPath: string,
    outputPath: string,
    options: { replaceAudio?: boolean } = {},
  ): Promise<string> {
    const { replaceAudio = true } = options;
    const audioOption = replaceAudio
      ? '-map 0:v -map 1:a -c:v copy -c:a aac -shortest'
      : '-c:v copy -c:a aac -filter_complex "[0:a][1:a]amix=inputs=2:duration=longest" -shortest';

    const cmd = `${this.ffmpegPath} -y -i "${videoPath}" -i "${audioPath}" ${audioOption} "${outputPath}"`;
    this.logger.debug(`Running: ${cmd}`);
    await execAsync(cmd, { timeout: 60_000 });
    return outputPath;
  }

  async burnSubtitles(
    videoPath: string,
    subtitles: { text: string; startTime: number; endTime: number }[],
    outputPath: string,
    style: { fontSize?: number; fontColor?: string; borderStyle?: number } = {},
  ): Promise<string> {
    const { fontSize = 24, fontColor = '&Hffffff', borderStyle = 1 } = style;
    const assFile = path.join(this.tempDir, `subs_${Date.now()}.ass`);
    const assContent = this.generateAss(subtitles, { fontSize, fontColor, borderStyle });
    await fs.writeFile(assFile, assContent, 'utf-8');

    try {
      const escapedAss = assFile.replace(/\\/g, '/').replace(/:/g, '\\:');
      const cmd = `${this.ffmpegPath} -y -i "${videoPath}" -vf "ass=${escapedAss}" -c:a copy "${outputPath}"`;
      this.logger.debug(`Running: ${cmd}`);
      await execAsync(cmd, { timeout: 120_000 });
      return outputPath;
    } finally {
      await fs.unlink(assFile).catch(() => {});
    }
  }

  async composeEpisode(input: CompositionInput): Promise<string> {
    const { videoSegments, dialogueTrack, narrationTrack, bgmTrack, soundEffects, subtitles, outputPath } = input;

    const concatVideo = path.join(this.tempDir, `video_${Date.now()}.mp4`);
    await this.concatVideos(
      videoSegments.map((s) => s.path),
      concatVideo,
    );

    let currentOutput = concatVideo;

    if (dialogueTrack || narrationTrack || bgmTrack || soundEffects?.length) {
      const mixedAudio = path.join(this.tempDir, `audio_${Date.now()}.aac`);
      await this.mixAudio({
        dialoguePath: dialogueTrack,
        narrationPath: narrationTrack,
        bgmPath: bgmTrack,
        soundEffectPaths: soundEffects,
        outputPath: mixedAudio,
      });

      const withAudio = path.join(this.tempDir, `combined_${Date.now()}.mp4`);
      await this.addAudioToVideo(currentOutput, mixedAudio, withAudio);
      await fs.unlink(currentOutput).catch(() => {});
      currentOutput = withAudio;
    }

    if (subtitles?.length) {
      const finalOutput = outputPath;
      await this.burnSubtitles(currentOutput, subtitles, finalOutput);
      await fs.unlink(currentOutput).catch(() => {});
      return finalOutput;
    }

    await fs.rename(currentOutput, outputPath);
    return outputPath;
  }

  async getMediaDuration(filePath: string): Promise<number> {
    const cmd = `${this.ffmpegPath.replace('ffmpeg', 'ffprobe')} -v error -show_entries format=duration -of csv=p=0 "${filePath}"`;
    const { stdout } = await execAsync(cmd, { timeout: 10_000 });
    return parseFloat(stdout.trim());
  }

  private generateAss(
    subtitles: { text: string; startTime: number; endTime: number }[],
    style: { fontSize: number; fontColor: string; borderStyle: number },
  ): string {
    const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Microsoft YaHei,${style.fontSize},${style.fontColor},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,${style.borderStyle},2,1,2,20,20,60,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
    const events = subtitles.map((sub) => {
      const start = this.formatAssTime(sub.startTime);
      const end = this.formatAssTime(sub.endTime);
      return `Dialogue: 0,${start},${end},Default,,0,0,0,,${sub.text}`;
    });

    return header + events.join('\n');
  }

  private formatAssTime(seconds: number): string {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    const cs = Math.floor((seconds % 1) * 100);
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }
}
