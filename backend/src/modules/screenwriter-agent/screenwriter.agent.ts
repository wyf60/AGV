import { Injectable, Logger } from '@nestjs/common';
import { LlmService } from '../ai-api/llm.service';
import type {
  BibleGenerationInput,
  DraftedBible,
  OutlineGenerationInput,
  EpisodeWritingInput,
  SelfReviewResult,
  LoadedBible,
  ParsedEpisode,
  ParsedScene,
  ParsedBlock,
  ParsedBlockType,
} from './screenwriter.types';
import type {
  Worldview,
  CharacterBio,
  Relationship,
  EpisodeOutline,
  ActStructure,
} from '../../entities/story-bible.entity';

/** 统一剧本格式规范——所有生成/修改/解析 prompt 共用 */
export const SCRIPT_FORMAT_GUIDE = `
═══ 剧本格式规范 ═══

═ 编号体系 ═
[S01] 场景名 · 时间 · 内/外    — 场景头，[S编号] 为场景序号
[S01-C01] 动作/画面描述         — 场景内镜头/动作编号，[S场景号-C镜头号]
[S01-C02] 【镜头】镜头指令      — 镜头指令也带编号
- 编号必须连续递增，新场景从 C01 重新计数
- 修改剧本时必须保留编号格式，增删场景/镜头后按顺序重编号

═ 内容格式 ═
[S01] 场景名 · 时间 · 内/外  — 场景头，含时间（日/夜/晨/暮/黄昏）和空间（内/外）
  环境：……                    — 紧跟场景头，1-2句视觉环境描写（光线/天气/空间布局/关键物件/氛围色调）
角色名：对话内容              — 对话
角色名（情绪/语气）：对话     — 带情绪的对话，如 老王（苦笑）：算了吧。
[S01-C01] 动作/表情描述       — 角色动作、表情变化、肢体语言，必须具体可视化
  ✓ [S01-C01] 老王皱眉，右手无意识地攥紧了衣角。
  ✗ [S01-C01] 老王很紧张。
（角色名心想：内容）          — 内心独白
[S01-C02] 【镜头】描述        — 镜头指令：景别+运动+角度
♪ 音效/音乐提示               — 环境音或配乐，如 ♪ 远处传来狗吠，夜风呼过窗缝

═══ 写作品质要求 ═══

1. 每个新场景开头必须有「环境：」描写（1-2句），交代视觉空间和氛围
2. 对话前后必须有角色的微表情或动作过渡——不能光秃秃地对话
3. 关键情绪转折处标注【镜头】（特写手部/面部、推拉景别变化等）
4. 场景转换时可加 ♪ 音效/音乐过渡提示
5. 动作描写用"可视化动词"：不写"他很生气"，写"他猛地拍桌，茶杯弹起半寸"
6. 对话要带情绪标注——角色名后括号写情绪/语气，如 老王（咬牙）：你再说一遍。
7. 写的是剧本不是小说——所有描写服务于"镜头能拍到什么"
8. 所有动作和镜头指令必须带 [S场景号-C镜头号] 编号
`.trim();

/**
 * ScreenwriterAgent —— 编剧老赵的后端真身
 *
 * 这不是一个"调 LLM 的工具"，而是"老赵"这个 Agent 的具体行为集合。
 * 每个方法做一件老赵会做的事，每件事都带：
 *   - 老赵的人格 prompt（来自 LlmService.getSystemPrompt('screenwriter')）
 *   - 项目的完整上下文（intakeAnalysis / contentDef / bible / outline）
 *   - 稳健的 JSON 解析（不依赖 chatJson 的扁平 schema）
 *   - 兜底逻辑（LLM 失败时返回合理的最小结构）
 *
 * 老赵的能力清单：
 *   1. draftStoryBible      —— 起草整本创作圣经
 *   2. draftFullOutline     —— 基于 Bible 写整剧大纲
 *   3. writeEpisode         —— 基于 Bible+大纲扩写单集剧本
 *   4. selfReviewEpisode    —— 老赵自己检查这集写得好不好
 *   5. parseScript          —— 把用户上传的剧本做"语义级结构化提取"
 */
@Injectable()
export class ScreenwriterAgent {
  private readonly logger = new Logger(ScreenwriterAgent.name);

  constructor(private readonly llm: LlmService) {}

  // ═══════════════════════════════════════════════════════════
  //  Public API
  // ═══════════════════════════════════════════════════════════

  /**
   * 老赵起草整本 Story Bible。
   *
   * 这是整个剧本环节最重要的一步——一旦 Bible 立住，后续每一集都按它写，
   * 人物不会漂、设定不会乱、调性不会偏。
   */
  async draftStoryBible(input: BibleGenerationInput): Promise<DraftedBible> {
    const prompt = this.buildBiblePrompt(input);
    const def = input.contentDef || {};
    const epCount = def.episodeCount || 1;
    const epDurSec = def.avgEpisodeDurationSec || 60;

    // 根据项目规模动态计算：1集短片 ~2000 tokens，10集长剧 ~6000 tokens
    const baseTokens = 1500;
    const perEpisodeTokens = 300;
    const perMinuteTokens = 200;
    const totalMinutes = (epCount * epDurSec) / 60;
    const maxTokens = Math.min(8192, Math.max(2000, Math.ceil(
      baseTokens + epCount * perEpisodeTokens + totalMinutes * perMinuteTokens,
    )));

    this.logger.log(`[draftStoryBible] project=${input.projectName || '(unnamed)'}, eps=${epCount}, dur=${epDurSec}s, model=user-selected, maxTokens=${maxTokens}`);

    const raw = await this.llm.chat(
      'screenwriter',
      [{ role: 'user', content: prompt }],
      { temperature: 0.75, maxTokens },
    );

    const parsed = this.parseJsonSafely(raw);
    if (!parsed) {
      this.logger.warn(`[draftStoryBible] JSON parse failed, returning skeleton bible`);
      return this.buildSkeletonBible(input);
    }

    return this.normalizeBible(parsed, input);
  }

  /**
   * 老赵基于已写好的 Bible，规划整剧大纲（每集一段）。
   *
   * 集数较多时（>5）自动分批生成——每批用 deepseek-flash 快速完成，
   * 后批次会知道前批次写了什么，保证整剧的连续性。
   */
  async draftFullOutline(input: OutlineGenerationInput): Promise<EpisodeOutline[]> {
    const BATCH_SIZE = 5;
    this.logger.log(`[draftFullOutline] episodes=${input.episodeCount}`);

    if (input.episodeCount <= BATCH_SIZE) {
      return this.draftOutlineBatch(input, 1, input.episodeCount, []);
    }

    // 分批：1-5、6-10、...
    const all: EpisodeOutline[] = [];
    for (let from = 1; from <= input.episodeCount; from += BATCH_SIZE) {
      const to = Math.min(from + BATCH_SIZE - 1, input.episodeCount);
      this.logger.log(`[draftFullOutline] batch ${from}-${to}`);
      try {
        const batch = await this.draftOutlineBatch(input, from, to, all);
        all.push(...batch);
      } catch (err: any) {
        this.logger.warn(`[draftFullOutline] batch ${from}-${to} failed: ${err.message}, using skeleton for this batch`);
        for (let n = from; n <= to; n++) {
          all.push(this.skeletonEpisode(n));
        }
      }
    }
    return all;
  }

  /** 单批次大纲生成 */
  private async draftOutlineBatch(
    input: OutlineGenerationInput,
    fromEp: number,
    toEp: number,
    priorEpisodes: EpisodeOutline[],
  ): Promise<EpisodeOutline[]> {
    const prompt = this.buildOutlineBatchPrompt(input, fromEp, toEp, priorEpisodes);
    const batchSize = toEp - fromEp + 1;
    const maxTokens = Math.min(4096, Math.max(1500, batchSize * 600));
    const raw = await this.llm.chat(
      'screenwriter',
      [{ role: 'user', content: prompt }],
      { temperature: 0.7, maxTokens },
    );

    const parsed = this.parseJsonSafely(raw);
    if (!parsed) {
      this.logger.warn(`[draftOutlineBatch ${fromEp}-${toEp}] JSON parse failed`);
      const out: EpisodeOutline[] = [];
      for (let n = fromEp; n <= toEp; n++) out.push(this.skeletonEpisode(n));
      return out;
    }

    const arr = Array.isArray(parsed) ? parsed : Array.isArray((parsed as any).episodes) ? (parsed as any).episodes : [];
    return this.normalizeBatch(arr, fromEp, toEp);
  }

  /**
   * 老赵基于 Bible + 全剧大纲，扩写单集剧本。
   *
   * 输出是符合既有 scriptContent 规范的纯剧本文本：
   *   【场景 时间】
   *   角色名：对话
   *   △动作
   *   （角色心想：内容）
   */
  async writeEpisode(input: EpisodeWritingInput): Promise<string> {
    const prompt = this.buildEpisodePrompt(input);
    const targetWords = input.targetWordCount || 600;
    const maxTokens = Math.min(8192, Math.ceil(targetWords * 4 + 1500));

    this.logger.log(`[writeEpisode] ep=${input.episodeNumber}, targetWords=${targetWords}`);

    const text = await this.llm.chat(
      'screenwriter',
      [{ role: 'user', content: prompt }],
      { temperature: 0.8, maxTokens },
    );

    return this.stripExtraNotes(text);
  }

  /**
   * 1 集快速模式：一次 LLM 调用，直接输出带设定的完整剧本。
   * 跳过 Bible → Outline → 逐集扩写的三步串行，适用于短片/单集项目。
   */
  async writeFullScriptDirect(input: {
    projectName: string;
    rawSource: string;
    hasOriginalScript: boolean;
    intakeAnalysis: any;
    contentDef: any;
    targetWordCount?: number;
  }): Promise<{ script: string; bible: DraftedBible }> {
    const intake = input.intakeAnalysis || {};
    const def = input.contentDef || {};
    const firstImpr = intake.firstImpression || {};
    const inferredDef = intake.inferredContentDef || {};
    const targetWords = input.targetWordCount || 600;
    const maxTokens = Math.min(12288, Math.ceil(targetWords * 4 + 4000));

    this.logger.log(`[writeFullScriptDirect] project=${input.projectName}, targetWords=${targetWords}`);

    const sourceSection = input.hasOriginalScript
      ? `═══ 用户上传的原始剧本 ═══\n${truncate(input.rawSource, 6000)}\n═══════════════════════════════`
      : `═══ 用户的想法描述 ═══\n${truncate(input.rawSource, 4000)}\n══════════════════════════`;

    const prompt = `你是编剧老赵，一位顶级华语编剧。

═══ 项目背景 ═══
项目名：${input.projectName || '（未命名）'}
主角：${firstImpr.protagonist || '（未明）'}
核心冲突：${firstImpr.coreConflict || '（未明）'}
调性：${firstImpr.genreAndTone || '（未明）'}
时长规格：单集约 ${def.avgEpisodeDurationSec || inferredDef.avgEpisodeDurationSec || 60} 秒
画幅：${def.aspectRatio || inferredDef.aspectRatio || '9:16'}
═══════════════

${sourceSection}

你现在要一次性完成两件事：

【第一部分：创作圣经 JSON】
输出一个完整的创作圣经 JSON，格式如下（字段名一字不差）：
\`\`\`json
{
  "logline": "一句话剧情概要（30字内）",
  "worldview": {
    "time_and_space": "时代与地理",
    "world_rules": ["规则1"],
    "key_locations": [{"name": "地点名", "description": "描述"}],
    "social_context": ""
  },
  "tone": "情绪基调（80字内）",
  "themes": ["主题1"],
  "forbidden": ["禁止事项1"],
  "characters": [
    {
      "name": "角色名",
      "role": "protagonist|antagonist|supporting|mentor|love_interest|foil|extra",
      "logline": "一句话定位（20字内）",
      "exterior": "外貌（50字内）",
      "interior": "性格与欲望（80字内）",
      "backstory": "背景（80字内）",
      "arc": "变化弧线（60字内）",
      "signature_traits": ["特征1"]
    }
  ],
  "relationships": [
    {"char_a": "A", "char_b": "B", "nature": "关系", "dynamic": "张力", "evolution": "走向"}
  ],
  "act_structure": {
    "acts": [{"name": "第一幕", "episode_range": "1", "purpose": "功能"}]
  },
  "narrative_devices": ["叙事手法"],
  "author_note": "你对这个项目的理解（100字内）"
}
\`\`\`

【第二部分：完整剧本】
紧接在 JSON 之后，用 "===SCRIPT_START===" 标记分隔，然后输出完整剧本正文。

剧本格式要求：
- 场景：【场景名 时间】
- 对话：角色名：对话内容
- 动作：△动作描述
- 内心：（角色名心想：内容）
- 目标字数约 ${targetWords} 字
- 直接写剧本正文，不要标题行

输出格式：先输出 JSON，然后 "===SCRIPT_START==="，然后剧本正文。不要其他任何文字。`;

    const raw = await this.llm.chat(
      'screenwriter',
      [{ role: 'user', content: prompt }],
      { temperature: 0.75, maxTokens },
    );

    const splitMarker = '===SCRIPT_START===';
    const splitIdx = raw.indexOf(splitMarker);

    let bibleJson: any;
    let scriptText: string;

    if (splitIdx !== -1) {
      const jsonPart = raw.slice(0, splitIdx).trim();
      scriptText = raw.slice(splitIdx + splitMarker.length).trim();
      bibleJson = this.parseJsonSafely(jsonPart);
    } else {
      const jsonStr = this.extractJsonBalanced(raw);
      bibleJson = this.parseJsonSafely(jsonStr);
      const jsonEndIdx = raw.lastIndexOf('}');
      scriptText = jsonEndIdx !== -1 ? raw.slice(jsonEndIdx + 1).trim() : '';
    }

    if (!bibleJson) {
      this.logger.warn('[writeFullScriptDirect] Bible JSON parse failed, building skeleton');
      bibleJson = {};
    }

    const bible = this.normalizeBible(bibleJson, {
      rawSource: input.rawSource,
      hasOriginalScript: input.hasOriginalScript,
      intakeAnalysis: input.intakeAnalysis,
      contentDef: input.contentDef,
      projectName: input.projectName,
    });

    if (!scriptText || scriptText.length < 50) {
      this.logger.warn('[writeFullScriptDirect] Script too short, writing separately');
      scriptText = await this.llm.chat(
        'screenwriter',
        [{ role: 'user', content: `基于以下创作圣经，写一集完整剧本（约${targetWords}字）。\n\nLogline：${bible.logline}\n基调：${bible.tone}\n角色：${bible.characters.map(c => c.name).join('、')}\n\n格式：【场景名 时间】、角色名：对话、△动作、（心想：）\n直接输出剧本正文。` }],
        { temperature: 0.8, maxTokens: 8192 },
      );
      scriptText = this.stripExtraNotes(scriptText);
    }

    return { script: this.stripExtraNotes(scriptText), bible };
  }

  /**
   * 老赵自检某集是否符合 Bible。
   *
   * 用于：用户对当集不满意时的"二次审视"，或自动化的质量门控。
   */
  async selfReviewEpisode(
    bible: LoadedBible,
    outline: EpisodeOutline,
    episodeContent: string,
  ): Promise<SelfReviewResult> {
    const prompt = this.buildReviewPrompt(bible, outline, episodeContent);
    this.logger.log(`[selfReviewEpisode] ep=${outline.number}`);

    const raw = await this.llm.chat(
      'screenwriter',
      [{ role: 'user', content: prompt }],
      { temperature: 0.3, maxTokens: 2000 },
    );

    const parsed = this.parseJsonSafely(raw);
    if (!parsed) {
      return { score: 7, passed: true, issues: [], summary: '（自检失败，默认放行）' };
    }
    return this.normalizeReview(parsed);
  }

  // ═══════════════════════════════════════════════════════════
  //  Prompt builders —— 老赵真正的"创作意识"在这里
  // ═══════════════════════════════════════════════════════════

  private buildBiblePrompt(input: BibleGenerationInput): string {
    const intake = input.intakeAnalysis || {};
    const def = input.contentDef || {};
    const firstImpr = intake.firstImpression || {};
    const warnings: any[] = intake.warnings || [];
    const inferredDef = intake.inferredContentDef || {};

    const intakeContext = `
═══ 你之前对这个项目的判断（你自己写的） ═══
主角：${firstImpr.protagonist || '（未明）'}
核心冲突：${firstImpr.coreConflict || '（未明）'}
调性：${firstImpr.genreAndTone || '（未明）'}
节奏建议：${firstImpr.paceSuggestion || '（未明）'}

你当时提醒的隐患：
${warnings.length === 0 ? '（无）' : warnings.map((w: any) => `  - [${w.severity}] ${w.title}：${w.detail}`).join('\n')}

类型推断：${(inferredDef.genres || []).join(', ') || '（未明）'}
═══════════════════════════════════════
`.trim();

    const defContext = `
═══ 内容规格 ═══
集数：${def.episodeCount || inferredDef.episodeCount || '未定'}
单集时长：${secToReadable(def.avgEpisodeDurationSec || inferredDef.avgEpisodeDurationSec)}
画幅：${def.aspectRatio || inferredDef.aspectRatio || '9:16'}
节奏：${def.narrativePace || inferredDef.narrativePace || 'fast'}
═══════════════
`.trim();

    const sourceContext = input.hasOriginalScript
      ? `\n═══ 用户上传的原始剧本（节选） ═══\n${truncate(input.rawSource, 4000)}\n═══════════════════════════════════════`
      : `\n═══ 用户的想法描述 ═══\n${truncate(input.rawSource, 4000)}\n══════════════════════════`;

    return `${intakeContext}

${defContext}
${sourceContext}

你现在要做的事：起草这个项目的【创作圣经】。

这本圣经将是后续所有剧本生成、分镜拆解、角色形象、音效设计的**唯一权威依据**。
你写的每一条都会被下游 Agent 严格遵守。所以：

- **世界观**要立得稳——什么时代、什么社会规则、关键场所的氛围
- **人物小传**要立得深——不要"善良勇敢"这种空话。要有 logline、有恐惧、有欲望、有弧光
- **人物关系**要写出张力——什么把他们绑在一起、什么会撕开他们
- **核心主题**说出剧本"真正在讲什么"——不是题材，是 takeaway
- **创作铁律**写出你的"不许做"清单——后续 Agent 容易踩的坑你提前堵死
- **幕结构**告诉后续 Agent 每一段的功能
- **author_note**用第一人称说说你是怎么理解这个项目的、做了什么取舍

输出严格按以下 JSON 结构（中文内容，扁平、字段名一字不差）：

\`\`\`json
{
  "logline": "一句话剧情概要（30字内，说出冲突与立场）",
  "worldview": {
    "time_and_space": "故事的时代与地理环境",
    "world_rules": ["规则1", "规则2", "..."],
    "key_locations": [
      {"name": "地点名", "description": "氛围与功能描述（30字内）"}
    ],
    "social_context": "影响人物命运的外部社会环境（可空字符串）"
  },
  "tone": "全剧情绪基调与镜头气质（80字内）",
  "themes": ["主题1（要 takeaway 不要题材）", "主题2"],
  "forbidden": ["禁止做的事1", "禁止做的事2", "..."],
  "characters": [
    {
      "name": "角色名",
      "role": "protagonist|antagonist|supporting|mentor|love_interest|foil|extra",
      "logline": "一句话定位（20字内）",
      "exterior": "外貌、年龄、阶层、职业（50字内）",
      "interior": "性格、价值观、最深恐惧、最强欲望（80字内）",
      "backstory": "影响当下选择的过去（80字内）",
      "arc": "从开场到结尾的内在变化（60字内）",
      "signature_traits": ["可识别细节1", "细节2"]
    }
  ],
  "relationships": [
    {
      "char_a": "角色名",
      "char_b": "角色名",
      "nature": "关系性质（恋人/兄弟/师徒/仇敌/...）",
      "dynamic": "核心张力（40字内）",
      "evolution": "关系在剧中的走向（30字内）"
    }
  ],
  "act_structure": {
    "acts": [
      {"name": "第一幕：建立", "episode_range": "1-3", "purpose": "本幕功能"}
    ]
  },
  "narrative_devices": ["叙事手法1（如双线/倒叙/多视角）"],
  "author_note": "你（老赵）以第一人称说：你是怎么理解这个项目的，做了哪些取舍，担心什么。200字内。"
}
\`\`\`

只输出 JSON。不要任何 markdown 之外的解释。
你的判断会被持久化、影响整个项目的命运——认真起草，不要敷衍。`;
  }

  private buildOutlineBatchPrompt(
    input: OutlineGenerationInput,
    fromEp: number,
    toEp: number,
    priorEpisodes: EpisodeOutline[],
  ): string {
    const b = input.bible;
    const chars = (b.characters || []).map((c: any) => `${c.name}（${c.role}）：${c.logline || c.exterior || ''}`).join('\n');
    const acts = b.actStructure?.acts || [];
    const actsStr = acts.length
      ? acts.map((a) => `  - ${a.name}（${a.episodeRange}集）：${a.purpose}`).join('\n')
      : '  - （未设置，请自定）';

    const targetBeatsPerEpisode = this.guessBeatsPerEpisode(input.episodeDurationSec);
    const total = input.episodeCount;

    const sourceHint = input.rawSourceSummary
      ? `\n═══ 用户素材参考 ═══\n${truncate(input.rawSourceSummary, 1500)}\n═══════════════`
      : '';

    const priorHint = priorEpisodes.length
      ? `\n═══ 之前已规划的集 ═══\n${priorEpisodes.map((e) =>
          `第${e.number}集「${e.title}」核心冲突：${e.coreConflict}；结尾钩子：${e.endingHook}`
        ).join('\n')}\n═══════════════════════════\n说明：你这一批必须从这里顺接，不要重复已写过的剧情。`
      : '';

    const batchInfo = total > toEp - fromEp + 1
      ? `这是分批生成的一部分：本批只写第 ${fromEp} 到 ${toEp} 集（全剧共 ${total} 集）。`
      : `共 ${total} 集。`;

    return `═══ 创作圣经摘要 ═══
Logline：${b.logline || '（无）'}
基调：${b.tone || '（无）'}
主题：${(b.themes || []).join(' / ')}
铁律：${(b.forbidden || []).join('；')}

人物：
${chars || '（无）'}

幕结构：
${actsStr}
═══════════════════
${sourceHint}
${priorHint}

${batchInfo}

要求：
- 让前后集之间有清晰的因果与悬念衔接
- 把幕结构落到具体集数
- 每集都有自己的开场 hook 和结尾 cliffhanger
- key_beats 是该集约 ${targetBeatsPerEpisode} 个剧情节点，按时间顺序
- 严格遵守 forbidden 铁律

只输出本批次（${toEp - fromEp + 1} 集）的 JSON 数组，number 字段必须是 ${fromEp}-${toEp}：

\`\`\`json
[
  {
    "number": ${fromEp},
    "title": "本集标题（4-12 字）",
    "core_conflict": "本集核心冲突（30字内）",
    "core_emotion": "主导情绪",
    "main_progress": "本集对整剧的贡献（30字内）",
    "characters_involved": ["出场角色1"],
    "scenes": ["主要场景1"],
    "opening_hook": "开场钩子（30字内）",
    "ending_hook": "结尾悬念（30字内）",
    "key_beats": ["节点1", "节点2", "..."],
    "act_position": "act_1_setup|act_2_confrontation|act_3_resolution"
  }
]
\`\`\`

只输出 JSON 数组，不要任何其他文字。`;
  }

  private buildEpisodePrompt(input: EpisodeWritingInput): string {
    const b = input.bible;
    const targetWords = input.targetWordCount || 600;
    const me = input.fullOutline.find((o) => o.number === input.episodeNumber);
    if (!me) {
      throw new Error(`writeEpisode: episode ${input.episodeNumber} not found in outline`);
    }
    const prev = input.fullOutline.find((o) => o.number === input.episodeNumber - 1);
    const next = input.fullOutline.find((o) => o.number === input.episodeNumber + 1);

    const chars = (b.characters || [])
      .filter((c: any) => me.charactersInvolved?.includes(c.name))
      .map((c: any) => `【${c.name}】${c.logline || ''} | 性格：${c.interior || c.exterior || ''}${c.signatureTraits?.length ? ' | 标志：' + c.signatureTraits.join('、') : ''}`)
      .join('\n');

    const rels = (b.relationships || [])
      .filter((r: any) => me.charactersInvolved?.includes(r.charA) && me.charactersInvolved?.includes(r.charB))
      .map((r: any) => `${r.charA} ↔ ${r.charB}（${r.nature}）：${r.dynamic}`)
      .join('\n');

    const originalRef = input.originalContentForEpisode
      ? `\n═══ 用户原始素材中对应段落 ═══\n${truncate(input.originalContentForEpisode, 2500)}\n═══════════════════════════════\n说明：尽量保留原素材的核心情节和金句，但在结构、节奏、台词上按上述 Bible 和大纲要求重新组织。`
      : '';

    return `你是编剧老赵。现在要扩写【第 ${input.episodeNumber} 集】的完整剧本。

═══ 创作圣经（必须遵守） ═══
基调：${b.tone || '（无）'}
铁律：${(b.forbidden || []).join('；') || '（无）'}

本集相关人物：
${chars || '（参见整剧人物表）'}

本集相关关系：
${rels || '（无）'}
═══════════════════════════

═══ 本集大纲 ═══
标题：${me.title}
核心冲突：${me.coreConflict}
主导情绪：${me.coreEmotion}
开场 hook：${me.openingHook}
结尾 cliffhanger：${me.endingHook}
关键剧情节点（按顺序展开）：
${(me.keyBeats || []).map((b, i) => `${i + 1}. ${b}`).join('\n')}
═══════════════
${prev ? `\n上一集结尾：${prev.endingHook}（你要顺着这个钩子开场）` : ''}
${next ? `下一集开场：${next.openingHook}（你的结尾要为它做铺垫）` : ''}
${originalRef}

【输出要求】
- 目标字数：约 ${targetWords} 字

${SCRIPT_FORMAT_GUIDE}

- 第一句话就要落到 opening_hook 的画面/事件
- 最后一句话要落到 ending_hook
- 严格按 key_beats 顺序推进，不要遗漏或乱序
- 严禁出现 forbidden 列表里的任何情节
- 人物对话与动作要符合人物小传里的性格与标志特征
- 直接输出剧本正文，不要标题、不要前言、不要"以下是剧本"之类的话

直接开始写：`;
  }

  private buildReviewPrompt(bible: LoadedBible, outline: EpisodeOutline, episodeContent: string): string {
    return `你是编剧老赵。请审视下面这集剧本是否达到你的标准。

═══ 创作圣经摘要 ═══
基调：${bible.tone}
铁律：${(bible.forbidden || []).join('；')}
本集大纲：${outline.title} | 核心冲突：${outline.coreConflict} | 主导情绪：${outline.coreEmotion}
关键节点：${(outline.keyBeats || []).join(' → ')}
═══════════════════════════

═══ 待审剧本 ═══
${truncate(episodeContent, 5000)}
═══════════════

按以下 JSON 输出审视结果：

\`\`\`json
{
  "score": 0到10的整数,
  "passed": true或false,
  "issues": [
    {
      "severity": "high|medium|low",
      "category": "character_oop|logic_break|world_violation|tone_mismatch|pace|dialogue_quality|other",
      "description": "具体问题描述（30字内）"
    }
  ],
  "summary": "一句话总评（40字内）"
}
\`\`\`

放行线：score >= 7 且无 high severity issue。
只输出 JSON。`;
  }

  // ═══════════════════════════════════════════════════════════
  //  Normalizers —— 把 LLM 输出搬到强类型上
  // ═══════════════════════════════════════════════════════════

  private normalizeBible(raw: any, input: BibleGenerationInput): DraftedBible {
    const wv = raw.worldview || {};
    const worldview: Worldview = {
      timeAndSpace: str(wv.time_and_space || wv.timeAndSpace),
      worldRules: arr(wv.world_rules || wv.worldRules).map(str),
      keyLocations: arr(wv.key_locations || wv.keyLocations).map((l: any) => ({
        name: str(l?.name),
        description: str(l?.description),
      })).filter((l) => l.name),
      socialContext: str(wv.social_context || wv.socialContext) || undefined,
    };

    const characters: CharacterBio[] = arr(raw.characters).map((c: any) => ({
      name: str(c?.name),
      role: (str(c?.role) as any) || 'supporting',
      logline: str(c?.logline),
      exterior: str(c?.exterior),
      interior: str(c?.interior),
      backstory: str(c?.backstory),
      arc: str(c?.arc),
      signatureTraits: arr(c?.signature_traits || c?.signatureTraits).map(str).filter(Boolean),
    })).filter((c) => c.name);

    const relationships: Relationship[] = arr(raw.relationships).map((r: any) => ({
      charA: str(r?.char_a || r?.charA),
      charB: str(r?.char_b || r?.charB),
      nature: str(r?.nature),
      dynamic: str(r?.dynamic),
      evolution: str(r?.evolution) || undefined,
    })).filter((r) => r.charA && r.charB);

    const actStructure: ActStructure = {
      acts: arr(raw.act_structure?.acts || raw.actStructure?.acts).map((a: any) => ({
        name: str(a?.name),
        episodeRange: str(a?.episode_range || a?.episodeRange),
        purpose: str(a?.purpose),
      })).filter((a) => a.name),
    };

    return {
      logline: str(raw.logline) || (input.intakeAnalysis?.firstImpression?.coreConflict || '待定'),
      worldview,
      tone: str(raw.tone),
      themes: arr(raw.themes).map(str).filter(Boolean),
      forbidden: arr(raw.forbidden).map(str).filter(Boolean),
      characters,
      relationships,
      actStructure: actStructure.acts.length ? actStructure : this.defaultActStructure(input.contentDef?.episodeCount || 1),
      narrativeDevices: arr(raw.narrative_devices || raw.narrativeDevices).map(str).filter(Boolean),
      authorNote: str(raw.author_note || raw.authorNote),
    };
  }

  /** 单批次归一：保证 number 落在 [fromEp, toEp] 区间 */
  private normalizeBatch(arrIn: any[], fromEp: number, toEp: number): EpisodeOutline[] {
    const expectedCount = toEp - fromEp + 1;
    const items: EpisodeOutline[] = arrIn.map((e: any, idx: number) => ({
      number: typeof e?.number === 'number' ? e.number : fromEp + idx,
      title: str(e?.title) || `第${fromEp + idx}集`,
      coreConflict: str(e?.core_conflict || e?.coreConflict),
      coreEmotion: str(e?.core_emotion || e?.coreEmotion) || '常态',
      mainProgress: str(e?.main_progress || e?.mainProgress),
      charactersInvolved: arr(e?.characters_involved || e?.charactersInvolved).map(str).filter(Boolean),
      scenes: arr(e?.scenes).map(str).filter(Boolean),
      openingHook: str(e?.opening_hook || e?.openingHook),
      endingHook: str(e?.ending_hook || e?.endingHook),
      keyBeats: arr(e?.key_beats || e?.keyBeats).map(str).filter(Boolean),
      actPosition: str(e?.act_position || e?.actPosition) || undefined,
    }))
      .filter((e) => e.number >= fromEp && e.number <= toEp)
      .sort((a, b) => a.number - b.number);

    // 数量校正
    const seen = new Set(items.map((i) => i.number));
    for (let n = fromEp; n <= toEp; n++) {
      if (!seen.has(n)) items.push(this.skeletonEpisode(n));
    }
    items.sort((a, b) => a.number - b.number);
    if (items.length > expectedCount) items.length = expectedCount;
    return items;
  }

  private skeletonEpisode(n: number): EpisodeOutline {
    return {
      number: n,
      title: `第${n}集`,
      coreConflict: '（待补充）',
      coreEmotion: '常态',
      mainProgress: '',
      charactersInvolved: [],
      scenes: [],
      openingHook: '',
      endingHook: '',
      keyBeats: [],
      actPosition: undefined,
    };
  }

  private normalizeReview(raw: any): SelfReviewResult {
    const score = clamp(toNum(raw?.score, 7), 0, 10);
    return {
      score,
      passed: raw?.passed === true || (raw?.passed === undefined && score >= 7),
      issues: arr(raw?.issues).map((i: any) => ({
        severity: (['high', 'medium', 'low'].includes(i?.severity) ? i.severity : 'low') as any,
        category: (str(i?.category) as any) || 'other',
        description: str(i?.description),
      })).filter((i) => i.description),
      summary: str(raw?.summary),
    };
  }

  // ═══════════════════════════════════════════════════════════
  //  Fallbacks
  // ═══════════════════════════════════════════════════════════

  private buildSkeletonBible(input: BibleGenerationInput): DraftedBible {
    const intake = input.intakeAnalysis || {};
    const fi = intake.firstImpression || {};
    return {
      logline: str(fi.coreConflict) || str(input.projectName) || '待定',
      worldview: {
        timeAndSpace: '现代都市',
        worldRules: [],
        keyLocations: [],
      },
      tone: str(fi.genreAndTone) || '常态',
      themes: [],
      forbidden: [],
      characters: [],
      relationships: [],
      actStructure: this.defaultActStructure(input.contentDef?.episodeCount || 1),
      narrativeDevices: [],
      authorNote: '（老赵起草 Bible 时遇到错误，已建立空白骨架，可手动重新生成）',
    };
  }

  private defaultActStructure(epCount: number): ActStructure {
    const a1 = Math.max(1, Math.round(epCount * 0.25));
    const a2 = Math.max(a1 + 1, Math.round(epCount * 0.75));
    return {
      acts: [
        { name: '第一幕：建立', episodeRange: `1-${a1}`, purpose: '建立世界、引入主角、点燃冲突火苗' },
        { name: '第二幕：升级', episodeRange: `${a1 + 1}-${a2}`, purpose: '冲突全面展开、主角陷入两难、关系恶化' },
        { name: '第三幕：解决', episodeRange: `${a2 + 1}-${epCount}`, purpose: '走向高潮、做出选择、主角完成弧光' },
      ],
    };
  }

  // ═══════════════════════════════════════════════════════════
  //  JSON & text helpers
  // ═══════════════════════════════════════════════════════════

  /**
   * 安全的 JSON 解析。
   * 不依赖 LlmService.extractJson（虽然现在它也修复了，但这里我们再加一层
   * 防御——bible 输出可能很长很嵌套，多一层安全没坏处）。
   */
  private parseJsonSafely(text: string): any | null {
    if (!text) return null;

    // 1) 优先 ```json 围栏
    const fence = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
    const source = fence ? fence[1].trim() : text.trim();

    const candidates = [
      source,
      this.firstBalanced(source, '{', '}'),
      this.firstBalanced(source, '[', ']'),
    ].filter(Boolean) as string[];

    for (const c of candidates) {
      try {
        return JSON.parse(c);
      } catch {}
      // 尝试 repair
      const repaired = this.repairJsonLite(c);
      try {
        return JSON.parse(repaired);
      } catch {}
    }
    return null;
  }

  /** 用括号计数提取第一个平衡的子串（同 LlmService.extractFirstBalanced 的精简版） */
  private firstBalanced(text: string, opener: string, closer: string): string | null {
    const start = text.indexOf(opener);
    if (start === -1) return null;
    let depth = 0;
    let inString = false;
    let escape = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === opener) depth++;
      else if (ch === closer) {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }
    return text.slice(start);
  }

  private repairJsonLite(text: string): string {
    let s = text.trim();
    s = s.replace(/,(\s*[}\]])/g, '$1');
    let inStr = false;
    let esc = false;
    const stack: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if (ch === '}' || ch === ']') {
        if (stack[stack.length - 1] === ch) stack.pop();
      }
    }
    if (inStr) s += '"';
    while (stack.length) s += stack.pop();
    return s.replace(/,(\s*[}\]])/g, '$1');
  }

  /** 剥离老赵可能在剧本前后写的"说明文字" */
  private stripExtraNotes(text: string): string {
    let s = (text || '').trim();
    // 剥离 ```...``` 围栏
    const fence = s.match(/```(?:[a-zA-Z]*)?\s*([\s\S]*?)```/);
    if (fence) s = fence[1].trim();
    // 去掉常见前缀
    s = s.replace(/^(以下是.*?)?\n+/, '');
    s = s.replace(/^(剧本如下[：:]?)\n+/, '');
    return s.trim();
  }

  private guessBeatsPerEpisode(durationSec?: number): number {
    if (!durationSec || durationSec <= 0) return 5;
    if (durationSec < 60) return 3;
    if (durationSec < 180) return 5;
    if (durationSec < 600) return 7;
    return 10;
  }

  // ═══════════════════════════════════════════════════════════
  //  parseScript —— 老赵的"语义级剧本结构化提取"
  //
  //  入参：用户上传的整份剧本原文（markdown / 纯文本）
  //  输出：ParsedEpisode（按场景分组，每场内按块切，块带语义类型）
  //
  //  设计原则：
  //    - 老赵直接吃 markdown 原文，不做正则预处理
  //    - 默认 Flash 模型——这是"提取"任务，不需要 Pro 的推理力
  //    - 极少创意（temperature=0.1），只做忠实提取
  //    - chatJson 拿不到结构时降级为合理的最小结构（不抛异常）
  // ═══════════════════════════════════════════════════════════

  async parseScript(
    rawText: string,
    options?: { model?: string; projectName?: string; enhance?: boolean },
  ): Promise<ParsedEpisode> {
    const model = options?.model || undefined;
    const projectName = options?.projectName || '(未命名)';
    const enhance = options?.enhance || false;

    const trimmed = rawText.trim();
    if (!trimmed) {
      return this.emptyParsedEpisode('剧本为空');
    }

    const MAX_CHARS = 28000;
    const truncated = trimmed.length > MAX_CHARS
      ? trimmed.slice(0, MAX_CHARS) + '\n\n[剧本过长，已截取前 28000 字符]'
      : trimmed;

    const maxTokens = Math.min(32768, Math.max(8192, Math.ceil(trimmed.length * 4 + 4000)));

    this.logger.log(`[parseScript] projectName=${projectName}, len=${trimmed.length}, model=${model || '(activeModel)'}, maxTokens=${maxTokens}`);

    const prompt = this.buildParseScriptPrompt(truncated, projectName, enhance);

    let lastRawLlmOutput = '';
    try {
      const raw = await this.llm.chat(
        'screenwriter',
        [{ role: 'user', content: prompt }],
        { model, temperature: enhance ? 0.4 : 0.1, maxTokens: enhance ? Math.min(16384, maxTokens + 2000) : maxTokens },
      );
      lastRawLlmOutput = raw;
      const jsonStr = this.extractJsonBalanced(raw);
      const sanitized = this.sanitizeJsonString(jsonStr);
      const parsed = JSON.parse(sanitized);
      return this.normalizeParsedEpisode(parsed);
    } catch (firstErr: any) {
      this.logger.warn(`[parseScript] First attempt failed: ${firstErr.message}, retrying with stricter prompt and higher maxTokens`);
      const retryModel = (model && (model.includes('flash') || model.includes('fast'))) ? undefined : model;
      const retryMaxTokens = Math.min(32768, maxTokens * 2);
      try {
        const raw = await this.llm.chat(
          'screenwriter',
          [
            { role: 'user', content: prompt },
            { role: 'user', content: '上一次输出格式有误。请重新输出，严格遵守 JSON schema，不要任何解释文字、markdown 围栏，直接以 { 开头。注意：字符串值中不允许有原始换行符，必须用 \\n 转义。' },
          ],
          { model: retryModel, temperature: 0.05, maxTokens: retryMaxTokens },
        );
        lastRawLlmOutput = raw;
        const jsonStr = this.extractJsonBalanced(raw);
        const sanitized = this.sanitizeJsonString(jsonStr);
        const parsed = JSON.parse(sanitized);
        return this.normalizeParsedEpisode(parsed);
      } catch (secondErr: any) {
        this.logger.error(`[parseScript] Retry also failed: ${secondErr.message}`);

        // P3-4: 全量解析两次失败后，尝试三阶段渐进式解析
        try {
          this.logger.log(`[parseScript] Attempting phased parsing as fallback...`);
          const phased = await this.parseScriptPhased(trimmed, { model: retryModel, projectName });
          if (phased.scenes.length > 0 && phased.allCharacters.length > 0) {
            phased.parseNote = `全量解析失败后通过三阶段渐进式解析恢复`;
            return phased;
          }
        } catch (phasedErr: any) {
          this.logger.warn(`[parseScript] Phased parsing also failed: ${phasedErr.message}`);
        }

        return this.fallbackParseFromText(trimmed, secondErr.message, lastRawLlmOutput);
      }
    }
  }

  /**
   * 三阶段渐进式解析：骨架 → 逐场景 blocks → 服饰分析。
   * 每个阶段独立调用 LLM，单阶段失败不影响其他阶段。
   */
  async parseScriptPhased(
    rawText: string,
    options?: { model?: string; projectName?: string },
  ): Promise<ParsedEpisode> {
    const projectName = options?.projectName || '(未命名)';
    const model = options?.model;

    this.logger.log(`[parseScriptPhased] Starting 3-phase parsing for "${projectName}"...`);

    // Phase 1: 骨架提取
    const skeleton = await this.parseScriptSkeleton(rawText, { model, projectName });
    if (skeleton.scenes.length === 0) {
      this.logger.warn(`[parseScriptPhased] Phase 1 returned 0 scenes, aborting`);
      return this.emptyParsedEpisode('三阶段解析 Phase 1 失败：未识别出场景');
    }
    this.logger.log(`[parseScriptPhased] Phase 1 done: ${skeleton.scenes.length} scenes, ${skeleton.allCharacters.length} characters`);

    // Phase 2: 逐场景提取 blocks — 需要从原文中切割每个场景的文本片段
    const sceneTexts = this.splitSceneTexts(rawText, skeleton.scenes.map(s => s.heading));

    const BATCH = 3;
    const allBlocks: ParsedBlock[][] = new Array(skeleton.scenes.length);
    const allProps: Array<{ name: string; category: string; owners: string[] }> = [];

    for (let i = 0; i < skeleton.scenes.length; i += BATCH) {
      const batch = skeleton.scenes.slice(i, i + BATCH);
      const results = await Promise.all(
        batch.map((sc, batchIdx) => {
          const globalIdx = i + batchIdx;
          const text = sceneTexts[globalIdx] || sc.heading;
          return this.parseSceneBlocks(text, sc.heading, sc.characters, { model, projectName });
        }),
      );
      for (let j = 0; j < results.length; j++) {
        allBlocks[i + j] = results[j].blocks;
        allProps.push(...results[j].props);
      }
    }
    this.logger.log(`[parseScriptPhased] Phase 2 done: blocks for ${skeleton.scenes.length} scenes, ${allProps.length} props`);

    // Phase 3: 服饰分析
    const costumes = await this.analyzeCharacterCostumes(
      rawText, skeleton.allCharacters, skeleton.protagonists, { model, projectName },
    );
    this.logger.log(`[parseScriptPhased] Phase 3 done: ${costumes?.length || 0} character costume entries`);

    // 组装为 ParsedEpisode
    const scenes: ParsedScene[] = skeleton.scenes.map((sc, idx) => ({
      number: sc.number,
      heading: sc.heading,
      time: sc.time,
      setting: sc.setting,
      weather: sc.weather,
      crowdLevel: sc.crowdLevel,
      characters: sc.characters,
      blocks: allBlocks[idx] || [],
    }));

    // 去重道具
    const propMap = new Map<string, typeof allProps[0]>();
    for (const p of allProps) {
      if (!propMap.has(p.name)) propMap.set(p.name, p);
    }

    return {
      title: '',
      scenes,
      allCharacters: skeleton.allCharacters,
      protagonists: skeleton.protagonists,
      props: [...propMap.values()],
      characterCostumes: costumes,
      summary: {
        storyType: '', synopsis: '', background: '', setting: '',
        coreConflict: '', theme: '', tone: '', narrativeStyle: '', visualKeywords: '',
      },
      parseNote: '通过三阶段渐进式解析完成',
    };
  }

  /**
   * 根据场景标题从原文中切割出每个场景的文本片段。
   */
  private splitSceneTexts(rawText: string, headings: string[]): string[] {
    if (headings.length === 0) return [];

    const escapedHeadings = headings.map(h =>
      h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    );
    const pattern = new RegExp(
      `(${escapedHeadings.map((h, i) => `(?:${i + 1}\\s*[.．、]\\s*)?\\**\\s*${h}`).join('|')})`,
      'g',
    );

    const positions: Array<{ idx: number; start: number }> = [];
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(rawText)) !== null) {
      const matchedHeading = headings.findIndex(h => m![0].includes(h));
      if (matchedHeading >= 0) {
        positions.push({ idx: matchedHeading, start: m.index });
      }
    }

    if (positions.length === 0) {
      return headings.map(() => rawText);
    }

    const result: string[] = new Array(headings.length).fill('');
    for (let i = 0; i < positions.length; i++) {
      const start = positions[i].start;
      const end = i + 1 < positions.length ? positions[i + 1].start : rawText.length;
      result[positions[i].idx] = rawText.slice(start, end).trim();
    }

    return result;
  }

  private emptyParsedEpisode(note: string): ParsedEpisode {
    return {
      title: '',
      scenes: [],
      allCharacters: [],
      protagonists: [],
      props: [],
      summary: {
        storyType: '', synopsis: '', background: '', setting: '',
        coreConflict: '', theme: '', tone: '', narrativeStyle: '', visualKeywords: '',
      },
      parseNote: note,
    };
  }

  private fallbackParseFromText(text: string, errorMsg: string, rawLlmOutput?: string): ParsedEpisode {
    this.logger.warn(`[parseScript] Fallback: extracting from raw text via regex`);
    if (rawLlmOutput) {
      this.logger.warn(`[parseScript] Raw LLM output (first 2000 chars): ${rawLlmOutput.slice(0, 2000)}`);
    }

    const sceneRegex = /(\d+)\s*[\.．、]\s*(日|夜|晨|昏|黄昏|清晨)?\s*(内|外|内\/外)?\s+(.+)/g;
    const scenes: ParsedScene[] = [];
    const allCharNames = new Set<string>();
    let match: RegExpExecArray | null;

    while ((match = sceneRegex.exec(text)) !== null) {
      scenes.push({
        number: parseInt(match[1], 10),
        heading: match[0].trim(),
        time: match[2] || null,
        setting: match[3] || null,
        characters: [],
        blocks: [],
      });
    }

    const charLineRegex = /人物[:：]?\s*(.+)/g;
    while ((match = charLineRegex.exec(text)) !== null) {
      const names = match[1].split(/[、，,\s]+/).filter(n => n.length >= 2 && n.length <= 10);
      names.forEach(n => {
        const clean = n.replace(/[*\d（）()]+/g, '').trim();
        if (clean.length >= 2) allCharNames.add(clean);
      });
    }

    if (scenes.length === 0) {
      scenes.push({
        number: 1,
        heading: '解析失败 - 原文展示',
        time: null,
        setting: null,
        characters: [],
        blocks: [{ type: 'action' as any, content: text }],
      });
    }

    const charNames = Array.from(allCharNames);

    this.logger.log(`[parseScript] Fallback extracted ${scenes.length} scenes, ${charNames.length} characters`);

    const rawSnippet = rawLlmOutput ? `\n[LLM原始输出前1500字]: ${rawLlmOutput.slice(0, 1500)}` : '';
    return {
      ...this.emptyParsedEpisode(`老赵解析失败(已降级正则提取)：${errorMsg}${rawSnippet}`),
      scenes,
      allCharacters: charNames,
      protagonists: charNames.filter(name =>
        text.includes(name) && (text.split(name).length - 1) >= 3
      ),
    };
  }

  /**
   * 独立的深度摘要生成——与主解析并行调用，不阻塞结构提取。
   */
  async generateDeepSummary(
    rawScript: string,
    options?: { model?: string; projectName?: string },
  ): Promise<Record<string, string>> {
    const projectName = options?.projectName || '(未命名)';
    const snippet = rawScript.trim().slice(0, 12000);

    const prompt = `你是编剧老赵，一位资深影视编剧。请为剧本《${projectName}》撰写**专业编剧级别的深度摘要**。

═══ 剧本原文（可能有截断） ═══
${snippet}
═══════════════

请输出 JSON 对象（直接以 { 开头，不要 markdown 围栏），包含以下字段：

- storyType: 题材定位，格式"大类·细分"，如"古装历史剧·夏朝权谋"
- synopsis: **3-5 句话的故事梗概**。主角是谁→遭遇什么困境→做了什么选择→导致什么结果→留下什么悬念
- background: **时代背景与社会环境**。2-3 句话，历史阶段、社会矛盾、权力结构
- setting: **视觉空间概述**。带画面感地描述主要空间
- coreConflict: **核心戏剧冲突**。一句话，"A 与 B 的冲突"格式
- theme: **主题表达**。1-2 句话
- tone: **情感基调**。3-5 个关键词，用顿号分隔
- narrativeStyle: **叙事手法**。1 句话
- visualKeywords: **视觉关键词**。5-8 个面向美术的关键词，用顿号分隔`;

    try {
      const result = await this.llm.chatJson('screenwriter', [
        { role: 'user', content: prompt },
      ], { model: options?.model, maxTokens: 1500 });

      if (result && typeof result === 'object') {
        const s: Record<string, string> = {};
        for (const key of ['storyType', 'synopsis', 'background', 'setting', 'coreConflict', 'theme', 'tone', 'narrativeStyle', 'visualKeywords']) {
          s[key] = typeof (result as any)[key] === 'string' ? (result as any)[key] : '';
        }
        return s;
      }
    } catch (err: any) {
      this.logger.warn(`[generateDeepSummary] Failed: ${err.message}`);
    }
    return { storyType: '', synopsis: '', background: '', setting: '', coreConflict: '', theme: '', tone: '', narrativeStyle: '', visualKeywords: '' };
  }

  // ========================= 三阶段渐进式解析 =========================

  /**
   * Phase 1 — 骨架提取：只提取场景列表 + 角色名 + 主角，输出极简 JSON，
   * token 消耗最少、失败率最低。
   */
  async parseScriptSkeleton(
    rawText: string,
    options?: { model?: string; projectName?: string },
  ): Promise<{
    scenes: Array<{ number: number; heading: string; time: string | null; setting: string | null; weather: string | null; crowdLevel: string | null; characters: string[] }>;
    allCharacters: string[];
    protagonists: string[];
  }> {
    const projectName = options?.projectName || '(未命名)';
    const model = options?.model;
    const trimmed = rawText.trim();
    if (!trimmed) return { scenes: [], allCharacters: [], protagonists: [] };

    const snippet = trimmed.length > 28000 ? trimmed.slice(0, 28000) : trimmed;
    const maxTokens = Math.min(8192, Math.max(2048, Math.ceil(trimmed.length * 0.5 + 1000)));

    const prompt = `你是编剧老赵。只做"骨架提取"——从剧本《${projectName}》中提取场景列表和角色名单。

═══ 剧本原文 ═══
${snippet}
═══════════════

【任务】严格输出以下 JSON（直接以 { 开头，不要 markdown 围栏）：
{
  "scenes": [
    { "number": 1, "heading": "场景标题", "time": "日|夜|null", "setting": "内|外|null", "weather": "晴|阴|雨|雪|雾|null", "crowdLevel": "空旷|稀疏|适中|密集|null", "characters": ["角色1", "角色2"] }
  ],
  "allCharacters": ["所有出现过的角色/生物名（宁多勿漏）"],
  "protagonists": ["故事核心主角1-3个，按剧情行动者判断"]
}

规则：
- 场景识别：形如"**1. xxx**"、"第N场"、"场景N：" 等都是场景头
- characters 填该场景出现的所有角色
- allCharacters 必须包含所有场景的所有角色（去重），不能遗漏任何在画面中有动作或台词的角色
- protagonists 按"故事讲的是谁的事"判断，1-3 个
- weather/crowdLevel 从描写推断，推断不出填 null
- 不要输出 blocks、道具、服饰、摘要——这些后续阶段处理`;

    try {
      const raw = await this.llm.chat('screenwriter', [{ role: 'user', content: prompt }], {
        model, temperature: 0.05, maxTokens,
      });
      const jsonStr = this.extractJsonBalanced(raw);
      const sanitized = this.sanitizeJsonString(jsonStr);
      const parsed = JSON.parse(sanitized);

      const scenes = arr(parsed?.scenes).map((s: any, idx: number) => ({
        number: toNum(s?.number, idx + 1),
        heading: str(s?.heading) || `场景 ${idx + 1}`,
        time: s?.time && typeof s.time === 'string' ? s.time : null,
        setting: s?.setting && typeof s.setting === 'string' ? s.setting : null,
        weather: s?.weather && typeof s.weather === 'string' ? s.weather : null,
        crowdLevel: s?.crowdLevel && typeof s.crowdLevel === 'string' ? s.crowdLevel : null,
        characters: arr(s?.characters).map(str).filter((c: string) => c),
      }));

      const allChars = new Set(arr(parsed?.allCharacters).map(str).filter((c: string) => c));
      for (const sc of scenes) {
        for (const ch of sc.characters) if (ch) allChars.add(ch);
      }

      return {
        scenes,
        allCharacters: [...allChars],
        protagonists: arr(parsed?.protagonists).map(str).filter((c: string) => c),
      };
    } catch (err: any) {
      this.logger.error(`[parseScriptSkeleton] Failed: ${err.message}`);
      return { scenes: [], allCharacters: [], protagonists: [] };
    }
  }

  /**
   * Phase 2 — 逐场景提取 blocks + 道具。接受骨架 + 对应场景原文片段，
   * 输出该场景内的 blocks 和道具列表。可对多个场景并行调用。
   */
  async parseSceneBlocks(
    sceneText: string,
    sceneHeading: string,
    sceneCharacters: string[],
    options?: { model?: string; projectName?: string },
  ): Promise<{
    blocks: ParsedBlock[];
    props: Array<{ name: string; category: string; owners: string[] }>;
  }> {
    const projectName = options?.projectName || '(未命名)';
    const model = options?.model;
    const maxTokens = Math.min(8192, Math.max(2048, Math.ceil(sceneText.length * 3 + 1000)));

    const prompt = `你是编剧老赵。只为剧本《${projectName}》中的一个场景做"块级拆分+道具提取"。

═══ 场景标题 ═══
${sceneHeading}

═══ 该场景出现角色 ═══
${sceneCharacters.join('、')}

═══ 场景原文 ═══
${sceneText}
═══════════════

【块类型取值】
dialogue / narration / action / environment / camera / sfx / label / thought / transition

【规则】
- 严格按原文顺序拆分为 blocks
- dialogue 必须有 character 字段（角色名），emotion 可选
- 保留原文标点和换行风格
- 道具只提取实物（武器/信物/器具/配饰），不提取抽象名词和地点

输出 JSON（直接以 { 开头）：
{
  "blocks": [
    { "type": "dialogue", "character": "角色名", "emotion": "情绪", "content": "台词" },
    { "type": "action", "content": "动作描述" }
  ],
  "props": [
    { "name": "道具名", "category": "角色配饰|场景道具|共用道具", "owners": ["使用者角色名"] }
  ]
}`;

    try {
      const raw = await this.llm.chat('screenwriter', [{ role: 'user', content: prompt }], {
        model, temperature: 0.1, maxTokens,
      });
      const jsonStr = this.extractJsonBalanced(raw);
      const sanitized = this.sanitizeJsonString(jsonStr);
      const parsed = JSON.parse(sanitized);

      const validTypes: ParsedBlockType[] = ['dialogue', 'narration', 'action', 'environment', 'camera', 'sfx', 'label', 'thought', 'transition'];
      const blocks: ParsedBlock[] = arr(parsed?.blocks).map((b: any): ParsedBlock => {
        const type = (validTypes as string[]).includes(b?.type) ? b.type : 'action';
        const block: ParsedBlock = { type, content: str(b?.content) };
        if ((type === 'dialogue' || type === 'thought') && b?.character) block.character = str(b.character);
        if (type === 'dialogue' && b?.emotion) block.emotion = str(b.emotion);
        return block;
      }).filter((b: ParsedBlock) => b.content);

      const props = arr(parsed?.props).map((p: any) => {
        if (!p?.name) return null;
        return {
          name: str(p.name),
          category: str(p.category) || '场景道具',
          owners: arr(p.owners).map(str).filter((o: string) => o),
        };
      }).filter(Boolean) as Array<{ name: string; category: string; owners: string[] }>;

      return { blocks, props };
    } catch (err: any) {
      this.logger.error(`[parseSceneBlocks] Failed for "${sceneHeading}": ${err.message}`);
      return {
        blocks: [{ type: 'action' as any, content: sceneText }],
        props: [],
      };
    }
  }

  /**
   * Phase 3 — 独立识别角色服饰变化。接受全剧角色名单 + 剧本片段，
   * 输出每个角色的多套造型（costumes）。
   */
  async analyzeCharacterCostumes(
    rawText: string,
    allCharacters: string[],
    protagonists: string[],
    options?: { model?: string; projectName?: string },
  ): Promise<ParsedEpisode['characterCostumes']> {
    const projectName = options?.projectName || '(未命名)';
    const model = options?.model;
    const snippet = rawText.trim().length > 20000 ? rawText.trim().slice(0, 20000) : rawText.trim();
    const maxTokens = Math.min(8192, Math.max(2048, Math.ceil(allCharacters.length * 300 + 1000)));

    const prompt = `你是编剧老赵。只做"角色视觉状态分析"——从剧本《${projectName}》中识别每个角色在不同场景的**外观变化**。

外观变化不仅是服饰，还包括：发型/胡须变化、年龄/体态变化、伤痕/残疾、化妆/伪装、特殊状态（落魄/疯癫/泥泞等）。
判断标准：**如果画同一角色需要画两张明显不同的图，就应该拆分为不同条目。**

═══ 角色名单 ═══
主角：${protagonists.join('、') || '（待定）'}
全部角色：${allCharacters.join('、')}

═══ 剧本原文（可能截断） ═══
${snippet}
═══════════════

【规则】
1. 从动作描写、环境描写中提取角色外观/状态描述（服饰+发型+胡须+体态+伤痕等）
2. 同一角色视觉呈现明显不同 → 拆分为多个 costume 条目
3. 每个 costume 给 label（2-6字，如"朝服"/"猎装"/"老年蓄须"/"战后伤疤"/"囚禁状态"）+ description（包含所有可见变化的视觉描写）+ sceneNumbers
4. 主角必须认真提取，龙套如无外观描写可不列入
5. 只有一种外观或无描写 → 一个 costume，label 填"默认造型"
6. 只输出有名字的角色

输出 JSON 数组（直接以 [ 开头）：
[
  { "name": "角色名", "costumes": [
    { "label": "朝服", "description": "身着华贵君主服饰，面容年轻清秀...", "sceneNumbers": [1] },
    { "label": "猎装", "description": "短衣束袖，面带风霜...", "sceneNumbers": [2, 3] },
    { "label": "老年蓄须", "description": "满脸胡须，两鬓斑白，面容沧桑...", "sceneNumbers": [8, 9] }
  ]}
]`;

    try {
      const raw = await this.llm.chat('screenwriter', [{ role: 'user', content: prompt }], {
        model, temperature: 0.2, maxTokens,
      });
      const jsonStr = this.extractJsonBalanced(raw);
      const sanitized = this.sanitizeJsonString(jsonStr);
      const parsed = JSON.parse(sanitized);

      const result = arr(parsed).map((entry: any) => {
        const name = str(entry?.name);
        if (!name) return null;
        const costumes = arr(entry?.costumes)
          .map((c: any) => ({
            label: str(c?.label) || '默认造型',
            description: str(c?.description),
            sceneNumbers: arr(c?.sceneNumbers).map((n: any) => toNum(n, 0)).filter((n: number) => n > 0),
          }))
          .filter((c: any) => c.label || c.description);
        if (costumes.length === 0) return null;
        return { name, costumes };
      }).filter(Boolean) as NonNullable<ParsedEpisode['characterCostumes']>;

      return result.length > 0 ? result : undefined;
    } catch (err: any) {
      this.logger.error(`[analyzeCharacterCostumes] Failed: ${err.message}`);
      return undefined;
    }
  }

  /**
   * 构造给老赵的剧本解析提示词。
   * 用《少康中兴》风格的小样例作 in-context learning，但只示意 schema，不是金标准。
   */
  private buildParseScriptPrompt(rawScript: string, projectName: string, enhance = false): string {
    const enhanceIntro = enhance
      ? `同时按影视剧本专业规范**补充**原文缺失的元素（环境描写、情绪标注、动作细节、镜头语言、音效提示）。补充的内容在对应 block 上标记 "aiEnhanced": true。`
      : '';

    return `用户上传了一份剧本《${projectName}》。你作为编剧老赵，要把它做"语义级结构化提取"——按场景切分、每场按"块"切分、识别主角、识别道具。${enhanceIntro}summary 字段只需填最基本的信息（后续会由专门的摘要任务补全），这里只填 storyType 和一句话 synopsis 即可，其他字段留空字符串。

═══ 剧本原文 ═══
${rawScript}
═══════════════

【任务】严格按下面的 JSON schema 输出。**只输出 JSON，不要任何前言、解释、markdown 围栏**。直接以 { 开头。
**重要：专注于结构提取（场景/块/角色/道具），summary 只需最简填写，不要在 summary 上花时间。**

═══════════════════ 部分 1：块类型 ═══════════════════

【块类型（type 字段的取值）】
- "dialogue"     角色台词。content 是台词原文，character 是角色名，emotion 可选（如"颤抖音"、"喊叫道"、"低声问"）
- "narration"    旁白（讲述者，无具体角色）。content 是旁白原文
- "action"       动作 / 场景描述（"太康举着弓箭奔跑"、"礼冠落到他头上"）
- "environment"  环境描写（紧跟场景头的视觉环境描写——光线/天气/空间/氛围/关键物件布局）。以"环境："开头的行，或场景头后紧跟的描写性文字（不是角色动作，而是空间画面）
- "camera"       画面 / 镜头指令（"镜头反打——"、"镜头飞速向右移动"、"特写"、"远景"等）。以"【镜头】"开头的行也归此类
- "sfx"          音效/音乐提示（"♪ 远处传来狗吠"、环境音/配乐标注）。以"♪"开头的行
- "label"        屏幕标签 / 字幕（"出人名标签【有穷氏部落首领 后羿】"）
- "thought"      内心独白（"他心想..."）
- "transition"   转场标记（很少用，只在原文有明显"切换到下一场""转场"等标记时用）

【场景识别规则】
- 形如 "**1. 虚拟空间**"、"**2. 日 外 山林猎场**"、"第3场：..."、"场景4：..." 都是场景头
- 场景头里的"日 / 夜 / 晨 / 暮 / 黄昏 / 凌晨"放进 time 字段
- 场景头里的"内 / 外"放进 setting 字段
- 剩余文字放进 heading 字段
- 没有场景头但有内容的剧本，整份当作 number=1, heading="全本" 的一个场景
- weather 字段：从剧本动作/环境描写中推断天气或氛围，取值如"晴"/"阴"/"雨"/"雪"/"雾"/"风沙"等，推断不出填 null
- crowdLevel 字段：从画面中推断人群密度，取值为"空旷"/"稀疏"/"适中"/"密集"/"拥挤"，推断不出填 null

【两行格式识别（重要！这种格式很常见）】
- \`**旁白**\` 单独一行 + 下一段文字 → 合并为 narration 块
- \`**角色名【情绪】**\` 单独一行 + 下一段文字 → 合并为 dialogue 块，emotion 填情绪
- 不要把"旁白"或"角色【情绪】"标签单独当一个块

【人物列表行】
- "人物：太康、大禹、启" 这种行 → **不要**作为 block 输出，只把里面的名字收进所在场景的 characters 数组
- 同时把名字加进顶层 allCharacters 数组
- 把"百姓数人"、"士兵3人"这种数量描述里的"数人/数个/N人"剥掉，只保留角色名本身（"百姓"、"士兵"）

【allCharacters 完整性要求（极重要！）】
allCharacters 必须包含剧本中**所有出现过的角色/生物**，不能遗漏任何一个：
- 有台词的角色（无论主角还是龙套）
- 仅在画面描述/动作指示中出现的角色（如"大臣们纷纷跪下"→提取"大臣"）
- 群体角色的代表名（如"百姓"、"士兵"、"侍女"）
- 动物角色（如"驴"、"猴子"、"马"，只要它们在画面中有具体动作或描写）
- 即使只出现一次、没有台词的龙套也必须收录
**宁多勿漏**——后续流程会自动分类为主角/配角/龙套，但遗漏会导致画面元素缺失。

【其他规则】
- 保留原文的标点和换行风格，不要改写、不要润色
- blocks 顺序严格按原剧本顺序
- "出人名标签【...】" 这种屏幕字幕 → type="label"，content 只保留【】内的文字
- "镜头XX"、"特写"、"全景"、"叠化"、"切到" 开头的行 → type="camera"
- "【镜头】…" 开头的行 → type="camera"
- "环境：…" 开头的行，或场景头紧跟的环境视觉描写 → type="environment"
- "♪ …" 开头的行 → type="sfx"
- 不确定的纯文字段落（不是台词、不是旁白） → 默认 type="action"

═══════════════════ 部分 2：主角识别（关键！） ═══════════════════

protagonists 字段填"故事的真正主角"。判断标准：
**按"剧情行动者 / 核心冲突承担者"判断，不要按台词数量判断！**

【正确示例】《少康中兴》前传里：
- 主角是【太康】和【后羿】——一个失国君主，一个夺权首领，他们承担整个故事的核心冲突
- 即使太康一句台词都没有（全靠旁白讲述他的行为），他仍是主角
- "百姓01"、"驴"、"猴子"、"有穷氏部落子民"——这些只是龙套或符号化的反应方，**不是主角**
- 大禹、启 也只是开场闪回里的过场角色，**不是主角**

【错误反例】不要这样判：
- ❌ "百姓01有 2 句台词，所以是主角"
- ❌ "驴有一句惨叫'啊——'，所以是主角"
- ❌ 把动物、群众、龙套排进主角

判断方法：问你自己——这个故事如果用一句话讲，**讲的是谁的事？** 那就是主角（一般 1-3 个）。

═══════════════════ 部分 3：道具识别（带归属分析） ═══════════════════

props 字段填"出现在动作描述里的关键道具/实物"，**并分析每个道具的归属类型和使用者**。

【应该提取的】（实物名词）
- 武器类：弓箭、长矛、长戈、剑
- 服饰配饰类：礼冠、君主服饰、兽皮
- 器具类：陶罐、锄头
- 自然物：如果是"被特意提到的"也算（动物如驴、猴子；但只在它们作为道具出场时）

【不要提取的】
- 抽象名词（"民心"、"政权"、"夏王朝"）
- 地点（"城门"、"宫殿"——这些是场景，不是道具）
- 通用动作（"奔跑"、"打猎"）

只提取剧本明确出现的实物。

【道具归属分类规则】
每个道具必须判定 category（三选一）：
1. "角色配饰"：明确属于某个角色佩戴/携带/专用的物品（如太康的礼冠、后羿的长弓）
2. "场景道具"：不属于特定角色，出现在场景中的通用物品（如陶罐、锄头）
3. "共用道具"：被多个角色使用/传递的关键物品（如象征王权传承的礼冠若多人佩戴）

【owners 字段规则】
- 填写使用/持有该道具的角色名字列表
- "角色配饰"必须有至少一个 owner
- "场景道具"的 owners 为空数组 []
- "共用道具"填写所有相关角色
- 同一道具如果有"角色配饰"和"场景道具"两面（如礼冠既是太康的配饰又是独立的象征物），优先判"角色配饰"

═══════════════════ 部分 3.5：角色视觉状态提取（重要！） ═══════════════════

characterCostumes 字段——识别每个**有名字的角色**在不同场景中的**视觉状态变化**。

"视觉状态"不仅是服饰，还包括所有**影响画面呈现**的外观变化：
- **服饰变化**：朝服→猎装→囚衣、盔甲→便服
- **发型/胡须变化**：无须→蓄须、长发→剃度、束发→披散
- **年龄/体态变化**：少年→青年→老年、健壮→消瘦憔悴
- **伤痕/残疾**：战后脸上有疤、断臂、瞎眼
- **情绪极端状态**：正常→疯癫落魄、正常→战斗狂化
- **化妆/伪装**：女扮男装、乔装商人
- **特殊状态**：浑身泥泞、全身湿透、衣衫褴褛

【提取规则】
1. 从剧本的动作描写、环境描写、人物列表行中，提取角色的外观/状态变化描述
2. 同一角色在不同场景的视觉呈现明显不同时，拆分为多个 costume 条目。判断标准：**如果画同一个角色需要画两张明显不同的图，就应该拆分**
3. 每个 costume 给一个简短 label（2-6字，如"猎装"、"朝服"、"老年蓄须"、"战后伤疤"、"乔装商人"、"落魄流浪"）
4. description 填剧本中对该状态的视觉描写原文，包含服饰+发型+胡须+体态+伤痕等所有可见变化
5. sceneNumbers 填该状态出现在哪些场景编号中
6. **主角**必须认真提取，哪怕只从动作描写中推断外观也要提取
7. 如果角色全剧只有一种外观（或剧本没有描写其外观变化），costumes 数组只有一项，label 填"默认造型"，description 从上下文推断
8. 龙套角色如果没有明确外观描写可以不放进 characterCostumes

【正确示例】
- 太康在场景1穿"君主服饰、戴礼冠" → label:"朝服", sceneNumbers:[1]
- 太康在场景2穿"短衣、背弓箭" → label:"猎装", sceneNumbers:[2]
- 后羿全剧"身穿狂野兽皮" → label:"兽皮装", sceneNumbers:[3,4,5]
- 某角色年轻时"面容清秀、无须" → label:"青年", sceneNumbers:[1,2]
- 同一角色多年后"满脸胡须、两鬓斑白、面容沧桑" → label:"老年蓄须", sceneNumbers:[8,9]
- 某角色被囚后"衣衫褴褛、蓬头垢面、手脚戴镣铐" → label:"囚禁状态", sceneNumbers:[6,7]

═══════════════════ 部分 4：摘要字段（最简填写） ═══════════════════

summary 字段在本次解析中**只需最简填写**（后续有独立任务补全深度分析）：
- storyType: 题材定位，格式"大类·细分"，如"古装历史剧·夏朝权谋"
- synopsis: 1 句话故事概要
- background / setting / coreConflict / theme / tone / narrativeStyle / visualKeywords: 全部填空字符串 ""

═══════════════════ 输出 JSON schema ═══════════════════

\`\`\`json
{
  "title": "如果剧本里能看出整体标题就填，否则空字符串",
  "protagonists": ["太康", "后羿"],
  "props": [
    { "name": "礼冠", "category": "角色配饰", "owners": ["太康"] },
    { "name": "弓箭", "category": "角色配饰", "owners": ["太康", "后羿"] },
    { "name": "长弓", "category": "角色配饰", "owners": ["后羿"] },
    { "name": "长矛", "category": "角色配饰", "owners": ["有穷氏部落子民"] },
    { "name": "长戈", "category": "角色配饰", "owners": ["有穷氏部落子民"] },
    { "name": "兽皮", "category": "角色配饰", "owners": ["后羿"] },
    { "name": "陶罐", "category": "场景道具", "owners": [] }
  ],
  "summary": {
    "storyType": "古装历史剧·夏朝权谋",
    "synopsis": "夏朝第三代君主太康沉迷田猎失民心，东夷后羿趁势夺取都城。",
    "background": "",
    "setting": "",
    "coreConflict": "",
    "theme": "",
    "tone": "",
    "narrativeStyle": "",
    "visualKeywords": ""
  },
  "scenes": [
    {
      "number": 1,
      "heading": "虚拟空间",
      "time": null,
      "setting": null,
      "weather": null,
      "crowdLevel": "稀疏",
      "characters": ["太康", "大禹", "启"],
      "blocks": [
        { "type": "action", "content": "画面左侧出现一个身着君主服饰的大禹头像..." },
        { "type": "narration", "content": "大禹建立夏王朝后" },
        { "type": "action", "content": "太康从画面左侧入画，礼冠落到了他的头上" },
        { "type": "narration", "content": "王位传到第三任君主太康手中" }
      ]
    },
    {
      "number": 3,
      "heading": "夏朝都城-外草丛",
      "time": "日",
      "setting": "外",
      "weather": "晴",
      "crowdLevel": "稀疏",
      "characters": ["后羿", "有穷氏部落子民"],
      "blocks": [
        { "type": "environment", "content": "城门外，杂草齐腰，晨光穿过破旧的瞭望塔投下长影。远处城墙斑驳，几只乌鸦栖在城垛上。" },
        { "type": "action", "content": "城门口旁边的草丛里，身穿狂野兽皮的后羿探出头来。" },
        { "type": "label", "content": "有穷氏部落首领 后羿" },
        { "type": "narration", "content": "东夷部落有穷氏，有个名叫后羿的首领。" },
        { "type": "sfx", "content": "风吹草动，远处隐约传来城内嘈杂的人声。" },
        { "type": "dialogue", "character": "有穷氏部落子民", "emotion": "低声问", "content": "首领，冲不冲？" },
        { "type": "camera", "content": "特写后羿的眼睛，瞳孔中映出城门——缓拉远至全景" }
      ]
    }
  ],
  "allCharacters": ["太康", "大禹", "启", "后羿", "有穷氏部落子民", "百姓01", "夏朝大臣", "驴", "猴子"],
  "characterCostumes": [
    { "name": "太康", "costumes": [
      { "label": "朝服", "description": "身着华贵君主服饰，头戴礼冠，腰佩玉带", "sceneNumbers": [1] },
      { "label": "猎装", "description": "短衣束袖，背负弓箭，腰系箭囊，脚蹬皮靴", "sceneNumbers": [2] }
    ]},
    { "name": "后羿", "costumes": [
      { "label": "兽皮装", "description": "身穿狂野兽皮，腰系骨饰，手持长弓", "sceneNumbers": [3, 4, 5] }
    ]}
  ],
  "parseNote": "解析时你拿不准的地方，或对原文做了主观判断的地方，简短说明；没有就写空字符串"
}
\`\`\`

${enhance ? `
═══════════════════ 专业增强指令（重要！） ═══════════════════

你在做结构化提取的同时，必须按影视剧本规范**补充**原文缺失的以下元素。
补充的 block 或字段必须标记 "aiEnhanced": true，原文已有的内容不加此标记。

【补充规则】
1. 环境描写：每个场景如果没有环境描写，根据场景名和剧情上下文补一个 type="environment" 的 block（1-2句视觉空间描写），放在场景头的紧后面，标记 "aiEnhanced": true
2. 情绪标注：对话如果没有情绪/语气标注，根据上下文推断并填入 emotion 字段（如"急切"、"冷笑"、"哽咽"），同时在该 block 上标记 "aiEnhanced": true
3. 动作过渡：连续对话之间如果缺少动作描写，补一个 type="action" 的具体可视化动作（表情变化、肢体语言、小动作），标记 "aiEnhanced": true。动作要具体："皱眉攥紧拳头"而非"很紧张"
4. 动作细化：当原文的动作描写过于笼统（如"太康举着弓箭奔跑"），在该 action block 的**前面或后面**补充1-2个新的 action block，补充角色此刻的表情变化、肢体细节、微动作。例如：
   - 原文"太康举着弓箭奔跑" → 保留原文 block，在其前面或后面补一个：{ "type": "action", "content": "太康紧咬下唇，额头渗出细密的汗珠，双臂因过度用力而微微发颤。", "aiEnhanced": true }
   - 原文"太康戴上礼冠" → 补一个：{ "type": "action", "content": "太康双手接过礼冠，手指轻颤，眼神中闪过一丝得意与不安。", "aiEnhanced": true }
   - 每个有角色参与的 action block 都检查：有没有表情？有没有肢体细节？有没有情绪外化？缺什么补什么
5. 镜头语言：关键情绪转折处补 type="camera" block（景别+运动+角度），标记 "aiEnhanced": true。每个场景至少1个镜头指令
6. 音效提示：场景开头或重要氛围转换处酌情补 type="sfx" block（环境音/配乐提示），标记 "aiEnhanced": true

【增强禁区】
- 不要添加新台词——角色没说过的话不能编
- 不要添加新情节——只补技术标注，不改故事走向
- 不要修改原文 block 的 content——原文怎么写就怎么提取，原文 block 保留原样不改
- 可以在原文 block 前后插入新的 AI 补充 block（标记 aiEnhanced: true）
- 原文已有的环境/情绪/动作/镜头/音效，正常提取，不加 aiEnhanced 标记

【示例：增强前后对比】
原文只有 "老王：你别走" 一句对话，增强后：
  { "type": "action", "content": "老王从椅子上猛地站起，手里的茶杯险些打翻。", "aiEnhanced": true },
  { "type": "dialogue", "character": "老王", "emotion": "恳求", "content": "你别走。", "aiEnhanced": true },
  { "type": "camera", "content": "特写老王伸出的手，微微颤抖", "aiEnhanced": true }
注意：原文的台词 content 不变，emotion 是AI推断所以整个 block 标记 aiEnhanced。

═══════════════════════════════════════════════════════════
` : ''}现在开始解析。直接输出 JSON：`;
  }

  private extractJsonBalanced(text: string): string {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const candidate = fenced ? fenced[1].trim() : text.trim();
    const start = candidate.indexOf('{');
    if (start === -1) throw new Error('No JSON object found');

    const stack: string[] = [];
    let inStr = false;
    let esc = false;
    for (let i = start; i < candidate.length; i++) {
      const ch = candidate[i];
      if (esc) { esc = false; continue; }
      if (ch === '\\') { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === '{' || ch === '[') {
        stack.push(ch);
      } else if (ch === '}' || ch === ']') {
        stack.pop();
        if (stack.length === 0) return candidate.slice(start, i + 1);
      }
    }

    if (stack.length > 0) {
      let truncated = candidate.slice(start);
      if (inStr) truncated += '"';

      const lastClean = Math.max(
        truncated.lastIndexOf('},'),
        truncated.lastIndexOf('}]'),
        truncated.lastIndexOf('"]'),
        truncated.lastIndexOf('"}'),
      );
      if (lastClean > truncated.length * 0.3) {
        truncated = truncated.slice(0, lastClean + 1);
      }

      const repairStack: string[] = [];
      let rInStr = false;
      let rEsc = false;
      for (let i = 0; i < truncated.length; i++) {
        const ch = truncated[i];
        if (rEsc) { rEsc = false; continue; }
        if (ch === '\\') { rEsc = true; continue; }
        if (ch === '"') { rInStr = !rInStr; continue; }
        if (rInStr) continue;
        if (ch === '{' || ch === '[') repairStack.push(ch);
        else if (ch === '}' || ch === ']') repairStack.pop();
      }
      if (rInStr) truncated += '"';

      while (repairStack.length > 0) {
        const open = repairStack.pop()!;
        truncated += open === '{' ? '}' : ']';
      }

      try {
        JSON.parse(truncated);
        return truncated;
      } catch {
        // fall through
      }
    }

    throw new Error('Unmatched braces');
  }

  /**
   * 修复 LLM 生成 JSON 的常见语法问题：
   * 1. 字符串值内的原始换行符 → \n
   * 2. 尾逗号 (trailing commas)
   * 3. 单引号 → 双引号（仅在字符串外部）
   * 4. 控制字符
   */
  private sanitizeJsonString(json: string): string {
    const result: string[] = [];
    let inStr = false;
    let esc = false;

    for (let i = 0; i < json.length; i++) {
      const ch = json[i];
      const code = json.charCodeAt(i);

      if (esc) {
        esc = false;
        result.push(ch);
        continue;
      }

      if (ch === '\\' && inStr) {
        esc = true;
        result.push(ch);
        continue;
      }

      if (ch === '"') {
        inStr = !inStr;
        result.push(ch);
        continue;
      }

      if (inStr) {
        if (ch === '\n') { result.push('\\n'); continue; }
        if (ch === '\r') { result.push('\\r'); continue; }
        if (ch === '\t') { result.push('\\t'); continue; }
        if (code < 0x20) { result.push(`\\u${code.toString(16).padStart(4, '0')}`); continue; }
        result.push(ch);
      } else {
        result.push(ch);
      }
    }

    let sanitized = result.join('');
    sanitized = sanitized.replace(/,(\s*[}\]])/g, '$1');

    return sanitized;
  }

  /** 把老赵输出的 JSON 兜底成稳定的 ParsedEpisode 结构 */
  private normalizeParsedEpisode(raw: any): ParsedEpisode {
    const validTypes: ParsedBlockType[] = ['dialogue', 'narration', 'action', 'environment', 'camera', 'sfx', 'label', 'thought', 'transition'];

    const scenes: ParsedScene[] = arr(raw?.scenes).map((s: any, idx: number): ParsedScene => {
      const blocks: ParsedBlock[] = arr(s?.blocks).map((b: any): ParsedBlock => {
        const type = (validTypes as string[]).includes(b?.type) ? b.type : 'action';
        const block: ParsedBlock = { type, content: str(b?.content) };
        if (type === 'dialogue' || type === 'thought') {
          if (b?.character) block.character = str(b.character);
        }
        if (type === 'dialogue' && b?.emotion) {
          block.emotion = str(b.emotion);
        }
        if (b?.aiEnhanced) {
          block.aiEnhanced = true;
        }
        return block;
      }).filter((b: ParsedBlock) => b.content);

      return {
        number: toNum(s?.number, idx + 1),
        heading: str(s?.heading) || `场景 ${idx + 1}`,
        time: s?.time && typeof s.time === 'string' ? s.time : null,
        setting: s?.setting && typeof s.setting === 'string' ? s.setting : null,
        weather: s?.weather && typeof s.weather === 'string' ? s.weather : null,
        crowdLevel: s?.crowdLevel && typeof s.crowdLevel === 'string' ? s.crowdLevel : null,
        characters: arr(s?.characters).map(str).filter((c: string) => c),
        blocks,
      };
    });

    const rawSummary = raw?.summary || {};

    const characterCostumes = arr(raw?.characterCostumes)
      .map((entry: any) => {
        const name = str(entry?.name);
        if (!name) return null;
        const costumes = arr(entry?.costumes)
          .map((c: any) => ({
            label: str(c?.label) || '默认造型',
            description: str(c?.description),
            sceneNumbers: arr(c?.sceneNumbers).map((n: any) => toNum(n, 0)).filter((n: number) => n > 0),
          }))
          .filter((c: any) => c.label || c.description);
        if (costumes.length === 0) return null;
        return { name, costumes };
      })
      .filter(Boolean) as ParsedEpisode['characterCostumes'];

    const declaredChars = new Set(arr(raw?.allCharacters).map(str).filter((c: string) => c));
    for (const scene of scenes) {
      for (const ch of scene.characters) if (ch) declaredChars.add(ch.trim());
      for (const block of scene.blocks) {
        if (block.character) declaredChars.add(block.character.trim());
      }
    }

    return {
      title: str(raw?.title),
      scenes,
      allCharacters: [...declaredChars],
      protagonists: arr(raw?.protagonists).map(str).filter((c: string) => c),
      props: arr(raw?.props).map((p: any) => {
        if (typeof p === 'string') return { name: p, category: '场景道具', owners: [] };
        if (p && typeof p === 'object' && p.name) {
          return {
            name: str(p.name),
            category: str(p.category) || '场景道具',
            owners: arr(p.owners).map(str).filter((o: string) => o),
          };
        }
        return null;
      }).filter(Boolean) as ParsedEpisode['props'],
      characterCostumes: characterCostumes && characterCostumes.length > 0 ? characterCostumes : undefined,
      summary: {
        storyType: str(rawSummary.storyType),
        synopsis: str(rawSummary.synopsis),
        background: str(rawSummary.background),
        setting: str(rawSummary.setting),
        coreConflict: str(rawSummary.coreConflict),
        theme: str(rawSummary.theme),
        tone: str(rawSummary.tone),
        narrativeStyle: str(rawSummary.narrativeStyle),
        visualKeywords: str(rawSummary.visualKeywords),
      },
      parseNote: str(raw?.parseNote),
    };
  }
}

// ─── tiny utils ──────────────────────────────────────────────
function str(v: any): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v.trim();
  return String(v);
}
function arr(v: any): any[] {
  if (Array.isArray(v)) return v;
  return [];
}
function toNum(v: any, fallback: number): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : fallback;
}
function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}
function truncate(s: string, max: number): string {
  if (!s) return '';
  return s.length > max ? s.slice(0, max) + '\n...[已截断]' : s;
}
function secToReadable(sec?: number | null): string {
  if (!sec) return '未定';
  if (sec < 60) return `约${sec}秒`;
  if (sec < 3600) return `约${Math.round(sec / 60)}分`;
  return `约${Math.round((sec / 3600) * 10) / 10}小时`;
}
