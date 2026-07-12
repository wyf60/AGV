import type { ContentDefinition } from '../content-definition/content-definition.types';

/**
 * IntakeAnalysis —— 编剧老赵对用户输入素材的初步分析
 *
 * 这是用户上传/输入素材后，编剧老赵给出的"第一印象"。
 * 既包含他对内容形态的判断（contentDef），也包含他作为专业编剧的剧作分析。
 *
 * 用户看到这份分析后可以：
 * 1. 确认 contentDef（或修改）
 * 2. 听取老赵的剧作建议
 * 3. 决定是否进入下一阶段（生成完整 Story Bible）
 */
export interface IntakeAnalysis {
  /** 老赵自动推断的内容形态。可能字段不全（说明用户没说清楚），前端应展示并允许补全 */
  inferredContentDef: Partial<ContentDefinition>;

  /** 老赵对故事的第一印象 */
  firstImpression: {
    /** 主角速写（如 "林小满，25岁普通公司职员，乐观但缺乏自信"） */
    protagonist: string;

    /** 核心冲突一句话（如 "误入老板专属电梯，被迫卷入豪门权斗"） */
    coreConflict: string;

    /** 类型/调性判断（如 "都市甜宠 + 轻喜剧"） */
    genreAndTone: string;

    /** 推荐的叙事节奏（自由文本，如 "前 3 集需要极快，第 5 集开始放缓做铺垫"） */
    paceSuggestion: string;
  };

  /** 老赵的专业提醒（潜在风险/建议）。每条都是他作为 30 年老编剧的真实意见 */
  warnings: Array<{
    severity: 'low' | 'medium' | 'high';
    title: string;
    detail: string;
  }>;

  /** 用户输入中缺失但老赵希望知道的关键信息（用来引导用户补全） */
  missingInfo: string[];

  /** 老赵对"接下来该做什么"的建议（如 "我建议先把第二男主的动机理清楚，再开始细写"） */
  nextStepSuggestion: string;
}

import { IsString, MinLength, IsOptional, IsObject, IsArray } from 'class-validator';

export class AnalyzeIntakeDto {
  /** 用户输入：可以是完整剧本，也可以是粗糙的想法描述 */
  @IsString()
  @MinLength(1, { message: '输入内容不能为空' })
  input: string;

  /** 复评模式：上一次分析的存档（让老赵感知到这是迭代而非首评） */
  @IsOptional()
  @IsObject()
  previousAnalysis?: Partial<IntakeAnalysis>;

  /** 复评模式：用户对上一次 missingInfo 的回答（按问题文本配对，[{ question, answer }]） */
  @IsOptional()
  @IsArray()
  userAnswers?: Array<{ question: string; answer: string }>;
}
