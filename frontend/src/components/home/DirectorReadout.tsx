"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Loader2, X, AlertTriangle, HelpCircle, ChevronRight, ArrowRight } from "lucide-react";
import { api, type IntakeAnalysisResult } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * DirectorReadout —— 编剧老赵的"初步分析"卡片
 *
 * 调用流程：
 *   外部按钮触发 -> 卡片浮起 -> 调 /api/intake/analyze -> 渲染结果
 *
 * 这是用户首次"感受到老赵"的入口。
 */

interface Props {
  input: string;
  open: boolean;
  onClose: () => void;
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

export function DirectorReadout({ input, open, onClose }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<IntakeAnalysisResult | null>(null);
  const [projectName, setProjectName] = useState("");
  const [adopting, setAdopting] = useState(false);
  const [adoptError, setAdoptError] = useState("");
  // 用户对老赵提问的回答（按问题文本作 key）
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const runAnalysis = useCallback(
    async (revisionAnswers?: Record<string, string>, prev?: IntakeAnalysisResult | null) => {
      if (!input.trim()) {
        setError("请先输入或上传素材");
        return;
      }
      setLoading(true);
      setError("");
      try {
        const useRevision = revisionAnswers && prev && (prev.missingInfo?.length || 0) > 0;
        const opts = useRevision
          ? {
              previousAnalysis: prev,
              userAnswers: prev.missingInfo
                .map((q) => ({ question: q, answer: (revisionAnswers[q] || "").trim() }))
                .filter((a) => a.answer),
            }
          : undefined;
        const r = await api.analyzeIntake(input, opts);
        setResult(r);
        // 复评成功后清空已用过的回答（新一轮 missingInfo 可能不同）
        setAnswers({});
      } catch (e: any) {
        setError(e.message || "老赵这次没回来，稍后再试");
      } finally {
        setLoading(false);
      }
    },
    [input],
  );

  // 卡片打开 + input 就绪时自动触发一次分析
  useEffect(() => {
    if (open && input.trim() && !result && !loading && !error) {
      runAnalysis();
    }
    // 关闭时清理状态（下次打开重新跑）
    if (!open) {
      setResult(null);
      setError("");
      setAdoptError("");
      setProjectName("");
      setAnswers({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, input]);

  // 是否至少回答了一条问题
  const hasAnyAnswer = useMemo(() => Object.values(answers).some((v) => v.trim()), [answers]);

  // 根据老赵的分析推导默认项目名
  const defaultProjectName = useMemo(() => {
    if (!result) return "";
    // 优先用主角速写的前面部分（如 "林小晚，25 岁..." → "林小晚的故事"）
    const proto = result.firstImpression.protagonist;
    if (proto) {
      const name = proto.split(/[，,。]/)[0].trim();
      if (name && name.length <= 8) return `${name}的故事`;
    }
    // 退到用素材前 14 字
    const snippet = input.replace(/\s+/g, ' ').trim().slice(0, 14);
    return snippet || "未命名项目";
  }, [result, input]);

  // 当老赵分析回来时自动填一次默认名（用户可改）
  useEffect(() => {
    if (result && !projectName) setProjectName(defaultProjectName);
  }, [result, defaultProjectName, projectName]);

  async function handleAdopt() {
    if (!result) return;
    const finalName = (projectName || defaultProjectName || "未命名项目").trim();
    setAdopting(true);
    setAdoptError("");
    try {
      // 把老赵推断的 contentDef 同时镜像到老 pipeline 需要的旧字段
      const def = result.inferredContentDef;
      const ratioStr =
        typeof def.aspectRatio === "string" ? def.aspectRatio : "9:16";
      const episodeCount = def.episodeCount && def.episodeCount > 0 ? def.episodeCount : 1;
      const epDurSec = def.avgEpisodeDurationSec || (def.totalDurationSec && episodeCount ? def.totalDurationSec / episodeCount : 60);
      const episodeDuration = epDurSec >= 360 ? '7min' : '1min';

      const project = await api.createProject({
        name: finalName,
        rawUserDescription: input,
        userPrompt: input, // 兼容老 pipeline：generateScript 会读取
        contentDef: def,
        aspectRatio: ratioStr,
        episodeDuration,
        episodeCount,
        // 老赵的完整分析存档，项目页会持续展示
        intakeAnalysis: result,
      } as any);

      // 启动现有 pipeline（剧本生成→结构化→实体提取→...）
      await api.startPipeline(project.id);
      router.push(`/project/${project.id}`);
    } catch (e: any) {
      setAdoptError(e.message || "创建项目失败，请重试");
      setAdopting(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
      >
        {/* 头部 */}
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 bg-gradient-to-r from-indigo-50 to-purple-50 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-lg font-bold text-white shadow-md">
              赵
            </div>
            <div>
              <p className="font-semibold text-gray-800">编剧老赵</p>
              <p className="text-xs text-gray-500">30 年功底 · 直率有洁癖 · 反感套路</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-gray-400 transition-colors hover:bg-white hover:text-gray-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 内容 */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500">
              <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
              <p className="mt-4 text-sm">老赵正在读你的素材...</p>
              <p className="mt-1 text-xs text-gray-400">通常需要 20-40 秒</p>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
              <button onClick={() => runAnalysis()} className="ml-2 underline">重试</button>
            </div>
          )}

          {result && !loading && (
            <div className="space-y-5">
              {/* 内容形态推断 */}
              <Section icon="📐" title="老赵看到的内容形态">
                <ContentDefView def={result.inferredContentDef} score={result.complexityScore} />
              </Section>

              {/* 第一印象 */}
              {(result.firstImpression.protagonist || result.firstImpression.coreConflict) && (
                <Section icon="🎯" title="老赵的第一印象">
                  <div className="space-y-2 text-sm">
                    {result.firstImpression.protagonist && (
                      <Field label="主角" value={result.firstImpression.protagonist} />
                    )}
                    {result.firstImpression.coreConflict && (
                      <Field label="核心冲突" value={result.firstImpression.coreConflict} />
                    )}
                    {result.firstImpression.genreAndTone && (
                      <Field label="类型 / 调性" value={result.firstImpression.genreAndTone} />
                    )}
                    {result.firstImpression.paceSuggestion && (
                      <Field label="节奏建议" value={result.firstImpression.paceSuggestion} />
                    )}
                  </div>
                </Section>
              )}

              {/* 老赵的提醒 */}
              {result.warnings.length > 0 && (
                <Section icon="⚠️" title="老赵的提醒">
                  <div className="space-y-2">
                    {result.warnings.map((w, i) => (
                      <WarningItem key={i} warning={w} />
                    ))}
                  </div>
                </Section>
              )}

              {/* 需要补充的信息 —— 用户可以直接回答 */}
              {result.missingInfo.length > 0 && (
                <Section icon="❓" title="老赵想问的问题（你可以直接回答）">
                  <div className="space-y-2">
                    {result.missingInfo.map((q, i) => (
                      <div key={i} className="rounded-lg border border-indigo-100 bg-indigo-50/30 p-2.5">
                        <div className="flex gap-2 text-sm text-gray-700">
                          <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-indigo-400" />
                          <span className="flex-1">{q}</span>
                        </div>
                        <input
                          type="text"
                          value={answers[q] || ""}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q]: e.target.value }))}
                          placeholder="（可选）你的回答..."
                          className="mt-1.5 w-full rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                        />
                      </div>
                    ))}
                    {hasAnyAnswer && (
                      <button
                        type="button"
                        onClick={() => runAnalysis(answers, result)}
                        disabled={loading}
                        className="flex items-center gap-1.5 rounded-md bg-indigo-100 px-3 py-1.5 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-200 disabled:opacity-60"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>带着我的回答，再让老赵看一遍</span>
                      </button>
                    )}
                  </div>
                </Section>
              )}

              {/* 下一步建议 */}
              {result.nextStepSuggestion && (
                <Section icon="➡️" title="接下来该做什么">
                  <p className="rounded-lg bg-indigo-50/60 px-4 py-3 text-sm leading-relaxed text-gray-800">
                    {result.nextStepSuggestion}
                  </p>
                </Section>
              )}
            </div>
          )}
        </div>

        {/* 底部：项目名 + 采纳按钮 */}
        {result && !loading && (
          <div className="shrink-0 border-t border-gray-100 bg-gray-50/60 px-6 py-3">
            {adoptError && (
              <p className="mb-2 rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-600">{adoptError}</p>
            )}
            <div className="flex items-center gap-3">
              <label className="shrink-0 text-xs font-medium text-gray-500">项目名</label>
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                disabled={adopting}
                className="flex-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                placeholder={defaultProjectName}
              />
              <button
                onClick={onClose}
                disabled={adopting}
                className="rounded-lg px-3 py-1.5 text-sm text-gray-600 transition-colors hover:bg-gray-100 disabled:opacity-50"
              >
                取消
              </button>
              <button
                onClick={handleAdopt}
                disabled={adopting || !projectName.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 px-4 py-1.5 text-sm font-medium text-white shadow-md shadow-indigo-200 transition-all hover:shadow-lg disabled:opacity-60"
              >
                {adopting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>正在创建...</span>
                  </>
                ) : (
                  <>
                    <span>采纳，开始创作</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ icon, title, children }: { icon: string; title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-700">
        <span className="text-base">{icon}</span>
        {title}
      </h3>
      {children}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2">
      <span className="shrink-0 text-xs font-medium text-gray-500">{label}</span>
      <span className="text-gray-800">{value}</span>
    </div>
  );
}

function WarningItem({ warning }: { warning: IntakeAnalysisResult["warnings"][number] }) {
  const colorMap = {
    high: "border-red-200 bg-red-50 text-red-900",
    medium: "border-amber-200 bg-amber-50 text-amber-900",
    low: "border-blue-200 bg-blue-50 text-blue-900",
  };
  const iconColor = {
    high: "text-red-500",
    medium: "text-amber-500",
    low: "text-blue-500",
  };
  return (
    <div className={cn("flex gap-3 rounded-lg border px-3 py-2.5", colorMap[warning.severity])}>
      <AlertTriangle className={cn("mt-0.5 h-4 w-4 shrink-0", iconColor[warning.severity])} />
      <div className="flex-1 text-sm">
        <p className="font-semibold">{warning.title}</p>
        <p className="mt-0.5 leading-relaxed opacity-90">{warning.detail}</p>
      </div>
    </div>
  );
}

function ContentDefView({ def, score }: { def: IntakeAnalysisResult["inferredContentDef"]; score: number }) {
  const items: Array<{ label: string; value: string | null }> = [
    { label: "总时长", value: def.totalDurationSec ? formatDuration(def.totalDurationSec) : null },
    { label: "集数", value: def.episodeCount ? `${def.episodeCount} 集` : null },
    { label: "单集", value: def.avgEpisodeDurationSec ? formatDuration(def.avgEpisodeDurationSec) : null },
    { label: "画幅", value: def.aspectRatio },
    { label: "节奏", value: def.narrativePace ? PACE_LABELS[def.narrativePace] || def.narrativePace : null },
    { label: "结构", value: def.episodeStructure ? STRUCTURE_LABELS[def.episodeStructure] || def.episodeStructure : null },
    { label: "调性", value: def.tone },
  ];
  const knownItems = items.filter((i) => i.value);

  return (
    <div className="rounded-lg border border-gray-100 bg-white px-4 py-3">
      {knownItems.length === 0 ? (
        <p className="text-sm text-gray-500">老赵说：你给的信息太少，他还看不出内容形态。</p>
      ) : (
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {knownItems.map((item, i) => (
            <div key={i} className="flex items-baseline gap-1.5">
              <span className="text-xs text-gray-500">{item.label}</span>
              <span className="font-medium text-gray-800">{item.value}</span>
            </div>
          ))}
        </div>
      )}
      {def.genres && def.genres.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {def.genres.map((g, i) => (
            <span key={i} className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs text-indigo-700">
              {g}
            </span>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2 border-t border-gray-100 pt-2 text-xs text-gray-500">
        <span>复杂度</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100">
          <div
            className={cn(
              "h-full rounded-full transition-all",
              score < 0.3 ? "bg-green-400" : score < 0.6 ? "bg-amber-400" : "bg-red-400",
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

/**
 * 一个可直接放进 Tab 的按钮 + 弹层封装
 * 父组件只需要传入当前文本即可
 */
export function DirectorReadoutButton({ getInput }: { getInput: () => string }) {
  const [open, setOpen] = useState(false);
  const [snapshot, setSnapshot] = useState("");

  function handleOpen() {
    const text = (getInput() || "").trim();
    if (!text) return;
    setSnapshot(text);
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        className="flex h-10 items-center gap-1.5 rounded-full border border-white/[0.09] bg-black/18 px-3.5 text-sm font-medium text-white/62 shadow-sm backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/82"
        title="让编剧老赵给你的素材一个初步分析"
      >
        <Sparkles className="h-3.5 w-3.5 text-cyan-100/58" />
        <span>让老赵先看看</span>
        <ChevronRight className="h-3 w-3 text-white/35" />
      </button>
      <DirectorReadout input={snapshot} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
