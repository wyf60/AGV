"use client";

import { useState, useEffect } from "react";
import type { Project, Episode, StoryboardShot } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Camera,
  Clock,
  Volume2,
  Music,
  Palette,
  Move,
  Loader2,
  ImageIcon,
  AlertCircle,
  X,
  Download,
  Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { EditShotModal } from "./EditShotModal";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";

interface Step3Props {
  project: Project;
  onNext: () => void;
  onPrev: () => void;
  onRefresh?: () => void;
  onDetailViewChange?: (isDetail: boolean) => void;
}

const COST_PER_EPISODE = 80;

const STORYBOARD_TIMEOUT_MS = 3 * 60 * 1000; // 3 分钟

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时（${Math.round(ms / 1000)}s未响应），请重试`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function Step3Storyboard({ project, onNext, onPrev, onRefresh, onDetailViewChange }: Step3Props) {
  const [generatingAll, setGeneratingAll] = useState(false);
  const [generatingEpisodes, setGeneratingEpisodes] = useState<Set<string>>(new Set());
  const [viewingEpisodeId, setViewingEpisodeIdRaw] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem(`step3-detail-${project.id}`);
    }
    return null;
  });
  const [editingShot, setEditingShot] = useState<StoryboardShot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const setViewingEpisodeId = (id: string | null) => {
    setViewingEpisodeIdRaw(id);
    onDetailViewChange?.(!!id);
    if (id) sessionStorage.setItem(`step3-detail-${project.id}`, id);
    else sessionStorage.removeItem(`step3-detail-${project.id}`);
  };

  // Keep parent informed on mount if we restored from sessionStorage
  useEffect(() => {
    onDetailViewChange?.(!!viewingEpisodeId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 监听分镜画面生成 WS 推送，实时刷新数据
  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetType !== "storyboard") return;
      // 任一镜头状态变化都触发一次 refetch（让 react-query 拉最新 storyboard）
      if (event.status === "completed" || event.status === "failed" || event.status === "generating") {
        onRefresh?.();
      }
    });
    return unsub;
  }, [onRefresh]);

  const viewingEpisode = viewingEpisodeId
    ? project.episodes.find((e) => e.id === viewingEpisodeId) ?? null
    : null;
  const totalCost = project.episodes.length * COST_PER_EPISODE;

  const hasIncompleteAssets =
    project.characters.some((c) => c.appearances.some((a) => a.status !== "completed")) ||
    project.scenes.some((s) => s.assets.some((a) => a.status !== "completed")) ||
    project.props.some((p) => p.assets.some((a) => a.status !== "completed"));

  // 全集分镜画面进度统计（让用户看到 stage 2 自动生图的进度）
  const allShots = project.episodes.flatMap((ep) => ep.storyboard);
  const totalShots = allShots.length;
  const completedShots = allShots.filter((s) => s.status === "completed" && s.imageUrl).length;
  const generatingShots = allShots.filter((s) => s.status === "generating").length;
  const failedShots = allShots.filter((s) => s.status === "failed").length;
  const isAutoGenerating = totalShots > 0 && generatingShots > 0;

  const handleGenerateAll = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setGeneratingAll(true);
    try {
      const res: any = await withTimeout(
        api.startStep3Storyboard(project.id),
        STORYBOARD_TIMEOUT_MS,
        "拆分分镜",
      );
      setSuccessMsg(res?.detail || "分镜拆解已完成");
      onRefresh?.();
    } catch (err: any) {
      setErrorMsg(err.message || "生成失败");
    } finally {
      setGeneratingAll(false);
    }
  };

  const handleGenerateEpisode = async (episodeId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setGeneratingEpisodes((prev) => new Set(prev).add(episodeId));
    try {
      const res: any = await withTimeout(
        api.retryStage(project.id, "storyboard"),
        STORYBOARD_TIMEOUT_MS,
        "拆分分镜",
      );
      if (res && res.success === false) {
        throw new Error(res.detail || "生成失败");
      }
      setSuccessMsg(res?.detail || "分镜拆解已完成");
      onRefresh?.();
    } catch (err: any) {
      setErrorMsg(err.message || "生成失败");
    } finally {
      setGeneratingEpisodes((prev) => {
        const next = new Set(prev);
        next.delete(episodeId);
        return next;
      });
    }
  };

  // 全屏：集详情子页
  if (viewingEpisode) {
    return (
      <>
        <EpisodeDetailFullPage
          episode={viewingEpisode}
          project={project}
          onClose={() => setViewingEpisodeId(null)}
          onEditShot={(shot) => setEditingShot(shot)}
        />
        {editingShot && (
          <EditShotModal
            shot={editingShot}
            project={project}
            onClose={() => setEditingShot(null)}
            onSave={() => {}}
          />
        )}
      </>
    );
  }

  return (
    <div className="pb-24">
      {/* 反馈条：错误 / 成功 */}
      {errorMsg && (
        <div className="mb-4 flex items-start gap-2 text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="flex-1 break-all whitespace-pre-wrap">{errorMsg}</div>
          <button onClick={() => setErrorMsg(null)} className="text-red-400 hover:text-red-600 shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* 自动生图进度条（stage 2 跑分镜画面期间显示） */}
      {isAutoGenerating && totalShots > 0 && (
        <div className="mb-4 rounded-xl bg-blue-50 border border-blue-200 px-4 py-3">
          <div className="flex items-center gap-2 text-sm text-blue-700 mb-2">
            <Loader2 className="h-4 w-4 animate-spin shrink-0" />
            <span className="font-medium">分镜画面自动生成中</span>
            <span className="text-xs text-blue-500 ml-auto font-mono">
              {completedShots}/{totalShots}
              {failedShots > 0 && <span className="text-red-500 ml-2">失败 {failedShots}</span>}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-blue-100 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all duration-500"
              style={{ width: `${(completedShots / totalShots) * 100}%` }}
            />
          </div>
          <p className="text-[11px] text-blue-500 mt-1.5">
            每张约 30-60 秒，可继续浏览，画面好了会自动出现在卡片上
          </p>
        </div>
      )}

      {successMsg && !errorMsg && (
        <div className="mb-4 flex items-start gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3">
          <Sparkles className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="flex-1">{successMsg}</div>
          <button onClick={() => setSuccessMsg(null)} className="text-green-400 hover:text-green-600 shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Top section: warning + generate all */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
        {hasIncompleteAssets && (
          <div className="flex items-center gap-2 text-sm text-orange-600 bg-orange-50 border border-orange-200 rounded-full px-4 py-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            部分角色、场景、道具尚未配置完毕，建议先完成图片/声音配置
          </div>
        )}
        {!hasIncompleteAssets && <div />}

        <Button
          onClick={handleGenerateAll}
          disabled={generatingAll}
          className="shrink-0 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-5 text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] hover:bg-cyan-100/[0.18]"
        >
          {generatingAll ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="mr-1.5 h-4 w-4" />
          )}
          一键拆分所有分镜
          <span className="ml-1.5 opacity-80">⚡{totalCost}</span>
        </Button>
      </div>

      {/* Episode grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
        {project.episodes.map((episode) => (
          <EpisodeStoryboardCard
            key={episode.id}
            episode={episode}
            isGenerating={generatingEpisodes.has(episode.id) || generatingAll}
            onGenerate={() => handleGenerateEpisode(episode.id)}
            onView={() => setViewingEpisodeId(episode.id)}
          />
        ))}
      </div>

      {/* Edit Shot Modal */}
      {editingShot && (
        <EditShotModal
          shot={editingShot}
          project={project}
          onClose={() => setEditingShot(null)}
          onSave={() => {}}
        />
      )}

      {/* Bottom Navigation */}
      <div className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-center gap-4 border-t border-white/10 bg-black/35 py-4 backdrop-blur-2xl">
        <Button variant="outline" onClick={onPrev} className="rounded-full border-white/10 bg-white/[0.055] px-8 text-white/68 hover:bg-white/[0.085] hover:text-white">
          <ChevronLeft className="mr-1 h-4 w-4" />
          上一步
        </Button>
        <Button onClick={onNext} className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-8 text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] hover:bg-cyan-100/[0.18]">
          下一步
          <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

/* ─── Episode Card ─── */

function EpisodeStoryboardCard({
  episode,
  isGenerating,
  onGenerate,
  onView,
}: {
  episode: Episode;
  isGenerating: boolean;
  onGenerate: () => void;
  onView: () => void;
}) {
  const hasStoryboard = episode.storyboard.length > 0;
  const firstImage = episode.storyboard.find((s) => s.imageUrl)?.imageUrl;

  return (
    <div className="group flex flex-col rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden transition-all hover:border-indigo-200 hover:shadow-md">
      {/* Episode header */}
      <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-100">
        <span className="text-sm font-semibold text-gray-700">第{episode.number}集</span>
        {hasStoryboard && (
          <Badge className="bg-green-100 text-green-700 text-[10px]">
            {episode.storyboard.length}镜
          </Badge>
        )}
      </div>

      {/* Thumbnail */}
      <div className="relative aspect-[4/3] bg-gradient-to-br from-gray-100 to-gray-200 flex items-center justify-center overflow-hidden">
        {firstImage ? (
          <img
            src={firstImage}
            alt={`第${episode.number}集`}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : isGenerating ? (
          <div className="flex flex-col items-center gap-2 text-gray-400">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-400" />
            <span className="text-xs">拆分中...</span>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-gray-400">
            <ImageIcon className="h-8 w-8" />
            <span className="text-xs font-medium">待拆分</span>
          </div>
        )}

        {/* Hover overlay for episodes with storyboard */}
        {hasStoryboard && (
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <button
              onClick={onView}
              className="flex items-center gap-1.5 rounded-full bg-white/90 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-white transition-colors"
            >
              <Eye className="h-4 w-4" />
              查看分镜
            </button>
          </div>
        )}
      </div>

      {/* Title + action */}
      <div className="flex flex-col gap-2 p-3">
        <p className="text-sm font-medium text-gray-800 truncate" title={`第${episode.number}集: ${episode.title}`}>
          第{episode.number}集: {episode.title}
        </p>

        {hasStoryboard ? (
          <Button
            size="sm"
            variant="outline"
            className="w-full rounded-full border-white/10 bg-white/[0.035] text-xs text-white/62 hover:border-cyan-100/22 hover:bg-cyan-100/[0.08] hover:text-cyan-50/78"
            onClick={onView}
          >
            <Eye className="mr-1 h-3 w-3" />
            查看分镜
          </Button>
        ) : (
          <Button
            size="sm"
            className="w-full rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] text-xs text-cyan-50 hover:bg-cyan-100/[0.18]"
            disabled={isGenerating}
            onClick={onGenerate}
          >
            {isGenerating ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="mr-1 h-3 w-3" />
            )}
            拆分分镜
            <span className="ml-1 opacity-80">⚡{COST_PER_EPISODE}</span>
          </Button>
        )}
      </div>
    </div>
  );
}

/* ─── Episode Detail Full Page ─── */

function EpisodeDetailFullPage({
  episode,
  project,
  onClose,
  onEditShot,
}: {
  episode: Episode;
  project: Project;
  onClose: () => void;
  onEditShot: (shot: StoryboardShot) => void;
}) {
  const totalDuration = episode.storyboard.reduce((acc, s) => acc + s.duration, 0);

  return (
    <div className="fixed inset-0 z-30 bg-gray-50/80 backdrop-blur-sm flex flex-col">
      {/* Top bar */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-6 py-4 bg-white border-b border-gray-100 shadow-sm shrink-0">
        <div className="flex items-center gap-4">
          <button
            onClick={onClose}
            className="flex items-center gap-1 text-sm text-gray-500 hover:text-indigo-600 transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            返回
          </button>
          <div className="h-5 w-px bg-gray-200" />
          <h3 className="text-lg font-bold text-gray-800">
            第{episode.number}集: {episode.title}
          </h3>
          <div className="flex items-center gap-3 text-sm text-gray-500">
            <Badge className="bg-indigo-100 text-indigo-700">{episode.storyboard.length} 镜</Badge>
            <span>
              总时长 {Math.floor(totalDuration / 60)}:
              {String(totalDuration % 60).padStart(2, "0")}
            </span>
          </div>
        </div>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Shot list (scrollable, full width) */}
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-6 py-6 space-y-4">
          {episode.storyboard.map((shot) => (
            <ShotCard
              key={shot.id}
              shot={shot}
              project={project}
              onEdit={() => onEditShot(shot)}
            />
          ))}

          {episode.storyboard.length === 0 && (
            <div className="flex flex-col items-center justify-center py-24 text-gray-400">
              <ImageIcon className="h-12 w-12 mb-3" />
              <p className="text-sm">该集暂无分镜数据</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ─── Shot Card (used inside detail modal) ─── */

function ShotCard({
  shot,
  project,
  onEdit,
}: {
  shot: StoryboardShot;
  project: Project;
  onEdit: () => void;
}) {
  const [generating, setGenerating] = useState(false);
  const scene = project.scenes.find((s) => s.id === shot.sceneId);
  const characters = shot.characterIds
    .map((id) => project.characters.find((c) => c.id === id))
    .filter(Boolean);

  // 关联场景的"代表图"：鸟瞰 > wide > 全景 > 第一张
  const sceneThumb = scene?.assets.find(
    (a) => (a.viewType === "bird-eye" || a.viewType === "wide") && a.imageUrl,
  )?.imageUrl
    || scene?.assets.find(
      (a) => (a.viewType === "panorama-720" || a.viewType === "panoramic") && a.imageUrl,
    )?.imageUrl
    || scene?.assets.find((a) => a.imageUrl)?.imageUrl
    || null;

  // 关联角色的头像（取每个角色 appearance[0] 的 imageUrl，最多 2 个）
  const characterThumbs = characters
    .map((c) => c!.appearances?.[0]?.imageUrl)
    .filter(Boolean)
    .slice(0, 2) as string[];

  return (
    <div className="flex gap-4 rounded-xl border border-gray-100 bg-white p-4 shadow-sm transition-all hover:border-indigo-100 hover:shadow-md">
      {/* Shot preview */}
      <div className="relative h-32 w-24 shrink-0 overflow-hidden rounded-lg">
        {shot.status === "completed" && shot.imageUrl ? (
          <img
            src={shot.imageUrl}
            alt={`镜头 #${shot.order}`}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : shot.status === "completed" ? (
          <div className="h-full w-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center">
            <Camera className="h-6 w-6 text-white/60" />
          </div>
        ) : shot.status === "generating" ? (
          <div className="h-full w-full bg-gradient-to-br from-gray-200 to-gray-300 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
          </div>
        ) : (
          // 未生成：用关联的场景图 + 角色头像作"占位预览"
          <div className="h-full w-full relative bg-gradient-to-br from-gray-100 to-gray-200">
            {sceneThumb ? (
              <>
                <img
                  src={sceneThumb}
                  alt="关联场景"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover opacity-50"
                />
                {/* 半透明遮罩 + "未生成" 文字 */}
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/40" />
              </>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <ImageIcon className="h-6 w-6 text-gray-400" />
              </div>
            )}

            {/* 角色头像叠在底部 */}
            {characterThumbs.length > 0 && (
              <div className="absolute bottom-1 left-1 flex -space-x-1.5">
                {characterThumbs.map((url, i) => (
                  <div
                    key={i}
                    className="h-6 w-6 rounded-full border-2 border-white overflow-hidden bg-gray-300 shadow-sm"
                  >
                    <img
                      src={url}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}

            {/* "未生成"小标签 */}
            <div className="absolute bottom-1 right-1">
              <span className="text-[9px] text-white/90 bg-black/50 rounded px-1 py-0.5 backdrop-blur-sm">
                未生成
              </span>
            </div>
          </div>
        )}
        <div className="absolute top-1 left-1">
          <Badge className="bg-black/70 text-[9px] font-mono tracking-wide">{shot.shotLabel || `#${shot.order}`}</Badge>
        </div>
      </div>

      {/* Shot details */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1.5 text-[11px] text-gray-500 font-mono">
          {shot.sceneNumber != null && (
            <span className="rounded bg-indigo-50 text-indigo-600 px-1.5 py-0.5">
              第{shot.sceneNumber}场
            </span>
          )}
          {shot.cutNumber != null && (
            <span className="rounded bg-purple-50 text-purple-600 px-1.5 py-0.5">
              C{String(shot.cutNumber).padStart(2, "0")}
              {shot.subCut ? `-${shot.subCut}` : ""}
            </span>
          )}
          <span className="text-gray-400">总序 #{shot.order}</span>
        </div>
        <div className="flex items-start justify-between mb-2">
          <p className="text-sm font-medium text-gray-800 leading-relaxed">{shot.description}</p>
          <StatusBadge status={shot.status} />
        </div>

        <div className="flex flex-wrap gap-2 mb-2">
          <MetaTag icon={Camera} label={shot.shotType} />
          <MetaTag icon={Move} label={shot.cameraMovement} />
          <MetaTag icon={Palette} label={shot.colorMood} />
          <MetaTag icon={Clock} label={`${shot.duration}s`} />
          {shot.soundEffects.length > 0 && (
            <MetaTag icon={Volume2} label={shot.soundEffects.join("+")} />
          )}
          {shot.bgmNote && <MetaTag icon={Music} label={shot.bgmNote} />}
        </div>

        <div className="flex items-center gap-3 text-xs text-gray-500">
          {characters.length > 0 && <span>👤 {characters.map((c) => c!.name).join("、")}</span>}
          {scene && <span>📍 {scene.name}</span>}
        </div>

        {(shot.dialogue || shot.narration) && (
          <div className="mt-2 rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-600 italic">
            {shot.dialogue && <p>💬 &quot;{shot.dialogue}&quot;</p>}
            {shot.narration && <p>🎙️ {shot.narration}</p>}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-col gap-2 shrink-0">
        <button
          onClick={onEdit}
          className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs text-gray-600 hover:border-indigo-300 hover:text-indigo-600 transition-colors"
        >
          编辑
        </button>
        <button
          disabled={generating}
          onClick={async () => {
            setGenerating(true);
            try {
              await api.regenerateAsset(project.id, "shot", shot.id);
            } catch (err: any) {
              console.error("[shot regenerate]", err);
              window.alert(err.message || "生成失败");
            } finally {
              setGenerating(false);
            }
          }}
          className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs text-indigo-600 hover:bg-indigo-100 transition-colors disabled:opacity-50"
        >
          {generating ? "生成中..." : "生成 ⚡20"}
        </button>
      </div>
    </div>
  );
}

/* ─── Helpers ─── */

function MetaTag({
  icon: Icon,
  label,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-600">
      <Icon className="h-3 w-3" />
      {label}
    </span>
  );
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { label: string; className: string }> = {
    completed: { label: "已完成", className: "bg-green-100 text-green-700" },
    generating: { label: "生成中", className: "bg-blue-100 text-blue-700" },
    pending: { label: "待生成", className: "bg-gray-100 text-gray-600" },
    failed: { label: "失败", className: "bg-red-100 text-red-700" },
  };
  const c = config[status] || config.pending;
  return (
    <Badge className={cn("text-[10px] font-normal", c.className)}>{c.label}</Badge>
  );
}
