import {
  ContentDefinition,
  ComplexityProfile,
} from './content-definition.types';

/**
 * 复杂度评估器 —— 纯函数，无副作用，不依赖 LLM
 *
 * 输入：用户的 ContentDefinition
 * 输出：复杂度画像，平台据此自动决策 Bible 模板/Pipeline 分支/Agent 阵容
 *
 * 算法思路（启发式 + 经验权重）：
 *   时长占 40%，集数占 30%，结构复杂性占 20%，自定义约束占 10%
 *   未提供的字段按"中等"假设，避免极端值
 */
export class ComplexityEvaluator {
  evaluate(def: ContentDefinition | null | undefined): ComplexityProfile {
    const safe: ContentDefinition = def ?? {};

    const duration = this.normalizeDuration(safe.totalDurationSec, safe.avgEpisodeDurationSec, safe.episodeCount);
    const episodes = safe.episodeCount ?? 1;

    const durationTier = this.classifyDuration(duration);
    const episodeTier = this.classifyEpisodes(episodes);

    const score = this.computeScore({
      duration,
      episodes,
      structure: safe.episodeStructure ?? 'auto',
      pace: safe.narrativePace ?? 'medium',
      constraintCount: safe.customConstraints ? Object.keys(safe.customConstraints).length : 0,
    });

    return {
      score,
      durationTier,
      episodeTier,
      recommendedBibleTemplate: this.recommendBible(score, durationTier, episodeTier),
      features: {
        threeActStructure: duration >= 1800 && episodes === 1,
        seasonPlanning: episodes >= 16 && safe.episodeStructure !== 'standalone' && safe.episodeStructure !== 'anthology',
        continuitySupervision: episodes >= 5,
        scriptDoctor: score >= 0.6,
        showrunner: episodes >= 10 && (safe.episodeStructure === 'serial' || safe.episodeStructure === 'auto'),
      },
    };
  }

  /** 推断总时长：优先 totalDurationSec，否则用 avg * count */
  private normalizeDuration(total?: number | null, avg?: number | null, count?: number | null): number {
    if (total && total > 0) return total;
    if (avg && avg > 0 && count && count > 0) return avg * count;
    if (avg && avg > 0) return avg;
    return 60;
  }

  private classifyDuration(sec: number): ComplexityProfile['durationTier'] {
    if (sec < 60) return 'micro';
    if (sec < 600) return 'short';
    if (sec < 1800) return 'medium';
    if (sec < 7200) return 'feature';
    return 'epic';
  }

  private classifyEpisodes(n: number): ComplexityProfile['episodeTier'] {
    if (n <= 1) return 'single';
    if (n <= 6) return 'mini';
    if (n <= 15) return 'standard';
    if (n <= 50) return 'long';
    return 'mega';
  }

  private computeScore(input: {
    duration: number;
    episodes: number;
    structure: NonNullable<ContentDefinition['episodeStructure']>;
    pace: NonNullable<ContentDefinition['narrativePace']>;
    constraintCount: number;
  }): number {
    const durationScore = Math.min(1, Math.log10(Math.max(input.duration, 30)) / Math.log10(180000));
    const episodeScore = Math.min(1, Math.log10(Math.max(input.episodes, 1) + 1) / Math.log10(101));
    const structureScore = input.structure === 'serial' ? 1 : input.structure === 'anthology' ? 0.6 : input.structure === 'standalone' ? 0.3 : 0.5;
    const constraintScore = Math.min(1, input.constraintCount / 5);

    const raw = durationScore * 0.4 + episodeScore * 0.3 + structureScore * 0.2 + constraintScore * 0.1;
    return Math.round(raw * 100) / 100;
  }

  private recommendBible(
    score: number,
    duration: ComplexityProfile['durationTier'],
    episodes: ComplexityProfile['episodeTier'],
  ): ComplexityProfile['recommendedBibleTemplate'] {
    if (duration === 'micro' || duration === 'short') return 'minimal';
    if (episodes === 'long' || episodes === 'mega' || duration === 'epic') return 'comprehensive';
    if (score >= 0.55) return 'comprehensive';
    if (score >= 0.3) return 'standard';
    return 'minimal';
  }
}
