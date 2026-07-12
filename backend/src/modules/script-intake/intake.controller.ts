import { Controller, Post, Body, UseGuards } from '@nestjs/common';
import { IntakeService } from './intake.service';
import { AnalyzeIntakeDto } from './intake.types';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

@UseGuards(OptionalJwtGuard)
@Controller('api/intake')
export class IntakeController {
  constructor(private readonly intake: IntakeService) {}

  /**
   * 让编剧老赵对用户输入做初步分析
   * 返回内容形态推断 + 剧作第一印象 + 风险提醒
   */
  @Post('analyze')
  async analyze(@Body() dto: AnalyzeIntakeDto) {
    return this.intake.analyze(dto.input, {
      previousAnalysis: dto.previousAnalysis,
      userAnswers: dto.userAnswers,
    });
  }
}
