import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { FileModule } from '../file/file.module';
import { SettingsModule } from '../settings/settings.module';
import { ModaiService } from './modai.service';
import { LlmService } from './llm.service';
import { ModelPlatformService } from './model-platform.service';
import { ModaiImageService } from './modai-image.service';
import { ModaiVideoEditService } from './modai-video-edit.service';
import { IopaintService } from './iopaint.service';
import { FfmpegService } from './ffmpeg.service';
import { SpeechService } from './speech.service';
import { ApemanTtsService } from './apeman-tts.service';
import { IndexttsService } from './indextts.service';
import { SpeechController } from './speech.controller';
import { ModelController } from './model.controller';

@Module({
  imports: [ConfigModule, FileModule, SettingsModule],
  controllers: [SpeechController, ModelController],
  providers: [ModaiService, LlmService, ModelPlatformService, ModaiImageService, ModaiVideoEditService, IopaintService, FfmpegService, SpeechService, ApemanTtsService, IndexttsService],
  exports: [ModaiService, LlmService, ModelPlatformService, ModaiImageService, ModaiVideoEditService, IopaintService, FfmpegService, SpeechService, ApemanTtsService, IndexttsService],
})
export class AiApiModule {}
