/**
 * ContentDefinition —— 平台的"内容描述"核心数据结构
 *
 * 设计原则：
 * - 完全用户自定义，不预设"形态"枚举（短剧/电影/连续剧）
 * - 所有字段可空，AI 可基于用户的自由描述自动推断
 * - 任意组合都合法：30 秒抖音、5 分钟微电影、90 分钟电影、100 集长剧
 * - 平台所有 Agent / Pipeline 行为最终由这个对象 + complexityScore 决定
 */

/** 节奏分级：从极快（抖音爆款）到史诗感（长镜头电影） */
export type NarrativePace = 'ultra_fast' | 'fast' | 'medium' | 'slow' | 'epic';

/** 多集叙事结构：独立单元 / 连贯剧情 / 同主题不同故事 / 让 AI 自动决定 */
export type EpisodeStructure = 'standalone' | 'serial' | 'anthology' | 'auto';

/** 画幅：预设几种常见值，并支持完全自定义 */
export type AspectRatioValue = '9:16' | '16:9' | '4:3' | '21:9' | { customW: number; customH: number };

/**
 * 用户对要创作的内容的描述。所有字段皆可空。
 *
 * 用户体验：
 * 1. 用户在新建项目时主要填 rawUserDescription（自由文本）
 * 2. 编剧老赵接手后自动从描述中解析出尽可能多的字段填入此对象
 * 3. 用户随时可在 Story Bible 中修改任意字段
 */
export interface ContentDefinition {
  /** 总时长（秒）。null 表示让 AI 决定。例 30=抖音短视频，180000=100 集 30 分钟连续剧 */
  totalDurationSec?: number | null;

  /** 集数。1=单部作品，N=多集。null 表示让 AI 决定 */
  episodeCount?: number | null;

  /** 平均单集时长（秒）。冗余字段，方便不同口径计算 */
  avgEpisodeDurationSec?: number | null;

  /** 画幅 */
  aspectRatio?: AspectRatioValue | null;

  /** 叙事节奏 */
  narrativePace?: NarrativePace | null;

  /** 多集结构（仅 episodeCount > 1 时有意义） */
  episodeStructure?: EpisodeStructure | null;

  /** 调性（自由文本，AI 理解，如 "温暖治愈" / "冷峻悬疑" / "黑色幽默"） */
  tone?: string | null;

  /** 类型标签（如 ["都市", "甜宠"]、["科幻", "硬核"]、["古装", "权谋"]） */
  genres?: string[] | null;

  /** 用户的其他特殊要求（自由结构，AI 与各 Agent 都会读取） */
  customConstraints?: Record<string, unknown> | null;
}

/**
 * 复杂度画像 —— 由复杂度评估器从 ContentDefinition 计算得出
 *
 * 平台用它来决策：
 * - 用哪种 Bible 模板（minimal / standard / comprehensive）
 * - 走哪条 Pipeline 分支
 * - 调度哪些 Agent（基础 5 个 + 复杂度高时追加）
 * - 是否启用季度规划 / 三幕剧 / 连贯性监督等高级机制
 */
export interface ComplexityProfile {
  /** 综合复杂度分数：0~1，越大越复杂 */
  score: number;

  /** 时长档位：micro <60s, short <600s, medium <1800s, feature <7200s, epic >=7200s */
  durationTier: 'micro' | 'short' | 'medium' | 'feature' | 'epic';

  /** 集数档位：single=1, mini=2-6, standard=7-15, long=16-50, mega=51+ */
  episodeTier: 'single' | 'mini' | 'standard' | 'long' | 'mega';

  /** Bible 模板推荐 */
  recommendedBibleTemplate: 'minimal' | 'standard' | 'comprehensive';

  /** 推荐启用的高级特性 */
  features: {
    threeActStructure: boolean;
    seasonPlanning: boolean;
    continuitySupervision: boolean;
    scriptDoctor: boolean;
    showrunner: boolean;
  };
}

/**
 * 从旧字段（visualStyle/aspectRatio/episodeDuration/episodeCount）构造 ContentDefinition。
 * 用于向后兼容：老前端调用 createProject 时不带 contentDef，由 service 层补齐。
 */
export interface LegacyProjectFields {
  aspectRatio?: string;
  episodeDuration?: string; // '1min' / '7min'
  episodeCount?: number;
  userPrompt?: string;
}

/** 把 '1min' / '7min' / '3s' 这种字符串转成秒数 */
export function parseDurationStringToSec(s?: string): number | null {
  if (!s) return null;
  const m = /^(\d+(?:\.\d+)?)\s*(s|sec|秒|m|min|分|分钟|h|hr|小时)?$/i.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = (m[2] || 'min').toLowerCase();
  if (['s', 'sec', '秒'].includes(unit)) return n;
  if (['h', 'hr', '小时'].includes(unit)) return n * 3600;
  return n * 60;
}

export function buildContentDefFromLegacy(legacy: LegacyProjectFields): ContentDefinition {
  const avg = parseDurationStringToSec(legacy.episodeDuration);
  const count = legacy.episodeCount ?? null;
  return {
    totalDurationSec: avg != null && count != null ? avg * count : null,
    episodeCount: count,
    avgEpisodeDurationSec: avg,
    aspectRatio: (legacy.aspectRatio as AspectRatioValue) ?? null,
    narrativePace: null,
    episodeStructure: count && count > 1 ? 'serial' : 'standalone',
    tone: null,
    genres: null,
    customConstraints: null,
  };
}
