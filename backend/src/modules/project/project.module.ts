import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProjectController } from './project.controller';
import { ProjectService } from './project.service';
import { ContentDefinitionModule } from '../content-definition/content-definition.module';
import { AIPipelineModule } from '../ai-pipeline/ai-pipeline.module';
import { AuthModule } from '../auth/auth.module';
import {
  Project,
  Character,
  CharacterAppearance,
  Scene,
  Location,
  SceneAsset,
  Prop,
  PropAsset,
  Episode,
  StoryboardShot,
  VisualStylePreset,
} from '../../entities';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Project,
      Character,
      CharacterAppearance,
      Scene,
      Location,
      SceneAsset,
      Prop,
      PropAsset,
      Episode,
      StoryboardShot,
      VisualStylePreset,
    ]),
    ContentDefinitionModule,
    AuthModule,
    forwardRef(() => AIPipelineModule),
  ],
  controllers: [ProjectController],
  providers: [ProjectService],
  exports: [ProjectService],
})
export class ProjectModule {}
