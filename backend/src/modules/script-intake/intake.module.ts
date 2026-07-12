import { Module } from '@nestjs/common';
import { IntakeController } from './intake.controller';
import { IntakeService } from './intake.service';
import { AiApiModule } from '../ai-api/ai-api.module';
import { ContentDefinitionModule } from '../content-definition/content-definition.module';

/**
 * ScriptIntakeModule —— 用户素材"入闸"模块
 *
 * 职责：用户上传/输入任何形态的素材后，让编剧老赵给出初步分析，
 * 输出推断出的 ContentDefinition + 剧作首次评估。
 * 这是后续 Story Bible 生成的前置环节。
 */
@Module({
  imports: [AiApiModule, ContentDefinitionModule],
  controllers: [IntakeController],
  providers: [IntakeService],
  exports: [IntakeService],
})
export class ScriptIntakeModule {}
