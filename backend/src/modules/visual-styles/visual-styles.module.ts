import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { VisualStylesController } from './visual-styles.controller';
import { VisualStylesService } from './visual-styles.service';
import { VisualStylePreset } from '../../entities/visual-style-preset.entity';
import { AiApiModule } from '../ai-api/ai-api.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([VisualStylePreset]),
    AiApiModule,
    AuthModule,
  ],
  controllers: [VisualStylesController],
  providers: [VisualStylesService],
  exports: [VisualStylesService],
})
export class VisualStylesModule {}
