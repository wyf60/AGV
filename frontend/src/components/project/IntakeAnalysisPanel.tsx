"use client";

import { useState } from "react";
import { ChevronDown, AlertTriangle, HelpCircle, RefreshCw, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { api, type IntakeAnalysisResult } from "@/lib/api";

/**
 * IntakeAnalysisPanel —— 项目页头部的「老赵的分析」折叠卡片
 *
 * 让用户在项目的整个生命周期里，都能持续看到编剧老赵当初对这个项目的判断。
 * 默认折叠，点击展开。支持"重新分析"。
 */

interface Props {
  projectId: string;
  analysis: IntakeAnalysisResult | null | undefined;
  rawUserDescription?: string | null;
  onUpdated?: () => void;
}

const PACE_LABELS: Record<string, string> = {
  ultra_fast: "极快",
  fast: "快",
  medium: "中",
  slow: "慢",
  epic: "史诗",
};
const STRUCTURE_LABELS: Record<string, string> = {
  standalone: "独立单部",
  serial: "连贯多集",
  anthology: "同主题不同故事",
};

export function IntakeAnalysisPanel({ projectId, analysis, rawUserDescription, onUpdated }: Props) {
  const [open, setOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  if (!analysis) return null;

  const def = analysis.inferredContentDef || ({} as any);
  const warningCount = analysis.warnings?.length || 0;
  const highCount = analysis.warnings?.filter((w) => w.severity === "high").length || 0;

  async function handleReanalyze(e: React.MouseEvent) {
    e.stopPropagation();
    if (!rawUserDescription) {
      setError("找不到原始素材，无法重新分析");
      return;
    }
    setRefreshing(true);
    setError("");
    try {
      const fresh = await api.analyzeIntake(rawUserDescription);
      await api.updateProject(projectId, { intakeAnalysis: fresh } as any);
      onUpdated?.();
    } catch (err: any) {
      setError(err.message || "重新分析失败");
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="mb-4 overflow-hidden rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50/60 to-purple-50/60">
      {/* 折叠头 */}
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-white/40"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-sm font-bold text-white shadow">
          赵
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-800">
            编剧老赵当初的分析
            {warningCount > 0 && (
              <span
                className={cn(
                  "ml-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs",
                  highCount > 0
                    ? "bg-red-100 text-red-700"
                    : "bg-amber-100 text-amber-700",
                )}
              >
                <AlertTriangle className="h-3 w-3" />
                {warningCount} 条提醒
              </span>
            )}
          </p>
          {!open && analysis.firstImpression?.coreConflict && (
            <p className="mt-0.5 truncate text-xs text-gray-500">
              {analysis.firstImpression.coreConflict}
            </p>
          )}
        </div>
        {open && rawUserDescription && (
          <button
            type="button"
            onClick={handleReanalyze}
            disabled={refreshing}
            className="flex shrink-0 items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-1 text-xs text-indigo-600 transition-colors hover:bg-indigo-50 disabled:opacity-60"
            title="让老赵基于当前素材重新分析一遍"
          >
            {refreshing ? (
              <>
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>分析中...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-3 w-3" />
                <span>重新分析</span>
              </>
            )}
          </button>
        )}
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-gray-400 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {error && (
        <div className="border-t border-red-100 bg-red-50/60 px-4 py-2 text-xs text-red-700">{error}</div>
      )}

      {/* 展开内容 */}
      {open && (
        <div className="space-y-4 border-t border-indigo-100/60 bg-white/40 px-4 py-4">
          {/* 用户最初输入 */}
          {rawUserDescription && (
            <Section title="📝 你最初的素材">
              <p className="rounded-lg bg-white px-3 py-2 text-sm leading-relaxed text-gray-700">
                {rawUserDescription}
              </p>
            </Section>
          )}

          {/* 内容形态 */}
          <Section title="📐 老赵看到的内容形态">
            <ContentDefBadges def={def} score={analysis.complexityScore} />
          </Section>

          {/* 第一印象 */}
          {(analysis.firstImpression?.protagonist ||
            analysis.firstImpression?.coreConflict) && (
            <Section title="🎯 老赵的第一印象">
              <div className="space-y-1.5 text-sm">
                {analysis.firstImpression.protagonist && (
                  <Field label="主角" value={analysis.firstImpression.protagonist} />
                )}
                {analysis.firstImpression.coreConflict && (
                  <Field label="核心冲突" value={analysis.firstImpression.coreConflict} />
                )}
                {analysis.firstImpression.genreAndTone && (
                  <Field label="类型 / 调性" value={analysis.firstImpression.genreAndTone} />
                )}
                {analysis.firstImpression.paceSuggestion && (
                  <Field label="节奏建议" value={analysis.firstImpression.paceSuggestion} />
                )}
              </div>
            </Section>
          )}

          {/* 警告 */}
          {analysis.warnings && analysis.warnings.length > 0 && (
            <Section title="⚠️ 老赵的提醒">
              <div className="space-y-1.5">
                {analysis.warnings.map((w, i) => (
                  <WarningItem key={i} w={w} />
                ))}
              </div>
            </Section>
          )}

          {/* 缺失信息 */}
          {analysis.missingInfo && analysis.missingInfo.length > 0 && (
            <Section title="❓ 老赵想问的问题">
              <ul className="space-y-1 text-sm text-gray-700">
                {analysis.missingInfo.map((q, i) => (
                  <li key={i} className="flex gap-2">
                    <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-400" />
                    <span>{q}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {/* 下一步 */}
          {analysis.nextStepSuggestion && (
            <Section title="➡️ 老赵建议接下来">
              <p className="rounded-lg bg-indigo-50/60 px-3 py-2 text-sm leading-relaxed text-gray-800">
                {analysis.nextStepSuggestion}
              </p>
            </Section>
          )}
        </div>
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="mb-1.5 text-xs font-semibold text-gray-600">{title}</h4>
      {children}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-gray-100 bg-white px-2.5 py-1.5">
      <span className="shrink-0 text-xs font-medium text-gray-500">{label}</span>
      <span className="text-gray-800">{value}</span>
    </div>
  );
}

function WarningItem({ w }: { w: IntakeAnalysisResult["warnings"][number] }) {
  const colorMap = {
    high: "border-red-200 bg-red-50/80 text-red-900",
    medium: "border-amber-200 bg-amber-50/80 text-amber-900",
    low: "border-blue-200 bg-blue-50/80 text-blue-900",
  };
  const iconColor = {
    high: "text-red-500",
    medium: "text-amber-500",
    low: "text-blue-500",
  };
  return (
    <div className={cn("flex gap-2 rounded-md border px-2.5 py-1.5 text-sm", colorMap[w.severity])}>
      <AlertTriangle className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", iconColor[w.severity])} />
      <div className="flex-1">
        <p className="font-semibold">{w.title}</p>
        <p className="mt-0.5 leading-relaxed opacity-90">{w.detail}</p>
      </div>
    </div>
  );
}

function ContentDefBadges({
  def,
  score,
}: {
  def: any;
  score: number;
}) {
  const items: Array<{ label: string; value: string | null }> = [
    {
      label: "总时长",
      value: def.totalDurationSec ? formatDuration(def.totalDurationSec) : null,
    },
    { label: "集数", value: def.episodeCount ? `${def.episodeCount} 集` : null },
    {
      label: "单集",
      value: def.avgEpisodeDurationSec ? formatDuration(def.avgEpisodeDurationSec) : null,
    },
    { label: "画幅", value: def.aspectRatio },
    {
      label: "节奏",
      value: def.narrativePace ? PACE_LABELS[def.narrativePace] || def.narrativePace : null,
    },
    {
      label: "结构",
      value: def.episodeStructure
        ? STRUCTURE_LABELS[def.episodeStructure] || def.episodeStructure
        : null,
    },
    { label: "调性", value: def.tone },
  ];
  const known = items.filter((i) => i.value);

  return (
    <div className="rounded-lg border border-gray-100 bg-white px-3 py-2">
      {known.length === 0 ? (
        <p className="text-sm text-gray-400">老赵当初没看出明确形态</p>
      ) : (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
          {known.map((item, i) => (
            <div key={i} className="flex items-baseline gap-1.5">
              <span className="text-xs text-gray-500">{item.label}</span>
              <span className="font-medium text-gray-800">{item.value}</span>
            </div>
          ))}
        </div>
      )}
      {def.genres && def.genres.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {def.genres.map((g: string, i: number) => (
            <span
              key={i}
              className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700"
            >
              {g}
            </span>
          ))}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2 border-t border-gray-100 pt-2 text-xs text-gray-500">
        <span>复杂度</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              score < 0.3
                ? "bg-green-400"
                : score < 0.6
                  ? "bg-amber-400"
                  : "bg-red-400",
            )}
            style={{ width: `${Math.round(score * 100)}%` }}
          />
        </div>
        <span className="font-medium text-gray-700">{Math.round(score * 100)}%</span>
      </div>
    </div>
  );
}

function formatDuration(sec: number): string {
  if (sec < 60) return `${sec} 秒`;
  if (sec < 3600) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return s === 0 ? `${m} 分钟` : `${m} 分 ${s} 秒`;
  }
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分钟`;
}
