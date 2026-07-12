import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Project, StoryBible } from '../../entities';
import { AiApiModule } from '../ai-api/ai-api.module';
import { ScreenwriterAgent } from './screenwriter.agent';
import { StoryBibleService } from './story-bible.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Project, StoryBible]),
    AiApiModule,
  ],
  providers: [ScreenwriterAgent, StoryBibleService],
  exports: [ScreenwriterAgent, StoryBibleService],
})
export class ScreenwriterAgentModule {}
