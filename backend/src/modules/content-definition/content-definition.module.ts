import { Module } from '@nestjs/common';
import { ComplexityEvaluator } from './complexity-evaluator';

/**
 * ContentDefinitionModule —— 内容定义与复杂度评估
 *
 * 暂时只导出 ComplexityEvaluator，未来会承载：
 * - 自由文本 → ContentDefinition 的 AI 解析器
 * - ContentDefinition 校验与归一化器
 */
@Module({
  providers: [ComplexityEvaluator],
  exports: [ComplexityEvaluator],
})
export class ContentDefinitionModule {}
