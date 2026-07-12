import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Character,
  CharacterAppearance,
  Scene,
  SceneAsset,
  Prop,
  PropAsset,
  Project,
  StoryBible,
  Episode,
  ArtDeliverable,
} from '../../entities';
import { AiApiModule } from '../ai-api/ai-api.module';
import { VisualDirectorService } from './visual-director.service';
import { VisualDirectorController } from './visual-director.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Project,
      StoryBible,
      Character,
      CharacterAppearance,
      Scene,
      SceneAsset,
      Prop,
      PropAsset,
      Episode,
      ArtDeliverable,
    ]),
    AiApiModule,
  ],
  controllers: [VisualDirectorController],
  providers: [VisualDirectorService],
  exports: [VisualDirectorService],
})
export class VisualDirectorModule {}
