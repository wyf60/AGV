import { IsString, IsOptional, IsNumber, IsEnum, IsObject, IsArray, IsIn } from 'class-validator';
import { AspectRatio } from '../../entities';
import type { ContentDefinition } from '../content-definition/content-definition.types';

export class CreateProjectDto {
  @IsString()
  name: string;

  // ─── 平台化字段（推荐用法） ─────────────────────────────────
  // 用户对要创作内容的自由文本描述。强烈建议前端在新建项目时让用户填这个
  @IsOptional()
  @IsString()
  rawUserDescription?: string;

  // 结构化的内容定义。前端可以全空让 AI 推断，也可以填部分字段
  @IsOptional()
  @IsObject()
  contentDef?: ContentDefinition;

  // ─── 旧字段（向后兼容，老前端仍在用） ───────────────────────
  // 这些字段如果填了，会被自动合并到 contentDef 中
  @IsOptional()
  @IsString()
  visualStyle?: string;

  @IsOptional()
  @IsEnum(AspectRatio)
  aspectRatio?: AspectRatio;

  @IsOptional()
  @IsString()
  episodeDuration?: string;

  @IsOptional()
  @IsNumber()
  episodeCount?: number;

  @IsOptional()
  @IsString()
  userPrompt?: string;

  @IsOptional()
  @IsString()
  scriptEngine?: string;

  // 编剧老赵的初步分析存档（来自 /api/intake/analyze 的响应）
  @IsOptional()
  @IsObject()
  intakeAnalysis?: Record<string, any>;
}

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  visualStyle?: string;

  @IsOptional()
  @IsEnum(AspectRatio)
  aspectRatio?: AspectRatio;

  @IsOptional()
  @IsNumber()
  currentStep?: number;

  @IsOptional()
  @IsString()
  originalScript?: string;

  // 平台化字段允许独立更新
  @IsOptional()
  @IsString()
  rawUserDescription?: string;

  @IsOptional()
  @IsObject()
  contentDef?: ContentDefinition;

  // 老赵的分析存档允许独立更新（用于"重新分析"场景）
  @IsOptional()
  @IsObject()
  intakeAnalysis?: Record<string, any>;

  @IsOptional()
  @IsIn(['separate', 'sheet'])
  charImageMode?: 'separate' | 'sheet';
}
