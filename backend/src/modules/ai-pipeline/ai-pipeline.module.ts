import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AIPipelineController } from './ai-pipeline.controller';
import { AIPipelineService } from './ai-pipeline.service';
import { AgentActionDispatcher } from './agent-dispatcher.service';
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
  ChatMessage,
  StoryBible,
  VisualStylePreset,
  PendingAction,
} from '../../entities';
import { ProjectModule } from '../project/project.module';
import { WsModule } from '../ws/ws.module';
import { AiApiModule } from '../ai-api/ai-api.module';
import { FileModule } from '../file/file.module';
import { AuthModule } from '../auth/auth.module';
import { ScreenwriterAgentModule } from '../screenwriter-agent/screenwriter-agent.module';
import { AssetsModule } from '../assets/assets.module';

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
      ChatMessage,
      StoryBible,
      VisualStylePreset,
      PendingAction,
    ]),
    forwardRef(() => ProjectModule),
    WsModule,
    AiApiModule,
    FileModule,
    AuthModule,
    ScreenwriterAgentModule,
    AssetsModule,
  ],
  controllers: [AIPipelineController],
  providers: [AIPipelineService, AgentActionDispatcher],
  exports: [AIPipelineService, AgentActionDispatcher],
})
export class AIPipelineModule {}
