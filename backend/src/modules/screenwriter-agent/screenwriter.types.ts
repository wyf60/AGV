/**
 * ScreenwriterAgent 公共类型
 *
 * 把"老赵"作为产品里的一个 Agent 来对待——每个方法都有明确的输入、输出契约。
 * 这些类型也是前端的展示契约。
 */

import type {
  Worldview,
  CharacterBio,
  Relationship,
  EpisodeOutline,
  ActStructure,
} from '../../entities/story-bible.entity';

/**
 * 生成 Story Bible 时老赵需要的上下文
 */
export interface BibleGenerationInput {
  /** 用户原始素材（剧本原文 或 一段想法描述） */
  rawSource: string;
  /** 是否是上传的剧本（true）还是用户口述的想法（false） */
  hasOriginalScript: boolean;
  /** 编剧老赵之前做的 intake 分析 */
  intakeAnalysis: any;
  /** 内容定义（集数、时长、形态等） */
  contentDef: any;
  /** 项目名（可选） */
  projectName?: string;
}

/**
 * 老赵起草 Bible 的输出结构
 */
export interface DraftedBible {
  logline: string;
  worldview: Worldview;
  tone: string;
  themes: string[];
  forbidden: string[];
  characters: CharacterBio[];
  relationships: Relationship[];
  actStructure: ActStructure;
  narrativeDevices: string[];
  /** 老赵对本次起草的自述：他是怎么理解这个项目的、做了什么取舍 */
  authorNote: string;
}

/**
 * 生成全剧大纲时的上下文
 */
export interface OutlineGenerationInput {
  /** 项目名 */
  projectName: string;
  /** 创作圣经（必备） */
  bible: DraftedBible | LoadedBible;
  /** 要生成多少集 */
  episodeCount: number;
  /** 单集时长（秒）——影响 keyBeats 数量 */
  episodeDurationSec?: number;
  /** 用户原始素材摘要（用于"对照原文"） */
  rawSourceSummary?: string;
}

/** 已落库的 Bible（含人物关系等） */
export interface LoadedBible extends DraftedBible {}

/**
 * 单集扩写时的上下文
 */
export interface EpisodeWritingInput {
  /** 项目名 */
  projectName: string;
  /** 整本创作圣经 */
  bible: LoadedBible;
  /** 整剧大纲（让老赵知道这集前后是什么） */
  fullOutline: EpisodeOutline[];
  /** 当前要写的集编号 */
  episodeNumber: number;
  /** 是否有用户提供的原文素材（如果有要参考） */
  originalContentForEpisode?: string;
  /** 单集目标字数（基于时长推算） */
  targetWordCount?: number;
}

// ═══════════════════════════════════════════════════════════════════
// 剧本解析（parseScript）—— 老赵的"语义级结构化提取"输出
//
// 老赵直接读 markdown / 纯文本剧本，按"分镜剧本"的所有特征
// 输出统一的 ParsedEpisode 结构。整份剧本被当作 1 集来解析，
// 集内的多个场景在 ParsedEpisode.scenes 数组里。
// ═══════════════════════════════════════════════════════════════════

/** 剧本块的语义类型——比规则引擎更细致 */
export type ParsedBlockType =
  | 'dialogue'      // 角色台词（含可选 emotion）
  | 'narration'     // 旁白（无具体角色，作为讲述者）
  | 'action'        // 动作 / 场景描述（"太康举着弓箭奔跑"）
  | 'environment'   // 环境描写（场景开头的视觉描写——光线/天气/空间/氛围）
  | 'camera'        // 画面 / 镜头指令（"镜头反打——"、"特写"、"远景"）
  | 'sfx'           // 音效 / 音乐提示（"♪ 远处传来狗吠"）
  | 'label'         // 屏幕标签 / 字幕（"出人名标签【...】"）
  | 'thought'       // 内心独白
  | 'transition';   // 转场标记（"切到"、"叠化"、空行分隔等）

/** 剧本中的一个块（一句台词、一段动作等）*/
export interface ParsedBlock {
  type: ParsedBlockType;
  content: string;
  /** type === 'dialogue' | 'thought' 时有值 */
  character?: string;
  /** type === 'dialogue' 且原文有【】或（）情绪标注时有值 */
  emotion?: string;
  /** true = 此 block 或其 emotion 字段由 AI 增强补充，非原文内容 */
  aiEnhanced?: boolean;
}

/** 剧本中的一个场景 */
export interface ParsedScene {
  /** 场景序号，按原剧本里的标号取（"1. xxx" → 1） */
  number: number;
  /** 场景标题原文（"日 外 山林猎场"或"虚拟空间"） */
  heading: string;
  /** 时间维度：日 / 夜 / 晨 / 暮 / null */
  time: string | null;
  /** 空间维度：内 / 外 / null */
  setting: string | null;
  /** 天气/氛围：晴 / 阴 / 雨 / 雪 / 雾 / 风沙 / null */
  weather?: string | null;
  /** 人群密度：空旷 / 稀疏 / 适中 / 密集 / 拥挤 / null */
  crowdLevel?: string | null;
  /** 这场出现的角色名（去重） */
  characters: string[];
  /** 这场里的所有块，保持原剧本顺序 */
  blocks: ParsedBlock[];
}

/** 整份剧本被老赵解析成的结构 */
export interface ParsedEpisode {
  /** 整份剧本的总标题（如果识别得出，否则空） */
  title?: string;
  /** 全剧场景列表，按原文顺序 */
  scenes: ParsedScene[];
  /** 全剧出现过的所有角色名（去重） */
  allCharacters: string[];
  /**
   * 老赵识别出的"主角"——按剧情行动者判断（推动剧情、面临核心冲突），
   * 不按台词数。例如《少康中兴》里太康一句台词都没有但仍是主角。
   */
  protagonists: string[];
  /** 老赵识别出的关键道具列表（带归属分析） */
  props: Array<{
    name: string;
    category: string; // '角色配饰' | '场景道具' | '共用道具'
    owners: string[]; // 使用/持有该道具的角色名
  }>;
  /**
   * 角色服饰提取——识别每个角色在不同场景中的穿着变化。
   * 主角通常有多套服饰（猎装、朝服、便服等），配角/龙套可能只有一套。
   */
  characterCostumes?: Array<{
    name: string;
    costumes: Array<{
      label: string;
      description: string;
      sceneNumbers: number[];
    }>;
  }>;
  /** 故事摘要——专业编剧级别的深度分析 */
  summary: {
    /** 题材定位，格式"大类·细分" */
    storyType: string;
    /** 3-5 句话的故事梗概：主角→困境→选择→结果→悬念 */
    synopsis: string;
    /** 时代背景与社会环境 */
    background: string;
    /** 视觉空间概述 */
    setting: string;
    /** 核心戏剧冲突 */
    coreConflict: string;
    /** 主题表达 */
    theme: string;
    /** 情感基调（3-5 个关键词） */
    tone: string;
    /** 叙事手法特点 */
    narrativeStyle: string;
    /** 面向美术的视觉关键词（5-8 个） */
    visualKeywords: string;
  };
  /** 老赵对本次解析的自述：哪些地方拿不准、哪些地方做了主观判断 */
  parseNote?: string;
}

/**
 * 单集自检的输出结构
 */
export interface SelfReviewResult {
  /** 总体评分 0-10 */
  score: number;
  /** 是否通过老赵的"放行线" */
  passed: boolean;
  /** 发现的具体问题 */
  issues: Array<{
    severity: 'high' | 'medium' | 'low';
    category: 'character_oop' | 'logic_break' | 'world_violation' | 'tone_mismatch' | 'pace' | 'dialogue_quality' | 'other';
    description: string;
  }>;
  /** 一句话总评 */
  summary: string;
}
