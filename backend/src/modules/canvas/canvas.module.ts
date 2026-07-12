import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CanvasProject } from '../../entities/canvas-project.entity';
import { CanvasFolder } from '../../entities/canvas-folder.entity';
import { GenerationHistory } from '../../entities/generation-history.entity';
import { CanvasController } from './canvas.controller';
import { CanvasService } from './canvas.service';
import { GenerationController } from './generation.controller';
import { GenerationService } from './generation.service';
import { AiApiModule } from '../ai-api/ai-api.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([CanvasProject, CanvasFolder, GenerationHistory]),
    AiApiModule,
  ],
  controllers: [CanvasController, GenerationController],
  providers: [CanvasService, GenerationService],
  exports: [CanvasService, GenerationService],
})
export class CanvasModule {}
