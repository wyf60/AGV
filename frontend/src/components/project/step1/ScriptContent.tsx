"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import type { Project, Episode, ScriptBlock, AssetDiffResult, ApplyDecisions } from "@/types/project";
import { Badge } from "@/components/ui/badge";
import {
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  BookOpen,
  Edit3,
  Save,
  X,
  Shield,
  Users,
  ArrowRightLeft,
  Sparkles,
  Plus,
  Trash2,
  Download,
  RefreshCw,
  Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { getStyleLabel, setCustomStyleCache } from "@/lib/visual-style";
import { AssetDiffPreview } from "./AssetDiffPreview";

interface ScriptContentProps {
  project: Project;
  onProjectUpdate?: () => void;
}

// ─── 结构化渲染（优先使用 structuredContent）───────────────

function AiBadge() {
  return (
    <span className="ml-1.5 inline-flex items-center rounded px-1 py-0 text-[9px] font-bold leading-tight text-indigo-400/70 bg-indigo-50 border border-indigo-100 align-middle select-none">
      AI
    </span>
  );
}

function StructuredBlockView({ block }: { block: ScriptBlock }) {
  const isAi = block.aiEnhanced;

  switch (block.type) {
    case "scene":
      return (
        <div className="mt-5 mb-2 rounded-md bg-slate-800 px-4 py-2 text-sm font-bold text-white tracking-wide flex items-center gap-2">
          {block.sceneNumber && (
            <span className="inline-block rounded bg-violet-500/80 px-1.5 py-0.5 text-[10px] font-mono text-white">
              S{String(block.sceneNumber).padStart(2, "0")}
            </span>
          )}
          {block.location && (
            <span>
              {block.location}
              {block.time ? ` · ${block.time}` : ""}
              {block.setting ? ` · ${block.setting}` : ""}
            </span>
          )}
          {!block.location && block.content}
        </div>
      );
    case "dialogue":
      if (block.character === "旁白") {
        return (
          <div className={`my-1 rounded-md border-l-3 ${isAi ? "border-dashed border-amber-300" : "border-amber-400"} bg-amber-50/60 px-3 py-1.5 text-sm leading-relaxed`}>
            <span className="mr-1.5 font-semibold text-amber-600">旁白</span>
            <span className="text-gray-700">{block.content}</span>
            {isAi && <AiBadge />}
          </div>
        );
      }
      return (
        <div className={`my-1 text-sm leading-relaxed flex items-start gap-1.5 ${isAi ? "border-l-2 border-dashed border-indigo-200 pl-2" : ""}`}>
          <span className="shrink-0 font-bold text-indigo-600 whitespace-nowrap">
            {block.character}{block.emotion && <span className="font-normal text-xs text-indigo-400">（{block.emotion}）</span>}
          </span>
          <span className="flex-1 min-w-0 text-gray-900">
            {block.content}
            {isAi && <AiBadge />}
          </span>
        </div>
      );
    case "narration":
      return (
        <div className="my-1 rounded-md border-l-3 border-amber-400 bg-amber-50/60 px-3 py-1.5 text-sm leading-relaxed">
          <span className="mr-1.5 font-semibold text-amber-600">旁白</span>
          <span className="text-gray-700">{block.content}</span>
        </div>
      );
    case "action":
      return (
        <div className={`my-1.5 rounded-md border-l-3 ${isAi ? "border-dashed border-emerald-300" : "border-emerald-400"} bg-emerald-50/50 px-3 py-1.5 text-sm text-emerald-900 leading-relaxed`}>
          <span className="mr-1.5 inline-block rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 uppercase tracking-wider align-middle">画面</span>
          {block.sceneNumber && block.cutNumber && (
            <span className="mr-1.5 inline-block rounded bg-emerald-200/70 px-1 py-0.5 text-[9px] font-mono text-emerald-700 align-middle">
              C{String(block.cutNumber).padStart(2, "0")}
            </span>
          )}
          {block.content}
          {isAi && <AiBadge />}
        </div>
      );
    case "thought":
      return (
        <div className={`my-1 pl-6 text-sm italic text-purple-500 leading-relaxed ${isAi ? "border-l-2 border-dashed border-purple-200" : ""}`}>
          （{block.character ? `${block.character}内心：` : ""}{block.content}）
          {isAi && <AiBadge />}
        </div>
      );
    case "environment":
      return (
        <div className={`my-1.5 rounded-md border-l-3 ${isAi ? "border-dashed border-cyan-300" : "border-cyan-400"} bg-gradient-to-r from-cyan-50/80 to-slate-50/50 px-3 py-2 text-sm text-cyan-900 leading-relaxed`}>
          <span className="mr-1.5 inline-block rounded bg-cyan-100 px-1.5 py-0.5 text-[10px] font-bold text-cyan-600 uppercase tracking-wider align-middle">环境</span>
          {block.content}
          {isAi && <AiBadge />}
        </div>
      );
    case "camera":
      return (
        <div className="my-1.5 flex items-center gap-2 text-xs">
          <span className={`inline-block rounded-full ${isAi ? "bg-sky-50 border border-dashed border-sky-200" : "bg-sky-100"} px-2 py-0.5 text-[10px] font-bold text-sky-600 uppercase tracking-wider`}>镜头</span>
          {block.sceneNumber && block.cutNumber && (
            <span className="inline-block rounded bg-sky-200/70 px-1 py-0.5 text-[9px] font-mono text-sky-700">
              C{String(block.cutNumber).padStart(2, "0")}
            </span>
          )}
          <span className="text-sky-700 italic">{block.content}</span>
          {isAi && <AiBadge />}
        </div>
      );
    case "sfx":
      return (
        <div className="my-1.5 flex items-center gap-2 text-xs">
          <span className={`inline-block rounded-full ${isAi ? "bg-violet-50 border border-dashed border-violet-200" : "bg-violet-100"} px-2 py-0.5 text-[10px] font-bold text-violet-600 tracking-wider`}>♪ 音效</span>
          <span className="text-violet-700 italic">{block.content}</span>
          {isAi && <AiBadge />}
        </div>
      );
    case "label":
      return (
        <div className="my-1.5 inline-flex items-center gap-1.5 rounded-md border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs text-orange-700">
          <span className="text-[10px] font-bold uppercase tracking-wider text-orange-500">字幕</span>
          {block.content}
        </div>
      );
    case "transition":
      return (
        <div className="my-3 flex items-center gap-3">
          <div className="h-px flex-1 bg-gray-300"></div>
          <span className="rounded-full bg-gray-100 px-3 py-0.5 text-[10px] font-medium text-gray-500 uppercase tracking-widest">{block.content || "转场"}</span>
          <div className="h-px flex-1 bg-gray-300"></div>
        </div>
      );
    case "description":
      return (
        <div className="my-1 rounded-md border-l-3 border-gray-300 bg-gray-50 px-3 py-1.5 text-sm text-gray-700 leading-relaxed">
          {block.content}
        </div>
      );
    case "unknown":
      return (
        <div className="my-0.5 text-sm text-gray-500 border-l-2 border-yellow-300 pl-3">
          {block.content}
        </div>
      );
    default:
      return <div className="my-0.5 text-sm text-gray-700">{block.content}</div>;
  }
}

// ─── Fallback: 旧的 regex 逐行解析（无 structuredContent 时用）────

type LineType = "scene" | "dialogue" | "action" | "thought" | "normal";

interface ParsedLine {
  type: LineType;
  characterName?: string;
  content: string;
  raw: string;
}

function parseLine(line: string): ParsedLine {
  const trimmed = line.trim();
  if (!trimmed) return { type: "normal", content: "", raw: line };

  const clean = trimmed.replace(/\*{1,2}([^*]+)\*{1,2}/g, "$1").replace(/^#+\s*/, "").trim();

  if (/^【.+】/.test(clean)) return { type: "scene", content: clean, raw: line };
  if (/^\d+[.\s．、]+\s*(日|夜|内|外)/.test(clean)) return { type: "scene", content: clean, raw: line };
  if (/^△/.test(clean)) return { type: "action", content: clean.slice(1).trim(), raw: line };
  if (/^（.+）$/.test(clean) || /^\(.+\)$/.test(clean)) return { type: "thought", content: clean, raw: line };

  const dialogueMatch = clean.match(/^(.+?)：(.+)$/);
  if (dialogueMatch) {
    return { type: "dialogue", characterName: dialogueMatch[1].replace(/[【\[].+?[】\]]/, "").trim(), content: dialogueMatch[2], raw: line };
  }

  if (/^旁白/.test(clean)) return { type: "dialogue", characterName: "旁白", content: clean.replace(/^旁白[：:]?\s*/, ""), raw: line };

  return { type: "normal", content: clean, raw: line };
}

function FallbackScriptLine({ parsed }: { parsed: ParsedLine }) {
  switch (parsed.type) {
    case "scene":
      return <div className="my-2 rounded bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-600">{parsed.content}</div>;
    case "dialogue":
      if (parsed.characterName === "旁白") {
        return <div className="my-0.5 text-sm leading-relaxed"><span className="mr-1 font-medium text-amber-600">旁白：</span><span className="text-gray-600">{parsed.content}</span></div>;
      }
      return <div className="my-0.5 text-sm leading-relaxed"><span className="mr-1 font-semibold text-indigo-600">{parsed.characterName}：</span><span className="text-gray-800">{parsed.content}</span></div>;
    case "action":
      return <div className="my-0.5 text-sm italic text-gray-500">△{parsed.content}</div>;
    case "thought":
      return <div className="my-0.5 text-sm italic text-gray-400">{parsed.content}</div>;
    case "normal":
      if (!parsed.content) return <div className="h-2" />;
      return <div className="my-0.5 text-sm text-gray-700">{parsed.content}</div>;
  }
}

type LineDiffItem = {
  line: string;
  status: "added" | "removed" | "unchanged" | "modified";
  wordDiffs?: Array<{ text: string; type: "add" | "del" | "eq" }>;
};

function computeLineDiff(original: string, formatted: string): LineDiffItem[] {
  const origLines = original.split("\n");
  const fmtLines = formatted.split("\n");
  const result: LineDiffItem[] = [];

  let i = 0;
  let j = 0;

  while (i < origLines.length && j < fmtLines.length) {
    if (origLines[i].trim() === fmtLines[j].trim()) {
      result.push({ line: fmtLines[j], status: "unchanged" });
      i++;
      j++;
    } else {
      const foundInFmt = fmtLines.findIndex((l, idx) => idx > j && l.trim() === origLines[i].trim());
      const foundInOrig = origLines.findIndex((l, idx) => idx > i && l.trim() === fmtLines[j].trim());

      if (foundInFmt !== -1 && (foundInOrig === -1 || foundInFmt - j <= foundInOrig - i)) {
        while (j < foundInFmt) {
          result.push({ line: fmtLines[j], status: "added" });
          j++;
        }
      } else if (foundInOrig !== -1) {
        while (i < foundInOrig) {
          result.push({ line: origLines[i], status: "removed" });
          i++;
        }
      } else {
        const wd = computeWordDiff(origLines[i], fmtLines[j]);
        if (wd.length > 0) {
          result.push({ line: fmtLines[j], status: "modified", wordDiffs: wd });
        } else {
          result.push({ line: origLines[i], status: "removed" });
          result.push({ line: fmtLines[j], status: "added" });
        }
        i++;
        j++;
      }
    }
  }

  while (i < origLines.length) {
    result.push({ line: origLines[i], status: "removed" });
    i++;
  }
  while (j < fmtLines.length) {
    result.push({ line: fmtLines[j], status: "added" });
    j++;
  }

  return result;
}

function computeWordDiff(oldLine: string, newLine: string): Array<{ text: string; type: "add" | "del" | "eq" }> {
  try {
    const DiffMatchPatch = require("diff-match-patch");
    const dmp = new DiffMatchPatch();
    const diffs: Array<[number, string]> = dmp.diff_main(oldLine, newLine);
    dmp.diff_cleanupSemantic(diffs);
    return diffs.map(([op, text]: [number, string]) => ({
      text,
      type: op === 1 ? "add" as const : op === -1 ? "del" as const : "eq" as const,
    }));
  } catch {
    return [];
  }
}

function DiffView({ original, formatted }: { original: string; formatted: string }) {
  const diff = useMemo(() => computeLineDiff(original, formatted), [original, formatted]);

  return (
    <div className="rounded-lg bg-gray-50 p-4 space-y-0.5 text-sm font-mono">
      {diff.map((item, idx) => (
        <div
          key={idx}
          className={cn(
            "px-2 py-0.5 rounded-sm",
            item.status === "added" && "border-l-3 border-green-500 bg-green-50 text-green-800",
            item.status === "removed" && "border-l-3 border-red-400 bg-red-50 text-red-600 line-through",
            item.status === "modified" && "border-l-3 border-blue-400 bg-blue-50",
            item.status === "unchanged" && "text-gray-600"
          )}
        >
          <span className="mr-2 inline-block w-4 text-xs text-gray-400">
            {item.status === "added" ? "+" : item.status === "removed" ? "−" : item.status === "modified" ? "~" : " "}
          </span>
          {item.status === "modified" && item.wordDiffs ? (
            <span>
              {item.wordDiffs.map((seg, si) => (
                <span
                  key={si}
                  className={cn(
                    seg.type === "add" && "bg-green-200 text-green-900 rounded px-0.5",
                    seg.type === "del" && "bg-red-200 text-red-700 line-through rounded px-0.5",
                  )}
                >
                  {seg.text}
                </span>
              ))}
            </span>
          ) : (
            item.line || "\u00A0"
          )}
        </div>
      ))}
    </div>
  );
}

function EpisodeScript({
  episode,
}: {
  episode: Episode;
}) {
  const [showDiff, setShowDiff] = useState(false);

  const hasStructured = !!episode.structuredContent?.blocks?.length;

  const fallbackLines = useMemo(
    () => hasStructured ? [] : (episode.scriptContent || "").split("\n").map(parseLine),
    [episode.scriptContent, hasStructured]
  );

  return (
    <div className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        {episode.originalScriptContent && (
          <button
            onClick={() => setShowDiff(!showDiff)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors",
              showDiff
                ? "border-indigo-300 bg-indigo-50 text-indigo-600"
                : "border-gray-200 text-gray-600 hover:border-indigo-300 hover:bg-indigo-50/50"
            )}
          >
            <GitCompareArrows className="h-3 w-3" />
            {showDiff ? "返回正常视图" : "查看修改对比"}
          </button>
        )}
        {hasStructured && (
          <span className="text-[10px] text-green-600 bg-green-50 px-2 py-0.5 rounded-full">
            结构化解析
          </span>
        )}
      </div>

      {showDiff && episode.originalScriptContent ? (
        <DiffView original={episode.originalScriptContent} formatted={episode.scriptContent} />
      ) : hasStructured ? (
        <div className="rounded-lg bg-gray-50 p-4">
          {episode.structuredContent!.blocks.map((block, idx) => (
            <StructuredBlockView key={idx} block={block} />
          ))}
        </div>
      ) : (
        <div className="rounded-lg bg-gray-50 p-4">
          {fallbackLines.map((parsed, idx) => (
            <FallbackScriptLine key={idx} parsed={parsed} />
          ))}
        </div>
      )}
    </div>
  );
}

function StoryBibleCard({ projectId }: { projectId: string }) {
  const [bible, setBible] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editData, setEditData] = useState<any>(null);

  const loadBible = useCallback(async () => {
    try {
      const data = await api.getBible(projectId);
      if (data.exists && data.bible) {
        setBible(data.bible);
      }
    } catch { /* ignore */ }
    setLoading(false);
  }, [projectId]);

  useEffect(() => { loadBible(); }, [loadBible]);

  const startEditing = () => {
    setEditData({
      logline: bible.logline || '',
      tone: bible.tone || '',
      themes: [...(bible.themes || [])],
      forbidden: [...(bible.forbidden || [])],
    });
    setEditing(true);
  };

  const cancelEditing = () => {
    setEditing(false);
    setEditData(null);
  };

  const handleSave = async () => {
    if (!editData) return;
    setSaving(true);
    try {
      const result = await api.patchBible(projectId, editData);
      setBible(result.bible);
      setEditing(false);
      setEditData(null);
    } catch { /* ignore */ }
    setSaving(false);
  };

  if (loading || !bible) return null;

  const characters = bible.characters || [];
  const relationships = bible.relationships || [];
  const actStructure = bible.actStructure?.acts || [];
  const worldview = bible.worldview || {};

  return (
    <>
      {/* 紧凑入口卡片 */}
      <section>
        <h2 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
          <div className="h-1 w-1 rounded-full bg-purple-600" />
          创作圣经
          <span className="text-xs font-normal text-gray-400 ml-1">v{bible.version}</span>
        </h2>

        <button
          onClick={() => setExpanded(true)}
          className="w-full rounded-xl border border-purple-100 bg-gradient-to-br from-purple-50/50 to-white px-5 py-4 hover:border-purple-200 hover:shadow-md transition-all text-left group"
        >
          <p className="text-sm text-gray-700 leading-relaxed truncate">
            <span className="font-medium text-purple-700">Logline：</span>
            {bible.logline || '（未设定）'}
          </p>
          <div className="flex items-center justify-between mt-2">
            <div className="flex items-center gap-3 text-xs text-gray-400">
              <span className="flex items-center gap-1"><Users className="h-3 w-3" />{characters.length} 个角色</span>
              <span className="flex items-center gap-1"><Sparkles className="h-3 w-3" />{(bible.themes || []).length} 个主题</span>
              <span className="flex items-center gap-1"><Shield className="h-3 w-3" />{(bible.forbidden || []).length} 条铁律</span>
            </div>
            <span className="text-xs text-purple-500 group-hover:text-purple-700 flex items-center gap-1 transition-colors">
              <BookOpen className="h-3.5 w-3.5" /> 查看详情
            </span>
          </div>
        </button>
      </section>

      {/* 模态弹窗 */}
      {expanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={(e) => { if (e.target === e.currentTarget) { setExpanded(false); cancelEditing(); } }}
        >
          {/* 背景遮罩 + 模糊 */}
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

          {/* 弹窗主体 */}
          <div className="relative w-full max-w-3xl max-h-[85vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
            {/* 弹窗头部 */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 bg-gradient-to-r from-purple-50 to-white shrink-0">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-lg bg-purple-100 flex items-center justify-center">
                  <BookOpen className="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-gray-800">创作圣经</h3>
                  <p className="text-xs text-gray-400">v{bible.version}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {editing ? (
                  <>
                    <button onClick={cancelEditing} className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 px-3 py-1.5 rounded-lg border border-gray-200">
                      <X className="h-3 w-3" /> 取消
                    </button>
                    <button onClick={handleSave} disabled={saving} className="flex items-center gap-1 text-xs text-white bg-purple-600 hover:bg-purple-700 px-3 py-1.5 rounded-lg disabled:opacity-50">
                      <Save className="h-3 w-3" /> {saving ? '保存中...' : '保存修改'}
                    </button>
                  </>
                ) : (
                  <button onClick={startEditing} className="flex items-center gap-1 text-xs text-purple-600 hover:text-purple-700 px-3 py-1.5 rounded-lg border border-purple-200 hover:bg-purple-50">
                    <Edit3 className="h-3 w-3" /> 编辑
                  </button>
                )}
                <button
                  onClick={() => { setExpanded(false); cancelEditing(); }}
                  className="ml-1 rounded-lg p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* 弹窗内容区（可滚动） */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Logline */}
              <div>
                <div className="text-xs font-semibold text-gray-400 mb-1.5">Logline</div>
                {editing ? (
                  <input
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-purple-300 focus:ring-1 focus:ring-purple-200 outline-none"
                    value={editData.logline}
                    onChange={e => setEditData({ ...editData, logline: e.target.value })}
                  />
                ) : (
                  <p className="text-sm text-gray-700 leading-relaxed">{bible.logline || '（未设定）'}</p>
                )}
              </div>

              {/* 调性 */}
              <div>
                <div className="text-xs font-semibold text-gray-400 mb-1.5">调性</div>
                {editing ? (
                  <textarea
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm resize-none focus:border-purple-300 focus:ring-1 focus:ring-purple-200 outline-none"
                    rows={2}
                    value={editData.tone}
                    onChange={e => setEditData({ ...editData, tone: e.target.value })}
                  />
                ) : (
                  <p className="text-sm text-gray-700 leading-relaxed">{bible.tone || '（未设定）'}</p>
                )}
              </div>

              {/* 世界观 */}
              {worldview.timeAndSpace && (
                <div>
                  <div className="text-xs font-semibold text-gray-400 mb-1.5">世界观</div>
                  <div className="space-y-2">
                    <div className="rounded-lg bg-gray-50 p-3 border border-gray-100">
                      <div className="text-xs text-gray-400 mb-0.5">时代与空间</div>
                      <p className="text-sm text-gray-700">{worldview.timeAndSpace}</p>
                    </div>
                    {worldview.worldRules?.length > 0 && (
                      <div className="rounded-lg bg-gray-50 p-3 border border-gray-100">
                        <div className="text-xs text-gray-400 mb-1">世界规则</div>
                        <ul className="list-disc list-inside text-sm text-gray-700 space-y-0.5">
                          {worldview.worldRules.map((r: string, i: number) => <li key={i}>{r}</li>)}
                        </ul>
                      </div>
                    )}
                    {worldview.keyLocations?.length > 0 && (
                      <div className="rounded-lg bg-gray-50 p-3 border border-gray-100">
                        <div className="text-xs text-gray-400 mb-1">关键场所</div>
                        <div className="grid grid-cols-2 gap-2">
                          {worldview.keyLocations.map((loc: any, i: number) => (
                            <div key={i} className="text-sm">
                              <span className="font-medium text-gray-800">{loc.name}</span>
                              <span className="text-gray-500 ml-1">— {loc.description}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {worldview.socialContext && (
                      <div className="rounded-lg bg-gray-50 p-3 border border-gray-100">
                        <div className="text-xs text-gray-400 mb-0.5">社会背景</div>
                        <p className="text-sm text-gray-700">{worldview.socialContext}</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 主题 */}
              <div>
                <div className="text-xs font-semibold text-gray-400 mb-1.5">核心主题</div>
                {editing ? (
                  <input
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-purple-300 focus:ring-1 focus:ring-purple-200 outline-none"
                    value={editData.themes.join('、')}
                    onChange={e => setEditData({ ...editData, themes: e.target.value.split(/[、，,]/).map((s: string) => s.trim()).filter(Boolean) })}
                    placeholder="用顿号分隔多个主题"
                  />
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {(bible.themes || []).map((t: string, i: number) => (
                      <span key={i} className="inline-flex items-center rounded-full bg-purple-100 px-3 py-1 text-xs font-medium text-purple-700">{t}</span>
                    ))}
                  </div>
                )}
              </div>

              {/* 角色小传 */}
              {characters.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-gray-400 mb-2">角色小传</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {characters.map((c: any, i: number) => (
                      <div key={i} className="rounded-lg bg-gray-50 border border-gray-100 p-3 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-gray-800 text-sm">{c.name}</span>
                          <span className={cn(
                            "text-[10px] px-1.5 py-0.5 rounded-full font-medium",
                            c.role === 'protagonist' ? "bg-indigo-100 text-indigo-700" :
                            c.role === 'antagonist' ? "bg-red-100 text-red-700" :
                            "bg-gray-100 text-gray-600"
                          )}>
                            {c.role === 'protagonist' ? '主角' : c.role === 'antagonist' ? '反派' : c.role === 'supporting' ? '配角' : c.role === 'mentor' ? '导师' : c.role}
                          </span>
                        </div>
                        <p className="text-xs text-purple-600 italic">{c.logline}</p>
                        {c.exterior && <p className="text-xs text-gray-500"><span className="text-gray-400">外在：</span>{c.exterior}</p>}
                        {c.interior && <p className="text-xs text-gray-500"><span className="text-gray-400">内在：</span>{c.interior}</p>}
                        {c.arc && <p className="text-xs text-gray-500"><span className="text-gray-400">弧光：</span>{c.arc}</p>}
                        {c.signatureTraits?.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {c.signatureTraits.map((t: string, j: number) => (
                              <span key={j} className="text-[10px] bg-white text-gray-500 px-1.5 py-0.5 rounded">{t}</span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 人物关系 */}
              {relationships.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-gray-400 mb-2 flex items-center gap-1">
                    <ArrowRightLeft className="h-3 w-3" /> 人物关系
                  </div>
                  <div className="space-y-2">
                    {relationships.map((r: any, i: number) => (
                      <div key={i} className="flex items-center gap-2 text-sm rounded-lg bg-gray-50 border border-gray-100 px-3 py-2">
                        <span className="font-medium text-gray-800">{r.charA}</span>
                        <span className="text-xs text-gray-400 bg-white px-2 py-0.5 rounded-full">{r.nature}</span>
                        <span className="font-medium text-gray-800">{r.charB}</span>
                        <span className="text-xs text-gray-500 ml-auto">{r.dynamic}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 幕结构 */}
              {actStructure.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-gray-400 mb-2">幕结构</div>
                  <div className="flex gap-2">
                    {actStructure.map((act: any, i: number) => (
                      <div key={i} className="flex-1 rounded-lg bg-gray-50 border border-gray-100 p-3 text-center">
                        <div className="text-xs font-medium text-gray-800">{act.name}</div>
                        <div className="text-[10px] text-gray-400 mt-0.5">集 {act.episodeRange}</div>
                        <div className="text-xs text-gray-500 mt-1">{act.purpose}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 创作铁律 */}
              {(bible.forbidden || []).length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-gray-400 mb-2 flex items-center gap-1">
                    <Shield className="h-3 w-3 text-red-400" /> 创作铁律
                  </div>
                  {editing ? (
                    <textarea
                      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm resize-none focus:border-purple-300 focus:ring-1 focus:ring-purple-200 outline-none"
                      rows={3}
                      value={editData.forbidden.join('\n')}
                      onChange={e => setEditData({ ...editData, forbidden: e.target.value.split('\n').filter(Boolean) })}
                      placeholder="每行一条铁律"
                    />
                  ) : (
                    <div className="space-y-1.5">
                      {bible.forbidden.map((f: string, i: number) => (
                        <div key={i} className="flex items-start gap-2 rounded-lg bg-red-50/60 border border-red-100 px-3 py-2">
                          <span className="shrink-0 mt-0.5 text-red-400 text-xs">✕</span>
                          <span className="text-sm text-red-800">{f}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* 叙事手法 */}
              {(bible.narrativeDevices || []).length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-gray-400 mb-1.5">叙事手法</div>
                  <div className="flex flex-wrap gap-1.5">
                    {bible.narrativeDevices.map((d: string, i: number) => (
                      <span key={i} className="text-xs bg-blue-50 text-blue-600 px-2.5 py-1 rounded-full border border-blue-100">{d}</span>
                    ))}
                  </div>
                </div>
              )}

              {/* 老赵创作笔记 */}
              {bible.revisionNotes && (
                <div className="rounded-lg bg-amber-50/60 border border-amber-100 p-4">
                  <div className="text-xs font-semibold text-amber-600 mb-1.5 flex items-center gap-1">
                    <BookOpen className="h-3 w-3" /> 老赵创作笔记
                  </div>
                  <p className="text-sm text-amber-900 leading-relaxed whitespace-pre-wrap">{bible.revisionNotes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function ScriptContent({ project, onProjectUpdate }: ScriptContentProps) {
  const [expandedEpisodes, setExpandedEpisodes] = useState<string[]>(["ep-1"]);
  const [confirmingScript, setConfirmingScript] = useState(false);
  const [styleLabel, setStyleLabel] = useState(() => getStyleLabel(project.settings.visualStyle));
  const [assetEditorOpen, setAssetEditorOpen] = useState<null | "character" | "scene" | "prop">(null);
  const [assetMode, setAssetMode] = useState<"create" | "edit">("create");
  const [activeAsset, setActiveAsset] = useState<any>(null);
  const [assetName, setAssetName] = useState("");
  const [assetType, setAssetType] = useState<"主角" | "配角" | "龙套">("配角");
  const [assetCategory, setAssetCategory] = useState("场景道具");
  const [assetDescription, setAssetDescription] = useState("");
  const [assetSaving, setAssetSaving] = useState(false);
  const [scriptEditorEpisode, setScriptEditorEpisode] = useState<Episode | null>(null);
  const [scriptEditingText, setScriptEditingText] = useState("");
  const [scriptSaving, setScriptSaving] = useState(false);
  const [diffExtracting, setDiffExtracting] = useState(false);
  const [diffResult, setDiffResult] = useState<AssetDiffResult | null>(null);
  const [diffApplying, setDiffApplying] = useState(false);
  const [reparsing, setReparsing] = useState(false);

  useEffect(() => {
    if (project.settings.visualStyleName) {
      setStyleLabel(project.settings.visualStyleName);
    } else {
      const label = getStyleLabel(project.settings.visualStyle);
      if (label === "自定义风格" && project.settings.visualStyle) {
        api.getCustomStyles().then((styles) => {
          setCustomStyleCache(styles);
          setStyleLabel(getStyleLabel(project.settings.visualStyle));
        }).catch(() => {
          setStyleLabel(label);
        });
      } else {
        setStyleLabel(label);
      }
    }
  }, [project.settings.visualStyle, project.settings.visualStyleName]);

  const hasScript = project.episodes?.some(e => e.scriptContent && e.scriptContent.length > 30);
  const hasAnalysis = project.characters.length > 0 || project.scenes.length > 0;

  const toggleEpisode = (id: string) => {
    setExpandedEpisodes((prev) =>
      prev.includes(id) ? prev.filter((e) => e !== id) : [...prev, id]
    );
  };

  const handleConfirmScript = async () => {
    setConfirmingScript(true);
    try {
      await api.confirmScript(project.id);
    } catch (err) {
      console.error('确认剧本失败:', err);
      setConfirmingScript(false);
    }
  };

  const handleReparse = async () => {
    if (!confirm('确定要重新解析当前剧本吗？这将基于当前剧本内容重新进行结构化分析和资产提取。')) return;
    setReparsing(true);
    try {
      await api.confirmScript(project.id);
      onProjectUpdate?.();
    } catch (err) {
      console.error('重新解析失败:', err);
      alert('重新解析失败，请稍后重试');
    } finally {
      setReparsing(false);
    }
  };

  const handleDiffExtract = async () => {
    setDiffExtracting(true);
    try {
      const result = await api.diffStructurize(project.id);
      setDiffResult(result);
    } catch (err) {
      console.error("Diff 提取失败:", err);
      alert("Diff 提取失败，请稍后重试");
    } finally {
      setDiffExtracting(false);
    }
  };

  const handleDiffConfirm = async (decisions: ApplyDecisions) => {
    setDiffApplying(true);
    try {
      await api.applyStructurize(project.id, decisions);
      setDiffResult(null);
      onProjectUpdate?.();
    } catch (err) {
      console.error("应用变更失败:", err);
      alert("应用变更失败，请稍后重试");
    } finally {
      setDiffApplying(false);
    }
  };

  const openAssetCreate = (kind: "character" | "scene" | "prop") => {
    setAssetEditorOpen(kind);
    setAssetMode("create");
    setActiveAsset(null);
    setAssetName("");
    setAssetType("配角");
    setAssetCategory("场景道具");
    setAssetDescription("");
  };

  const openAssetEdit = (kind: "character" | "scene" | "prop", item: any) => {
    setAssetEditorOpen(kind);
    setAssetMode("edit");
    setActiveAsset(item);
    setAssetName(item.name || "");
    setAssetType(item.type || "配角");
    setAssetCategory(item.category || "场景道具");
    setAssetDescription(item.description || "");
  };

  const saveAsset = async () => {
    if (!assetEditorOpen) return;
    if (!assetName.trim()) {
      alert("名称不能为空");
      return;
    }
    setAssetSaving(true);
    try {
      if (assetEditorOpen === "character") {
        if (assetMode === "create") {
          await api.createCharacter(project.id, { name: assetName.trim(), type: assetType, description: assetDescription });
        } else {
          await api.updateCharacter(project.id, activeAsset.id, { name: assetName.trim(), type: assetType, description: assetDescription });
        }
      } else if (assetEditorOpen === "scene") {
        if (assetMode === "create") {
          await api.createScene(project.id, { name: assetName.trim(), description: assetDescription });
        } else {
          await api.updateScene(project.id, activeAsset.id, { name: assetName.trim(), description: assetDescription });
        }
      } else {
        if (assetMode === "create") {
          await api.createProp(project.id, { name: assetName.trim(), category: assetCategory, description: assetDescription });
        } else {
          await api.updateProp(project.id, activeAsset.id, { name: assetName.trim(), category: assetCategory, description: assetDescription });
        }
      }
      setAssetEditorOpen(null);
      onProjectUpdate?.();
    } catch (err: any) {
      alert(err.message || "保存失败");
    } finally {
      setAssetSaving(false);
    }
  };

  const removeAsset = async (kind: "character" | "scene" | "prop", id: string) => {
    if (!confirm("确认删除吗？")) return;
    try {
      if (kind === "character") await api.deleteCharacter(project.id, id);
      if (kind === "scene") await api.deleteScene(project.id, id);
      if (kind === "prop") await api.deleteProp(project.id, id);
      onProjectUpdate?.();
    } catch (err: any) {
      alert(err.message || "删除失败");
    }
  };

  const openScriptEditor = (episode: Episode) => {
    setScriptEditorEpisode(episode);
    setScriptEditingText(episode.scriptContent || "");
  };

  const saveScriptEdit = async () => {
    if (!scriptEditorEpisode) return;
    setScriptSaving(true);
    try {
      await api.updateEpisodeScript(project.id, scriptEditorEpisode.id, { scriptContent: scriptEditingText });
      setScriptEditorEpisode(null);
      onProjectUpdate?.();
    } catch (err: any) {
      alert(err.message || "保存剧本失败");
    } finally {
      setScriptSaving(false);
    }
  };

  const downloadExtractedContent = () => {
    const lines: string[] = [];
    lines.push(`# ${project.name}`);
    lines.push("");

    // 角色列表（表格）
    if (project.characters.length > 0) {
      lines.push("## 角色列表");
      lines.push("");
      lines.push("| 序号 | 名字 | 角色类型 | 描述 |");
      lines.push("| --- | --- | --- | --- |");
      project.characters.forEach((c, i) => {
        lines.push(`| ${i + 1} | ${c.name} | ${c.type} | ${(c.description || "").replace(/\n/g, " ")} |`);
      });
      lines.push("");
    }

    // 场景列表（表格）
    if (project.scenes.length > 0) {
      lines.push("## 场景列表");
      lines.push("");
      lines.push("| 序号 | 场景名 | 描述 |");
      lines.push("| --- | --- | --- |");
      project.scenes.forEach((s, i) => {
        lines.push(`| ${i + 1} | ${s.name} | ${(s.description || "").replace(/\n/g, " ")} |`);
      });
      lines.push("");
    }

    // 道具列表（表格）
    if (project.props.length > 0) {
      lines.push("## 道具列表");
      lines.push("");
      lines.push("| 序号 | 道具名 | 分类 | 描述 |");
      lines.push("| --- | --- | --- | --- |");
      project.props.forEach((p, i) => {
        lines.push(`| ${i + 1} | ${p.name} | ${p.category || "-"} | ${(p.description || "").replace(/\n/g, " ")} |`);
      });
      lines.push("");
    }

    // 剧本内容（优先使用 structuredContent）
    lines.push("## 剧本内容");
    lines.push("");
    project.episodes
      .sort((a, b) => a.number - b.number)
      .forEach((ep) => {
        lines.push(`### 第${ep.number}集：${ep.title}`);
        lines.push("");

        const blocks = ep.structuredContent?.blocks;
        if (blocks && blocks.length > 0) {
          blocks.forEach((block) => {
            const sNum = block.sceneNumber ? `S${String(block.sceneNumber).padStart(2, "0")}` : "";
            const cNum = block.cutNumber ? `C${String(block.cutNumber).padStart(2, "0")}` : "";
            const label = sNum && cNum ? `[${sNum}-${cNum}]` : sNum ? `[${sNum}]` : "";

            switch (block.type) {
              case "scene": {
                const loc = block.location || block.content || "";
                const time = block.time ? ` · ${block.time}` : "";
                const setting = block.setting ? ` · ${block.setting}` : "";
                lines.push(`#### ${sNum} ${loc}${time}${setting}`);
                lines.push("");
                break;
              }
              case "dialogue":
                if (block.character === "旁白") {
                  lines.push(`**旁白** ${block.content}`);
                } else {
                  const emo = block.emotion ? `（${block.emotion}）` : "";
                  lines.push(`**${block.character}${emo}**：${block.content}`);
                }
                lines.push("");
                break;
              case "narration":
                lines.push(`**旁白** ${block.content}`);
                lines.push("");
                break;
              case "action":
                lines.push(`${label} △ ${block.content}`);
                lines.push("");
                break;
              case "environment":
                lines.push(`${label} 【环境】${block.content}`);
                lines.push("");
                break;
              case "camera":
                lines.push(`${label} 【镜头】${block.content}`);
                lines.push("");
                break;
              case "sfx":
                lines.push(`♪ ${block.content}`);
                lines.push("");
                break;
              case "thought":
                lines.push(`*${block.character || ""}（内心）：${block.content}*`);
                lines.push("");
                break;
              case "label":
                lines.push(`【字幕】${block.content}`);
                lines.push("");
                break;
              case "transition":
                lines.push(`---`);
                lines.push(`${block.content}`);
                lines.push("");
                break;
              default:
                if (block.content) {
                  lines.push(block.content);
                  lines.push("");
                }
            }
          });
        } else {
          lines.push(ep.scriptContent || "");
          lines.push("");
        }
      });

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${project.name}-剧本内容.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8 p-5 pb-24">
      {/* 整体设定 */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-white/82">
          <div className="h-1.5 w-1.5 rounded-full bg-cyan-100/80 shadow-[0_0_12px_rgba(103,232,249,0.28)]" />
          整体设定
        </h2>
        <div className="grid grid-cols-2 gap-4 rounded-2xl border border-white/10 bg-white/[0.055] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          <div>
            <span className="text-sm text-white/38">视觉风格</span>
            <p className="font-medium text-white/82">{styleLabel}</p>
          </div>
          <div>
            <span className="text-sm text-white/38">画面比</span>
            <p className="font-medium text-white/82">{project.settings.aspectRatio}</p>
          </div>
        </div>
      </section>

      {/* 创作圣经 */}
      <StoryBibleCard projectId={project.id} />

      {/* 剧本摘要 */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-white/82">
          <div className="h-1.5 w-1.5 rounded-full bg-cyan-100/80 shadow-[0_0_12px_rgba(103,232,249,0.28)]" />
          剧本摘要
        </h2>
        <div className="space-y-4 rounded-2xl border border-white/10 bg-white/[0.045] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
          {/* 头部：题材 + 主角 + 基调 */}
          <div className="flex flex-wrap items-center gap-2">
            {project.scriptSummary.storyType && (
              <span className="inline-flex items-center rounded-full border border-cyan-100/18 bg-cyan-100/[0.08] px-3 py-1 text-xs font-medium text-cyan-50/78">
                {project.scriptSummary.storyType}
              </span>
            )}
            {project.scriptSummary.tone && project.scriptSummary.tone.split(/[、，,\s]+/).map((t, i) => (
              <span key={i} className="inline-flex items-center rounded-full border border-amber-100/16 bg-amber-100/[0.07] px-2.5 py-0.5 text-xs text-amber-50/70">
                {t}
              </span>
            ))}
          </div>

          {/* 主角 */}
          {project.scriptSummary.protagonists && (
            <div className="flex items-start gap-2">
              <span className="mt-0.5 w-16 shrink-0 text-right text-xs font-semibold text-white/34">主角</span>
              <span className="text-sm font-medium text-white/78">{project.scriptSummary.protagonists}</span>
            </div>
          )}

          {/* 核心冲突 */}
          {project.scriptSummary.coreConflict && (
            <div className="rounded-xl border border-rose-200/14 bg-rose-200/[0.055] px-4 py-2.5">
              <div className="mb-1 text-xs font-semibold text-rose-100/62">核心冲突</div>
              <div className="text-sm leading-relaxed text-white/72">{project.scriptSummary.coreConflict}</div>
            </div>
          )}

          {/* 故事梗概 */}
          <div>
            <div className="mb-1.5 ml-0.5 text-xs font-semibold text-white/34">故事梗概</div>
            <p className="text-sm leading-relaxed text-white/64">{project.scriptSummary.synopsis}</p>
          </div>

          {/* 时代背景 & 视觉空间 并排 */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/8 bg-white/[0.04] p-3">
              <div className="mb-1 text-xs font-semibold text-white/34">时代背景</div>
              <p className="text-sm leading-relaxed text-white/62">{project.scriptSummary.background}</p>
            </div>
            <div className="rounded-xl border border-white/8 bg-white/[0.04] p-3">
              <div className="mb-1 text-xs font-semibold text-white/34">视觉空间</div>
              <p className="text-sm leading-relaxed text-white/62">{project.scriptSummary.setting}</p>
            </div>
          </div>

          {/* 主题 & 叙事手法 */}
          {(project.scriptSummary.theme || project.scriptSummary.narrativeStyle) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {project.scriptSummary.theme && (
                <div className="rounded-xl border border-white/8 bg-white/[0.04] p-3">
                  <div className="mb-1 text-xs font-semibold text-white/34">主题表达</div>
                  <p className="text-sm leading-relaxed text-white/62">{project.scriptSummary.theme}</p>
                </div>
              )}
              {project.scriptSummary.narrativeStyle && (
                <div className="rounded-xl border border-white/8 bg-white/[0.04] p-3">
                  <div className="mb-1 text-xs font-semibold text-white/34">叙事手法</div>
                  <p className="text-sm leading-relaxed text-white/62">{project.scriptSummary.narrativeStyle}</p>
                </div>
              )}
            </div>
          )}

          {/* 视觉关键词 */}
          {project.scriptSummary.visualKeywords && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="mr-1 text-xs font-semibold text-white/34">视觉关键词</span>
              {project.scriptSummary.visualKeywords.split(/[、，,\s]+/).map((kw, i) => (
                <span key={i} className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.055] px-2 py-0.5 text-xs text-white/52">
                  {kw}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 角色/场景/道具 */}
      <section>
        <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold text-white/82">
          <div className="h-1.5 w-1.5 rounded-full bg-cyan-100/80 shadow-[0_0_12px_rgba(103,232,249,0.28)]" />
          角色/场景/道具
        </h2>

        {/* 角色列表 */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-white/50">角色列表（{project.characters.length}）</h3>
            <button onClick={() => openAssetCreate("character")} className="inline-flex items-center gap-1 rounded-full border border-cyan-100/18 bg-white/[0.035] px-2.5 py-1 text-xs text-cyan-50/68 transition-colors hover:border-cyan-100/30 hover:bg-cyan-100/[0.08]">
              <Plus className="h-3 w-3" /> 新增角色
            </button>
          </div>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.035]">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.045]">
                <tr>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">名字</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">角色类型</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">角色描述</th>
                  <th className="px-4 py-2 text-right font-medium text-gray-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {project.characters.map((char) => (
                  <tr key={char.id} className="hover:bg-gray-50/50 cursor-pointer" onClick={() => openAssetEdit("character", char)}>
                    <td className="px-4 py-3 font-medium text-gray-800">{char.name}</td>
                    <td className="px-4 py-3">
                      <Badge variant="secondary" className="text-xs">{char.type}</Badge>
                    </td>
                    <td className="px-4 py-3 text-gray-600 max-w-md truncate">{char.description}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={(e) => { e.stopPropagation(); openAssetEdit("character", char); }} className="text-xs inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-gray-600 hover:bg-gray-100">
                          <Eye className="h-3 w-3" /> 查看/修改
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); removeAsset("character", char.id); }} className="text-xs inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50">
                          <Trash2 className="h-3 w-3" /> 删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 场景列表 */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-white/50">场景列表（{project.scenes.length}）</h3>
            <button onClick={() => openAssetCreate("scene")} className="inline-flex items-center gap-1 rounded-full border border-cyan-100/18 bg-white/[0.035] px-2.5 py-1 text-xs text-cyan-50/68 transition-colors hover:border-cyan-100/30 hover:bg-cyan-100/[0.08]">
              <Plus className="h-3 w-3" /> 新增场景
            </button>
          </div>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.035]">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.045]">
                <tr>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">场景名</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">描述</th>
                  <th className="px-4 py-2 text-right font-medium text-gray-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {project.scenes.map((scene) => (
                  <tr key={scene.id} className="hover:bg-gray-50/50 cursor-pointer" onClick={() => openAssetEdit("scene", scene)}>
                    <td className="px-4 py-3 font-medium text-gray-800">{scene.name}</td>
                    <td className="px-4 py-3 text-gray-600">{scene.description}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={(e) => { e.stopPropagation(); openAssetEdit("scene", scene); }} className="text-xs inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-gray-600 hover:bg-gray-100">
                          <Eye className="h-3 w-3" /> 查看/修改
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); removeAsset("scene", scene.id); }} className="text-xs inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50">
                          <Trash2 className="h-3 w-3" /> 删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 道具列表 */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-medium text-white/50">道具列表（{project.props.length}）</h3>
            <button onClick={() => openAssetCreate("prop")} className="inline-flex items-center gap-1 rounded-full border border-cyan-100/18 bg-white/[0.035] px-2.5 py-1 text-xs text-cyan-50/68 transition-colors hover:border-cyan-100/30 hover:bg-cyan-100/[0.08]">
              <Plus className="h-3 w-3" /> 新增道具
            </button>
          </div>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.035]">
            <table className="w-full text-sm">
              <thead className="bg-white/[0.045]">
                <tr>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">道具名</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">描述</th>
                  <th className="px-4 py-2 text-right font-medium text-gray-500">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {project.props.map((prop) => (
                  <tr key={prop.id} className="hover:bg-gray-50/50 cursor-pointer" onClick={() => openAssetEdit("prop", prop)}>
                    <td className="px-4 py-3 font-medium text-gray-800">{prop.name}</td>
                    <td className="px-4 py-3 text-gray-600">{prop.description}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={(e) => { e.stopPropagation(); openAssetEdit("prop", prop); }} className="text-xs inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-gray-600 hover:bg-gray-100">
                          <Eye className="h-3 w-3" /> 查看/修改
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); removeAsset("prop", prop.id); }} className="text-xs inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-red-600 hover:bg-red-50">
                          <Trash2 className="h-3 w-3" /> 删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 剧本内容 */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-white/82">
            <div className="h-1.5 w-1.5 rounded-full bg-cyan-100/80 shadow-[0_0_12px_rgba(103,232,249,0.28)]" />
            剧本内容
          </h2>
          <div className="flex items-center gap-2">
            <button
              onClick={downloadExtractedContent}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.035] px-3 py-1.5 text-xs text-white/46 transition-colors hover:border-cyan-100/25 hover:bg-cyan-100/[0.08] hover:text-cyan-50/72"
            >
              <Download className="h-3.5 w-3.5" />
              下载提取内容
            </button>
          {hasScript && !hasAnalysis && (
            <button
              onClick={handleConfirmScript}
              disabled={confirmingScript}
              className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
            >
              {confirmingScript ? (
                <><svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg> 正在结构化分析中…</>
              ) : (
                <>✓ 确认剧本，开始解析</>
              )}
            </button>
          )}
          {hasScript && hasAnalysis && (
            <>
              <span className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-green-700 bg-green-50 rounded-lg font-medium">
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                剧本已确认
              </span>
              <button
                onClick={handleDiffExtract}
                disabled={diffExtracting || reparsing}
                className="px-3 py-1.5 text-xs rounded-lg border border-amber-300 text-amber-700 hover:bg-amber-50 inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {diffExtracting ? (
                  <><svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg> 分析变更中…</>
                ) : (
                  <><RefreshCw className="h-3.5 w-3.5" /> 重新提取资产</>
                )}
              </button>
              <button
                onClick={handleReparse}
                disabled={reparsing || diffExtracting}
                className="px-3 py-1.5 text-xs rounded-lg border border-blue-300 text-blue-700 hover:bg-blue-50 inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {reparsing ? (
                  <><svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg> 重新解析中…</>
                ) : (
                  <><Sparkles className="h-3.5 w-3.5" /> 重新解析剧本</>
                )}
              </button>
            </>
          )}
          </div>
        </div>

        <div className="space-y-3">
          {project.episodes.map((episode) => (
            <div key={episode.id} className="rounded-lg border border-gray-200 overflow-hidden">
              <button
                onClick={() => toggleEpisode(episode.id)}
                className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 hover:bg-gray-100 transition-colors"
              >
                <div className="flex items-center gap-3">
                  {expandedEpisodes.includes(episode.id) ? (
                    <ChevronDown className="h-4 w-4 text-gray-400" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-gray-400" />
                  )}
                  <span className="font-medium text-gray-800">
                    第{episode.number}集：{episode.title}
                  </span>
                </div>
                <div className="flex gap-2 items-center">
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => { e.stopPropagation(); openScriptEditor(episode); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); openScriptEditor(episode); } }}
                    className="text-[11px] rounded-md border border-indigo-200 text-indigo-600 px-2 py-1 hover:bg-indigo-50 cursor-pointer select-none"
                  >
                    编辑剧本
                  </span>
                  {episode.characters.slice(0, 3).map((charId) => {
                    const char = project.characters.find((c) => c.id === charId);
                    return char ? (
                      <Badge key={charId} variant="secondary" className="text-[10px]">
                        {char.name}
                      </Badge>
                    ) : null;
                  })}
                </div>
              </button>

              {expandedEpisodes.includes(episode.id) && (
                <>
                  {/* Episode metadata */}
                  <div className="px-4 pt-4">
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div className="rounded-md bg-blue-50 p-2">
                        <span className="text-blue-600 font-medium">角色：</span>
                        <span className="text-blue-800">
                          {episode.characters
                            .map((id) => project.characters.find((c) => c.id === id)?.name)
                            .filter(Boolean)
                            .join("、")}
                        </span>
                      </div>
                      <div className="rounded-md bg-green-50 p-2">
                        <span className="text-green-600 font-medium">场景：</span>
                        <span className="text-green-800">
                          {episode.scenes
                            .map((id) => project.scenes.find((s) => s.id === id)?.name)
                            .filter(Boolean)
                            .join("、")}
                        </span>
                      </div>
                      <div className="rounded-md bg-amber-50 p-2">
                        <span className="text-amber-600 font-medium">道具：</span>
                        <span className="text-amber-800">
                          {episode.props
                            .map((id) => project.props.find((p) => p.id === id)?.name)
                            .filter(Boolean)
                            .join("、")}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Script content with highlighting */}
                  <EpisodeScript
                    episode={episode}
                  />
                </>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 角色/场景/道具编辑弹窗 */}
      {assetEditorOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={() => setAssetEditorOpen(null)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative w-full max-w-2xl rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h3 className="text-base font-semibold text-gray-800">
                {assetMode === "create" ? "新增" : "编辑"}
                {assetEditorOpen === "character" ? "角色" : assetEditorOpen === "scene" ? "场景" : "道具"}
              </h3>
              <button onClick={() => setAssetEditorOpen(null)} className="text-gray-400 hover:text-gray-600"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label className="text-xs text-gray-500">名称</label>
                <input value={assetName} onChange={(e) => setAssetName(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300" />
              </div>
              {assetEditorOpen === "character" && (
                <div>
                  <label className="text-xs text-gray-500">角色类型</label>
                  <select value={assetType} onChange={(e) => setAssetType(e.target.value as any)} className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300">
                    <option value="主角">主角</option>
                    <option value="配角">配角</option>
                    <option value="龙套">龙套</option>
                  </select>
                </div>
              )}
              {assetEditorOpen === "prop" && (
                <div>
                  <label className="text-xs text-gray-500">道具类型</label>
                  <select value={assetCategory} onChange={(e) => setAssetCategory(e.target.value)} className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300">
                    <option value="场景道具">场景道具</option>
                    <option value="角色配饰">角色配饰</option>
                    <option value="共用道具">共用道具</option>
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs text-gray-500">描述</label>
                <textarea value={assetDescription} onChange={(e) => setAssetDescription(e.target.value)} rows={6} className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300" />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t px-5 py-4">
              <button onClick={() => setAssetEditorOpen(null)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">取消</button>
              <button onClick={saveAsset} disabled={assetSaving} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700 disabled:opacity-50">
                {assetSaving ? "保存中..." : "保存"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 剧本编辑弹窗 */}
      {scriptEditorEpisode && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={() => setScriptEditorEpisode(null)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
          <div className="relative w-full max-w-4xl rounded-xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b px-5 py-4">
              <h3 className="text-base font-semibold text-gray-800">编辑剧本：第{scriptEditorEpisode.number}集</h3>
              <button onClick={() => setScriptEditorEpisode(null)} className="text-gray-400 hover:text-gray-600"><X className="h-5 w-5" /></button>
            </div>
            <div className="p-5">
              <textarea
                value={scriptEditingText}
                onChange={(e) => setScriptEditingText(e.target.value)}
                rows={22}
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-mono outline-none focus:border-indigo-300"
              />
            </div>
            <div className="flex items-center justify-end gap-2 border-t px-5 py-4">
              <button onClick={() => setScriptEditorEpisode(null)} className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">取消</button>
              <button onClick={saveScriptEdit} disabled={scriptSaving} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm text-white hover:bg-indigo-700 disabled:opacity-50">
                {scriptSaving ? "保存中..." : "保存剧本"}
              </button>
            </div>
          </div>
        </div>
      )}

      {diffResult && (
        <AssetDiffPreview
          data={diffResult}
          onConfirm={handleDiffConfirm}
          onCancel={() => setDiffResult(null)}
          loading={diffApplying}
        />
      )}
    </div>
  );
}
