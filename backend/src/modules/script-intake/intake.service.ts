import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { LlmService } from '../ai-api/llm.service';
import { ComplexityEvaluator } from '../content-definition/complexity-evaluator';
import { IntakeAnalysis } from './intake.types';
import type { ContentDefinition } from '../content-definition/content-definition.types';

export interface AnalyzeOptions {
  previousAnalysis?: Partial<IntakeAnalysis>;
  userAnswers?: Array<{ question: string; answer: string }>;
}

/**
 * IntakeService —— 编剧老赵的"初步分析"服务
 *
 * 输入：用户的自由文本（粗糙想法 / 大纲 / 完整剧本）
 * 输出：老赵的第一印象 + 推断出的内容形态参数
 *
 * 这是"打通剧本环节"的第一道闸口：让 AI 在用户最早阶段就用专业视角理解用户的意图，
 * 并把自由文本翻译成结构化的 ContentDefinition，为后续 Story Bible 生成铺路。
 */
@Injectable()
export class IntakeService {
  private readonly logger = new Logger(IntakeService.name);

  constructor(
    private readonly llm: LlmService,
    private readonly complexity: ComplexityEvaluator,
  ) {}

  async analyze(input: string, options?: AnalyzeOptions): Promise<IntakeAnalysis & { complexityScore: number }> {
    const trimmed = (input || '').trim();
    if (!trimmed) {
      throw new BadRequestException('输入内容不能为空');
    }

    const truncated = trimmed.length > 8000 ? trimmed.slice(0, 8000) + '\n\n[...用户输入过长，已截取前 8000 字符]' : trimmed;

    const isRevision = !!(options?.previousAnalysis && options?.userAnswers && options.userAnswers.length > 0);
    const userMessage = isRevision
      ? this.buildRevisionPrompt(truncated, options!.previousAnalysis!, options!.userAnswers!)
      : this.buildAnalysisPrompt(truncated);

    this.logger.log(`[Intake] ${isRevision ? 'Re-analyzing' : 'Analyzing'} user input (${trimmed.length} chars)`);

    // 直接走 chat 拿原文，自己做更稳健的 JSON 提取
    // 不用 chatJson 是因为它的 extractJson 会被字段里的内嵌数组（如 genres）干扰
    let raw: any;
    try {
      const response = await this.llm.chat('screenwriter', [
        { role: 'user', content: userMessage },
      ], {
        temperature: 0.4,
        // 使用用户在前端选择的模型（activeModelId）
      });

      const jsonStr = this.extractTopLevelObject(response);
      raw = JSON.parse(jsonStr);
    } catch (err: any) {
      // LLM 完全没返回合法 JSON——降级为一个友好响应，让前端能渲染而不是 500
      this.logger.warn(`[Intake] LLM JSON failed, returning degraded response: ${err.message}`);
      const degraded: IntakeAnalysis = {
        inferredContentDef: {},
        firstImpression: {
          protagonist: '',
          coreConflict: '',
          genreAndTone: '',
          paceSuggestion: '',
        },
        warnings: [{
          severity: 'medium',
          title: '老赵这次没看明白',
          detail: 'AI 这次的分析输出格式出了点问题。可以再点一次「让老赵先看看」试试，或者把素材描述得更详细一些。',
        }],
        missingInfo: [],
        nextStepSuggestion: '建议再试一次，或者把你的故事描述写得更详细些（主角是谁、要做什么、遇到什么阻碍）。',
      };
      return { ...degraded, complexityScore: 0 };
    }

    const cleaned = this.normalize(raw);
    const profile = this.complexity.evaluate(cleaned.inferredContentDef as ContentDefinition);

    this.logger.log(`[Intake] Done. complexityScore=${profile.score}, warnings=${cleaned.warnings.length}`);

    return { ...cleaned, complexityScore: profile.score };
  }

  // 构建给老赵的提示词。注意：老赵的人格已经在 system prompt 里了，这里只下达具体任务
  // schema 完全扁平（无嵌套），LLM 不会错字段层级；service 层负责重组成业务结构
  private buildAnalysisPrompt(input: string): string {
    return `用户提交了下面这段素材，请你作为编剧老赵给出"初步分析"。

═══ 用户素材 ═══
${input}
═══════════════

【任务】严格按下面示例 JSON 输出（字段名、顺序、数据类型完全一致；只替换值）。
所有字段都在最外层，没有嵌套对象。15 个字段一个都不能漏。

\`\`\`json
{
  "duration_sec": 1200,
  "episode_count": 10,
  "episode_duration_sec": 120,
  "aspect_ratio": "9:16",
  "pace": "fast",
  "structure": "serial",
  "tone": "甜宠轻松",
  "genres": ["都市", "甜宠"],
  "protagonist": "示例：林小满，25岁普通公司职员，乐观但缺乏自信",
  "core_conflict": "示例：误入老板专属电梯，被迫卷入豪门权斗",
  "genre_and_tone": "示例：都市甜宠 + 轻喜剧",
  "pace_suggestion": "示例：前 3 集需要极快抓人...",
  "warnings": [
    { "severity": "high", "title": "套路化人设", "detail": "示例：CEO+灰姑娘的设定..." }
  ],
  "missing_info": ["示例：男主的核心驱动力是什么？"],
  "next_step": "示例：建议先把男主的内驱力理清楚再进入正式创作。"
}
\`\`\`

【字段值取值范围】
- duration_sec / episode_count / episode_duration_sec：数字或 null
- aspect_ratio：只能是 "9:16" / "16:9" / "4:3" / "21:9" / null
- pace：只能是 "ultra_fast" / "fast" / "medium" / "slow" / "epic" / null
- structure：只能是 "standalone" / "serial" / "anthology" / null
- tone / protagonist / core_conflict / genre_and_tone / pace_suggestion / next_step：中文字符串
- genres / missing_info：字符串数组（允许 []）
- warnings：对象数组（允许 []），每个对象必须有 severity / title / detail 三个字段
- warnings[].severity：只能是 "high" / "medium" / "low"

【内容要求】
- 你是编剧老赵，所有判断都要带你的专业视角和性格（直率、有洁癖、反感套路）
- 推断时务实：用户没明确写的字段给 null，不要瞎猜
- warnings 必须诚实：烂俗套路、人物动机问题、节奏隐患都要直接指出，不要客套
- 如果用户输入太短/太模糊，warnings 里说明，missing_info 详细列出你需要的信息
- 不要复述用户的输入，只输出你的分析`;
  }

  // 复评模式：用户回答了上一次的 missingInfo，老赵基于补充信息再看一遍
  private buildRevisionPrompt(
    input: string,
    prev: Partial<IntakeAnalysis>,
    answers: Array<{ question: string; answer: string }>,
  ): string {
    const prevWarnings = (prev.warnings || []).map((w) => `  - [${w.severity}] ${w.title}：${w.detail}`).join('\n') || '  （无）';
    const prevImpression = prev.firstImpression
      ? `主角：${prev.firstImpression.protagonist || '（无）'}\n  核心冲突：${prev.firstImpression.coreConflict || '（无）'}\n  调性：${prev.firstImpression.genreAndTone || '（无）'}`
      : '（无）';
    const answersBlock = answers
      .filter((a) => a.answer && a.answer.trim())
      .map((a, i) => `Q${i + 1}: ${a.question}\nA${i + 1}: ${a.answer.trim()}`)
      .join('\n\n');

    return `这是用户对你之前问题的回答。请你（编剧老赵）基于这些新信息重新分析整个项目。

═══ 用户原始素材 ═══
${input}
═══════════════════

═══ 你上次的判断 ═══
${prevImpression}

提醒：
${prevWarnings}
═══════════════════

═══ 用户对你提问的回答 ═══
${answersBlock}
═══════════════════

请重新输出一份完整的初步分析。要点：
- 基于用户的回答更新你的判断（哪些之前看不清的现在清楚了？哪些新疑问浮现了？）
- 如果之前的某条 warning 已被回答化解，可以删掉或降级；如果回答暴露了新风险，加新 warning
- missing_info 只列**新发现的、还没问过的**问题，不要重复已答过的
- next_step 要比上次更具体，因为信息更充分了

严格按之前同样的扁平 JSON 输出（15 个字段，无嵌套，字段名一致）：

\`\`\`json
{
  "duration_sec": null,
  "episode_count": null,
  "episode_duration_sec": null,
  "aspect_ratio": null,
  "pace": null,
  "structure": null,
  "tone": null,
  "genres": [],
  "protagonist": "",
  "core_conflict": "",
  "genre_and_tone": "",
  "pace_suggestion": "",
  "warnings": [{"severity":"high","title":"","detail":""}],
  "missing_info": [],
  "next_step": ""
}
\`\`\`

【字段值取值范围】同上次。不要解释、不要 markdown、只输出 JSON。`;
  }

  // 把 LLM 返回的扁平 schema 重组成业务结构
  // 兜底：保证字段存在、类型正确，未知值统统归 null
  private normalize(raw: any): IntakeAnalysis {
    const r = raw || {};
    return {
      inferredContentDef: {
        totalDurationSec: this.numOrNull(r.duration_sec),
        episodeCount: this.numOrNull(r.episode_count),
        avgEpisodeDurationSec: this.numOrNull(r.episode_duration_sec),
        aspectRatio: typeof r.aspect_ratio === 'string' ? (r.aspect_ratio as any) : null,
        narrativePace: typeof r.pace === 'string' ? (r.pace as any) : null,
        episodeStructure: typeof r.structure === 'string' ? (r.structure as any) : null,
        tone: typeof r.tone === 'string' ? r.tone : null,
        genres: Array.isArray(r.genres) ? r.genres.filter((s: any) => typeof s === 'string') : null,
      },
      firstImpression: {
        protagonist: String(r.protagonist || ''),
        coreConflict: String(r.core_conflict || ''),
        genreAndTone: String(r.genre_and_tone || ''),
        paceSuggestion: String(r.pace_suggestion || ''),
      },
      warnings: Array.isArray(r.warnings)
        ? r.warnings
            .filter((w: any) => w && (w.title || w.detail))
            .map((w: any) => ({
              severity: ['high', 'medium', 'low'].includes(w.severity) ? w.severity : 'medium',
              title: String(w.title || ''),
              detail: String(w.detail || ''),
            }))
        : [],
      missingInfo: Array.isArray(r.missing_info)
        ? r.missing_info.filter((s: any) => typeof s === 'string' && s.trim())
        : [],
      nextStepSuggestion: String(r.next_step || ''),
    };
  }

  private numOrNull(v: any): number | null {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) return v;
    return null;
  }

  /**
   * 从 LLM 原文中精确提取最外层 JSON 对象
   * 用括号配对算法，避免被字段内的内嵌数组/对象干扰
   * 优先级：```json ``` 代码块 > 第一个完整的 { ... }
   */
  private extractTopLevelObject(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();

    const start = text.indexOf('{');
    if (start === -1) throw new Error('No JSON object found in LLM response');

    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    throw new Error('Unmatched braces in LLM response');
  }
}
