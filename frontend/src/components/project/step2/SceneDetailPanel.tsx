"use client";

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import type { Scene, SceneAsset, Episode } from "@/types/project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Loader2,
  ImageIcon,
  MapPin,
  AlertCircle,
  Pencil,
  RefreshCw,
  Trash2,
  Plus,
  Globe,
  Mountain,
  Maximize2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { EditSceneModal } from "./EditSceneModal";
import { EditSceneViewModal } from "./EditSceneViewModal";
import { ImageLightbox } from "./EditAppearanceModal";
import { PanoramaViewer } from "./PanoramaViewer";
import { Panorama360Slicer } from "./Panorama360Slicer";

interface SceneDetailPageProps {
  scenes: Scene[];
  selectedId: string;
  projectId: string;
  episodes?: Episode[];
  visualStyle?: string;
  onSelect: (id: string) => void;
  onBack: () => void;
  onRefresh?: () => void;
  parentGeneratingIds?: Set<string>;
  onAddGenerating?: (id: string) => void;
}

// 视图类型常量
const VIEW_TYPES = {
  BIRD_EYE: "bird-eye",
  WIDE: "wide", // 旧字段，与 bird-eye 等价回退
  PANORAMA: "panorama-720",
  PANORAMA_LEGACY: "panoramic", // 旧字段，前端兼容显示
  MEDIUM: "medium",
  CLOSEUP: "closeup",
  DISTANT: "distant",
} as const;

const STANDARD_VIEWS: Array<{ key: string; label: string; icon: typeof MapPin }> = [
  { key: VIEW_TYPES.MEDIUM, label: "中景", icon: MapPin },
  { key: VIEW_TYPES.CLOSEUP, label: "特写", icon: MapPin },
  { key: VIEW_TYPES.DISTANT, label: "远景", icon: MapPin },
];

// 已知所有"系统视角"（不在自定义区显示）
const SYSTEM_VIEW_TYPES = new Set<string>([
  VIEW_TYPES.BIRD_EYE,
  VIEW_TYPES.WIDE,
  VIEW_TYPES.PANORAMA,
  VIEW_TYPES.PANORAMA_LEGACY,
  VIEW_TYPES.MEDIUM,
  VIEW_TYPES.CLOSEUP,
  VIEW_TYPES.DISTANT,
]);

export function SceneDetailPage({
  scenes,
  selectedId,
  projectId,
  episodes = [],
  visualStyle,
  onSelect,
  onBack,
  onRefresh,
  parentGeneratingIds,
  onAddGenerating,
}: SceneDetailPageProps) {
  const [editScene, setEditScene] = useState<Scene | null>(null);
  const [editingView, setEditingView] = useState<{
    viewType: string;
    viewLabel: string;
    asset: SceneAsset | null;
    isBirdEye?: boolean;
  } | null>(null);
  const [previewingPanorama, setPreviewingPanorama] = useState<{ url: string; title: string } | null>(null);
  const [slicerExpanded, setSlicerExpanded] = useState(false);
  const [uploadingAssetId, setUploadingAssetId] = useState<string | null>(null);
  const [lightboxImages, setLightboxImages] = useState<{ url: string; label: string }[] | null>(null);
  const [lightboxInitIdx, setLightboxInitIdx] = useState(0);
  const [customInput, setCustomInput] = useState("");
  const [generatingViewKeys, setGeneratingViewKeys] = useState<Set<string>>(new Set());
  const [batchGenerating, setBatchGenerating] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const STORAGE_KEY = `generating-scene:${projectId}`;
  const [generatingSceneIds, setGeneratingSceneIds] = useState<Set<string>>(() => {
    const ids = new Set<string>();
    scenes.forEach((s) => {
      if (s.assets.some((a) => a.status === "generating")) ids.add(s.id);
    });
    try {
      const stored = sessionStorage.getItem(STORAGE_KEY);
      if (stored) JSON.parse(stored).forEach((id: string) => ids.add(id));
    } catch {}
    return ids;
  });
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const propsUpdateCount = useRef(0);

  const persistIds = useCallback(
    (ids: Set<string>) => {
      try {
        if (ids.size > 0) sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
        else sessionStorage.removeItem(STORAGE_KEY);
      } catch {}
    },
    [STORAGE_KEY],
  );

  const addGeneratingSceneId = useCallback(
    (id: string) => {
      setGeneratingSceneIds((prev) => {
        const next = new Set(prev).add(id);
        persistIds(next);
        return next;
      });
    },
    [persistIds],
  );

  const removeGeneratingSceneId = useCallback(
    (id: string) => {
      setGeneratingSceneIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        persistIds(next);
        return next;
      });
    },
    [persistIds],
  );

  const scene = scenes.find((s) => s.id === selectedId);
  if (!scene) return null;

  // 资产分组
  const { birdEye, panorama, viewByKey, customAssets } = useMemo(() => {
    const result = {
      birdEye: null as SceneAsset | null,
      panorama: null as SceneAsset | null,
      viewByKey: new Map<string, SceneAsset>(),
      customAssets: [] as SceneAsset[],
    };
    for (const a of scene.assets) {
      const v = a.viewType;
      if (v === VIEW_TYPES.BIRD_EYE || v === VIEW_TYPES.WIDE) {
        // 鸟瞰优先于 wide
        if (!result.birdEye || v === VIEW_TYPES.BIRD_EYE) result.birdEye = a;
      } else if (v === VIEW_TYPES.PANORAMA || v === VIEW_TYPES.PANORAMA_LEGACY) {
        if (!result.panorama || v === VIEW_TYPES.PANORAMA) result.panorama = a;
      } else if (v === VIEW_TYPES.MEDIUM || v === VIEW_TYPES.CLOSEUP || v === VIEW_TYPES.DISTANT) {
        result.viewByKey.set(v, a);
      } else if (v && !SYSTEM_VIEW_TYPES.has(v)) {
        result.customAssets.push(a);
      }
    }
    return result;
  }, [scene.assets]);

  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetType !== "scene") return;
      if (event.status === "generating") {
        addGeneratingSceneId(event.assetId);
      } else if (event.status === "completed" || event.status === "failed") {
        removeGeneratingSceneId(event.assetId);
        onRefreshRef.current?.();
      }
    });
    return unsub;
  }, [addGeneratingSceneId, removeGeneratingSceneId]);

  // ESC 关闭全景预览
  useEffect(() => {
    if (!previewingPanorama) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewingPanorama(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewingPanorama]);

  useEffect(() => {
    propsUpdateCount.current += 1;
    const isFirstUpdate = propsUpdateCount.current <= 1;
    setGeneratingSceneIds((prev) => {
      const next = new Set<string>();
      scenes.forEach((s) => {
        if (s.assets.some((a) => a.status === "generating")) next.add(s.id);
        else if (isFirstUpdate && prev.has(s.id)) next.add(s.id);
        else if (
          !isFirstUpdate &&
          prev.has(s.id) &&
          !s.assets.some((a) => a.status === "completed" || a.status === "failed")
        )
          next.add(s.id);
      });
      return next;
    });
  }, [scenes]);

  useEffect(() => {
    persistIds(generatingSceneIds);
  }, [generatingSceneIds, persistIds]);

  // === 单视角生成（中景/特写/远景）===
  const generateSingleView = async (viewKey: string, label: string) => {
    setGeneratingViewKeys((prev) => new Set(prev).add(viewKey));
    addGeneratingSceneId(scene.id);
    onAddGenerating?.(scene.id);
    try {
      // 后端 single-view 路径通过 customPrompt 嵌入 [viewType:xxx] 标签
      const customPrompt = `[viewType:${viewKey}] ${label}视角`;
      await api.regenerateAsset(
        projectId,
        "scene",
        scene.id,
        undefined,
        "single-view",
        customPrompt,
      );
    } catch (err: any) {
      alert(err?.message || "生成失败");
      removeGeneratingSceneId(scene.id);
    } finally {
      setGeneratingViewKeys((prev) => {
        const next = new Set(prev);
        next.delete(viewKey);
        return next;
      });
    }
  };

  // === 自定义视角生成 ===
  const generateCustomView = async () => {
    const text = customInput.trim();
    if (!text) return;
    const viewKey = text.toLowerCase().replace(/\s+/g, "-");
    setGeneratingViewKeys((prev) => new Set(prev).add(viewKey));
    addGeneratingSceneId(scene.id);
    try {
      const customPrompt = `[viewType:${viewKey}] ${text}`;
      await api.regenerateAsset(projectId, "scene", scene.id, undefined, "single-view", customPrompt);
      setCustomInput("");
    } catch (err: any) {
      alert(err?.message || "生成失败");
      removeGeneratingSceneId(scene.id);
    } finally {
      setGeneratingViewKeys((prev) => {
        const next = new Set(prev);
        next.delete(viewKey);
        return next;
      });
    }
  };

  // === 鸟瞰图重新生成 ===
  const regenerateBirdEye = async () => {
    const viewKey = "bird-eye";
    setGeneratingViewKeys((prev) => new Set(prev).add(viewKey));
    addGeneratingSceneId(scene.id);
    try {
      // 调 default 路径会重新生成主图并衍生多视角；这里我们想只生成主图
      // 用 single-view + viewType:wide 触发主图重生成
      await api.regenerateAsset(projectId, "scene", scene.id, undefined, "front");
    } catch (err: any) {
      alert(err?.message || "生成失败");
      removeGeneratingSceneId(scene.id);
    } finally {
      setGeneratingViewKeys((prev) => {
        const next = new Set(prev);
        next.delete(viewKey);
        return next;
      });
    }
  };

  // === 全景图独立生成 ===
  const regeneratePanorama = async () => {
    const viewKey = "panorama-720";
    setGeneratingViewKeys((prev) => new Set(prev).add(viewKey));
    addGeneratingSceneId(scene.id);
    try {
      const customPrompt = `[viewType:panorama-720] 360°全景图`;
      await api.regenerateAsset(projectId, "scene", scene.id, undefined, "single-view", customPrompt);
    } catch (err: any) {
      alert(err?.message || "生成失败");
      removeGeneratingSceneId(scene.id);
    } finally {
      setGeneratingViewKeys((prev) => {
        const next = new Set(prev);
        next.delete(viewKey);
        return next;
      });
    }
  };

  // === 一键补齐未生成 ===
  const handleBatchFillMissing = async () => {
    setBatchGenerating(true);
    addGeneratingSceneId(scene.id);
    try {
      // three-views 路径已加 skipExisting=true，不会覆盖已生成的
      await api.regenerateAsset(projectId, "scene", scene.id, undefined, "three-views");
    } catch (err: any) {
      alert(err?.message || "生成失败");
    } finally {
      setBatchGenerating(false);
    }
  };

  // === 删除自定义视角资产 ===
  const handleDeleteCustom = async (assetId: string, name: string) => {
    if (!confirm(`确定删除"${name}"视角吗？`)) return;
    try {
      await api.deleteSceneAsset(projectId, assetId);
      onRefresh?.();
    } catch (err: any) {
      alert(err?.message || "删除失败");
    }
  };

  const isSceneGenerating =
    generatingSceneIds.has(scene.id) ||
    (parentGeneratingIds?.has(scene.id) ?? false) ||
    scene.assets.some((a) => a.status === "generating");

  const lightboxAll = useMemo(() => {
    return scene.assets
      .filter((a) => a.imageUrl && a.status === "completed")
      .map((a) => ({ url: a.imageUrl!, label: a.name }));
  }, [scene.assets]);

  const openLightbox = (asset: SceneAsset) => {
    if (!asset.imageUrl || asset.status !== "completed") return;
    const idx = lightboxAll.findIndex((x) => x.url === asset.imageUrl);
    setLightboxImages(lightboxAll);
    setLightboxInitIdx(idx >= 0 ? idx : 0);
  };

  return (
    <div className="pb-24">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 mb-6 text-sm">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-gray-500 hover:text-blue-600 transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>返回</span>
        </button>
        <ChevronRight className="h-3 w-3 text-gray-300" />
        <button onClick={onBack} className="text-gray-500 hover:text-blue-600 transition-colors">
          全部场景
        </button>
        <ChevronRight className="h-3 w-3 text-gray-300" />
        <span className="text-gray-800 font-medium truncate max-w-[200px]">{scene.name}</span>
      </div>

      <div className="flex gap-6 min-h-[calc(100vh-280px)]">
        {/* Left sidebar: scene list */}
        <div className="w-20 shrink-0 space-y-1">
          {scenes.map((s) => {
            const sceneIsGenerating =
              generatingSceneIds.has(s.id) || s.assets.some((a) => a.status === "generating");
            const thumbAsset =
              s.assets.find((a) => a.viewType === "bird-eye") ||
              s.assets.find((a) => a.viewType === "wide") ||
              s.assets[0];
            return (
              <button
                key={s.id}
                onClick={() => onSelect(s.id)}
                className={cn(
                  "flex w-full flex-col items-center gap-1.5 rounded-xl px-1.5 py-3 transition-all",
                  selectedId === s.id ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-gray-50",
                )}
              >
                <div className="relative">
                  {sceneIsGenerating && (
                    <div className="absolute -inset-1 rounded-lg border-2 border-transparent border-t-blue-500 border-r-blue-400 animate-spin" />
                  )}
                  <div
                    className={cn(
                      "h-12 w-12 rounded-lg overflow-hidden flex items-center justify-center text-white text-sm font-medium bg-white",
                      selectedId === s.id ? "ring-2 ring-blue-400" : "",
                      sceneIsGenerating ? "ring-2 ring-blue-300 animate-pulse" : "",
                    )}
                  >
                    {thumbAsset?.imageUrl ? (
                      <img
                        src={thumbAsset.imageUrl}
                        alt={s.name}
                        loading="lazy"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <div
                        className={cn(
                          "h-full w-full flex items-center justify-center",
                          selectedId === s.id ? "bg-blue-500" : "bg-gray-300",
                        )}
                      >
                        <MapPin className="h-5 w-5" />
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={cn(
                    "text-[10px] text-center leading-tight",
                    selectedId === s.id ? "text-blue-700 font-medium" : "text-gray-500",
                  )}
                >
                  {s.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: Detail content */}
        <div className="flex-1 min-w-0 space-y-8">
          {/* Scene header */}
          <div className="flex items-start gap-5 p-5 rounded-2xl bg-white border border-gray-100 shadow-sm">
            <div className="h-20 w-20 rounded-2xl overflow-hidden shrink-0 bg-white border border-gray-100">
              {birdEye?.imageUrl ? (
                <img
                  src={birdEye.imageUrl}
                  alt={scene.name}
                  loading="lazy"
                  className="h-full w-full object-contain"
                />
              ) : (
                <div className="h-full w-full bg-gradient-to-br from-blue-400 to-indigo-500 flex items-center justify-center text-white text-xl font-medium">
                  <MapPin className="h-8 w-8" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-3 mb-2">
                <h2 className="text-xl font-bold text-gray-800">{scene.name}</h2>
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full text-xs"
                  onClick={() => setEditScene(scene)}
                >
                  <Pencil className="mr-1 h-3 w-3" />
                  编辑场景
                </Button>
              </div>
              {scene.description && (
                <p className="text-sm text-gray-600 leading-relaxed">{scene.description}</p>
              )}
              <div className="flex flex-wrap gap-2 mt-3">
                {scene.episodeIds.length > 0 ? (
                  scene.episodeIds.map((epId) => {
                    const ep = episodes.find((e) => e.id === epId);
                    return (
                      <Badge
                        key={epId}
                        variant="secondary"
                        className="text-xs bg-blue-50 text-blue-700"
                      >
                        {ep ? `第${ep.number}集` : `第${scene.episodeIds.indexOf(epId) + 1}集`}
                      </Badge>
                    );
                  })
                ) : (
                  <span className="text-xs text-gray-400">未分配到任何剧集</span>
                )}
              </div>
            </div>
          </div>

          {/* === 主图区：场景主图 + 360° 全景 === */}
          <Section title="主图">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <MainImageCard
                kind="bird-eye"
                asset={birdEye}
                isGenerating={generatingViewKeys.has("bird-eye") || birdEye?.status === "generating"}
                onGenerate={regenerateBirdEye}
                onEdit={() =>
                  setEditingView({
                    viewType: "bird-eye",
                    viewLabel: "场景主图",
                    asset: birdEye,
                    isBirdEye: true,
                  })
                }
                onUpload={() => {
                  if (!birdEye?.id) return;
                  setUploadingAssetId(birdEye.id);
                  fileInputRef.current?.click();
                }}
                onZoom={() => birdEye && openLightbox(birdEye)}
                uploadingId={uploadingAssetId}
              />
              <MainImageCard
                kind="panorama"
                asset={panorama}
                isGenerating={
                  generatingViewKeys.has("panorama-720") || panorama?.status === "generating"
                }
                onGenerate={regeneratePanorama}
                onEdit={() =>
                  setEditingView({
                    viewType: "panorama-720",
                    viewLabel: "360° 全景",
                    asset: panorama,
                  })
                }
                onUpload={() => {
                  if (!panorama?.id) return;
                  setUploadingAssetId(panorama.id);
                  fileInputRef.current?.click();
                }}
                onZoom={() => panorama && openLightbox(panorama)}
                onPreview={
                  panorama?.imageUrl && panorama.status === "completed"
                    ? () =>
                        setPreviewingPanorama({
                          url: panorama.imageUrl!,
                          title: `${scene.name} · 360° 沉浸预览`,
                        })
                    : undefined
                }
                uploadingId={uploadingAssetId}
                disabledHint={!birdEye?.imageUrl ? "需先生成场景主图" : undefined}
              />
            </div>

            {/* 全景图存在时展示「360° 拆分」可折叠面板 */}
            {panorama?.imageUrl && panorama.status === "completed" && (
              <div className="mt-3">
                <button
                  onClick={() => setSlicerExpanded((v) => !v)}
                  className="flex items-center gap-1.5 text-xs text-gray-600 hover:text-blue-600 transition-colors"
                >
                  <span className={cn("inline-block transition-transform", slicerExpanded && "rotate-90")}>▶</span>
                  360° 拆分为多张透视图（可作为分镜参考）
                </button>
                {slicerExpanded && (
                  <div className="mt-2">
                    <Panorama360Slicer
                      projectId={projectId}
                      scene={scene}
                      panorama={panorama}
                      onChanged={() => onRefresh?.()}
                    />
                  </div>
                )}
              </div>
            )}
          </Section>

          {/* === 多视角区 === */}
          <Section
            title="多视角"
            subtitle="基于场景主图衍生，用于不同景别的镜头匹配"
            right={
              <Button
                size="sm"
                variant="outline"
                className="rounded-full text-xs border-blue-200 text-blue-600 hover:bg-blue-50"
                onClick={handleBatchFillMissing}
                disabled={batchGenerating || !birdEye?.imageUrl}
                title={!birdEye?.imageUrl ? "需先生成场景主图" : undefined}
              >
                {batchGenerating ? (
                  <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="mr-1 h-3 w-3" />
                )}
                一键补齐未生成
                <span className="ml-1 opacity-80">⚡120</span>
              </Button>
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {STANDARD_VIEWS.map((v) => {
                const asset = viewByKey.get(v.key);
                const isGen = generatingViewKeys.has(v.key) || asset?.status === "generating";
                return (
                  <ViewCard
                    key={v.key}
                    label={v.label}
                    asset={asset}
                    isGenerating={isGen}
                    canGenerate={!!birdEye?.imageUrl}
                    onGenerate={() => generateSingleView(v.key, v.label)}
                    onEdit={() =>
                      setEditingView({
                        viewType: v.key,
                        viewLabel: v.label,
                        asset: asset || null,
                      })
                    }
                    onZoom={() => asset && openLightbox(asset)}
                    onUpload={
                      asset
                        ? () => {
                            setUploadingAssetId(asset.id);
                            fileInputRef.current?.click();
                          }
                        : null
                    }
                    uploadingId={uploadingAssetId}
                  />
                );
              })}
            </div>
          </Section>

          {/* === 自定义视角区 === */}
          <Section title="自定义视角" subtitle="输入任意角度描述，独立生成">
            <div className="flex gap-2 mb-3">
              <input
                type="text"
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customInput.trim()) generateCustomView();
                }}
                placeholder="例如：仰拍、侧后方、夜景视角…"
                className="flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-blue-300"
                disabled={!birdEye?.imageUrl}
              />
              <Button
                onClick={generateCustomView}
                disabled={!customInput.trim() || !birdEye?.imageUrl}
                className="rounded-lg bg-blue-600 hover:bg-blue-700 text-xs"
              >
                <Plus className="mr-1 h-3 w-3" />
                生成 ⚡20
              </Button>
            </div>
            {!birdEye?.imageUrl && (
              <p className="text-xs text-gray-400 mb-3">需先生成场景主图后才可生成自定义视角</p>
            )}

            {customAssets.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {customAssets.map((asset) => (
                  <ViewCard
                    key={asset.id}
                    label={asset.name || asset.viewType || "自定义"}
                    asset={asset}
                    isGenerating={
                      asset.status === "generating" || generatingViewKeys.has(asset.viewType || "")
                    }
                    canGenerate
                    onGenerate={() => generateSingleView(asset.viewType || "", asset.name)}
                    onEdit={() =>
                      setEditingView({
                        viewType: asset.viewType || "",
                        viewLabel: asset.name || asset.viewType || "自定义",
                        asset,
                      })
                    }
                    onZoom={() => openLightbox(asset)}
                    onUpload={() => {
                      setUploadingAssetId(asset.id);
                      fileInputRef.current?.click();
                    }}
                    onDelete={() => handleDeleteCustom(asset.id, asset.name)}
                    uploadingId={uploadingAssetId}
                  />
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>

      {/* Hidden file input for image replacement */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onAbort={() => setUploadingAssetId(null)}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file || !uploadingAssetId) {
            setUploadingAssetId(null);
            return;
          }
          try {
            const result = await api.uploadFile(file, `scenes/${scene.id}`);
            const imageUrl = result.url;
            await api.updateSceneAssetImage(projectId, uploadingAssetId, imageUrl);
            onRefresh?.();
          } catch (err: any) {
            alert(err.message || "上传失败");
          } finally {
            setUploadingAssetId(null);
            e.target.value = "";
          }
        }}
      />

      {/* Edit Modal — 整体场景编辑（包含远景主图 + 多视角，旧入口） */}
      {editScene && (
        <EditSceneModal
          scene={editScene}
          projectId={projectId}
          visualStyle={visualStyle}
          onClose={() => setEditScene(null)}
          onRegenerated={() => onRefresh?.()}
        />
      )}

      {/* 单视角编辑 Modal — 每个卡片的"编辑"按钮调起 */}
      {editingView && (
        <EditSceneViewModal
          projectId={projectId}
          sceneId={scene.id}
          sceneName={scene.name}
          sceneDescription={scene.description}
          visualStyle={visualStyle}
          viewType={editingView.viewType}
          viewLabel={editingView.viewLabel}
          asset={editingView.asset}
          birdEyeAsset={birdEye}
          isBirdEye={editingView.isBirdEye}
          onClose={() => setEditingView(null)}
          onRegenerated={() => onRefresh?.()}
        />
      )}

      {lightboxImages && (
        <ImageLightbox
          images={lightboxImages}
          initialIndex={lightboxInitIdx}
          onClose={() => setLightboxImages(null)}
        />
      )}

      {/* 全景图沉浸式预览（three.js 360°） */}
      {previewingPanorama && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black">
          <div className="flex items-center justify-between px-5 py-3 bg-black/80 border-b border-white/10 shrink-0">
            <div className="flex items-center gap-2 text-white">
              <Globe className="h-4 w-4 text-blue-400" />
              <span className="text-sm font-medium">{previewingPanorama.title}</span>
              <span className="text-[10px] text-white/50 ml-2">拖拽旋转 · 滚轮缩放 · ESC 退出</span>
            </div>
            <button
              onClick={() => setPreviewingPanorama(null)}
              className="text-white/70 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <PanoramaViewer
              imageUrl={previewingPanorama.url}
              mode="equirect"
              title={previewingPanorama.title}
              onClose={() => setPreviewingPanorama(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Section wrapper ─── */
function Section({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="flex items-end justify-between mb-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-800">{title}</h3>
          {subtitle && <p className="text-xs text-gray-400 mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

/* ─── 主图卡（鸟瞰 / 全景） ─── */
function MainImageCard({
  kind,
  asset,
  isGenerating,
  onGenerate,
  onEdit,
  onUpload,
  onZoom,
  onPreview,
  uploadingId,
  disabledHint,
}: {
  kind: "bird-eye" | "panorama";
  asset: SceneAsset | null;
  isGenerating: boolean;
  onGenerate: () => void;
  onEdit: () => void;
  onUpload: () => void;
  onZoom: () => void;
  onPreview?: () => void;  // 仅全景卡片提供：进入沉浸式 360° 浏览
  uploadingId: string | null;
  disabledHint?: string;
}) {
  const Icon = kind === "bird-eye" ? Mountain : Globe;
  const title = kind === "bird-eye" ? "场景主图" : "360° 全景";
  const aspect = kind === "bird-eye" ? "aspect-[16/9]" : "aspect-[2/1]";
  const hasImage = !!asset?.imageUrl && asset.status === "completed";
  const isFailed = asset?.status === "failed";
  const canZoom = hasImage && !isGenerating;

  return (
    <div
      className={cn(
        "group rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md",
        isGenerating
          ? "border-blue-400 shadow-[0_0_12px_rgba(59,130,246,0.4)] animate-pulse"
          : isFailed
            ? "border-red-300"
            : "border-gray-100 hover:border-blue-200",
      )}
    >
      {isGenerating && (
        <div
          className="absolute inset-0 z-10 rounded-xl pointer-events-none"
          style={{
            background: "linear-gradient(90deg, transparent, rgba(59,130,246,0.3), transparent)",
            backgroundSize: "200% 100%",
            animation: "shimmer 2s linear infinite",
          }}
        />
      )}

      {/* 顶部信息条（不再放按钮） */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50/50">
        <div className="flex items-center gap-1.5">
          <Icon className="h-3.5 w-3.5 text-blue-500" />
          <span className="text-xs font-semibold text-gray-700">{title}</span>
          {hasImage && <Badge className="bg-green-100 text-green-700 text-[9px]">已生成</Badge>}
          {!hasImage && !isGenerating && !isFailed && (
            <Badge className="bg-gray-100 text-gray-500 text-[9px]">待生成</Badge>
          )}
          {isFailed && <Badge className="bg-red-100 text-red-700 text-[9px]">失败</Badge>}
        </div>
        {/* 待生成状态保留生成按钮（hover 时无图无内容可放按钮） */}
        {!hasImage && !isGenerating && !isFailed && (
          <button
            onClick={onGenerate}
            disabled={!!disabledHint}
            title={disabledHint}
            className={cn(
              "text-xs px-2 py-0.5 rounded-full inline-flex items-center gap-1",
              disabledHint
                ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                : "bg-blue-600 text-white hover:bg-blue-700",
            )}
          >
            <Sparkles className="h-3 w-3" />
            生成 ⚡20
          </button>
        )}
      </div>

      <div
        className={cn(
          "relative bg-gradient-to-br from-gray-50 to-gray-100",
          aspect,
          canZoom && "cursor-zoom-in",
        )}
        onClick={canZoom ? onZoom : undefined}
      >
        {hasImage && (
          <img
            src={asset!.imageUrl!}
            alt={title}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        {isGenerating && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-100/80">
            <Loader2 className="h-8 w-8 animate-spin text-blue-500" />
            <span className="mt-2 text-xs text-blue-500 font-medium">生成中...</span>
          </div>
        )}
        {!hasImage && !isGenerating && !isFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400">
            <Icon className="h-10 w-10 mb-1.5" />
            <span className="text-xs">{disabledHint || "尚未生成"}</span>
          </div>
        )}
        {isFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-50">
            <AlertCircle className="h-8 w-8 text-red-400 mb-1.5" />
            <span className="text-xs text-red-600 font-medium">生成失败</span>
            {asset?.errorMessage && (
              <span className="mt-1 text-[10px] text-red-500 text-center px-3 line-clamp-2">
                {asset.errorMessage}
              </span>
            )}
          </div>
        )}

        {/* Hover actions（与角色卡一致） */}
        {hasImage && !isGenerating && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 pointer-events-none">
            {onPreview && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onPreview();
                }}
                className="pointer-events-auto rounded-lg bg-blue-600 text-white px-3 py-1.5 text-xs font-medium shadow-sm hover:bg-blue-700"
                title="进入 360° 沉浸式预览"
              >
                <Globe className="inline mr-1 h-3 w-3" />
                全景预览
              </button>
            )}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
            >
              <Pencil className="inline mr-1 h-3 w-3" />
              编辑场景
            </button>
            <button
              disabled={uploadingId === asset?.id}
              onClick={(e) => {
                e.stopPropagation();
                onUpload();
              }}
              className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
            >
              {uploadingId === asset?.id ? (
                <Loader2 className="inline mr-1 h-3 w-3 animate-spin" />
              ) : (
                <ImageIcon className="inline mr-1 h-3 w-3" />
              )}
              替换图片
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── 多视角 / 自定义视角卡 ─── */
function ViewCard({
  label,
  asset,
  isGenerating,
  canGenerate,
  onGenerate,
  onEdit,
  onZoom,
  onUpload,
  onDelete,
  uploadingId,
}: {
  label: string;
  asset: SceneAsset | undefined;
  isGenerating: boolean;
  canGenerate: boolean;
  onGenerate: () => void;
  onEdit: () => void;
  onZoom: () => void;
  onUpload: (() => void) | null;
  onDelete?: () => void;
  uploadingId: string | null;
}) {
  const hasImage = !!asset?.imageUrl && asset.status === "completed";
  const isFailed = asset?.status === "failed";
  const canZoom = hasImage && !isGenerating;

  return (
    <div
      className={cn(
        "group rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md",
        isGenerating
          ? "border-blue-400 shadow-[0_0_12px_rgba(59,130,246,0.4)] animate-pulse"
          : isFailed
            ? "border-red-300"
            : "border-gray-100 hover:border-blue-200",
      )}
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100 bg-gray-50/50">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-semibold text-gray-700 truncate">{label}</span>
          {hasImage && (
            <Badge className="bg-green-100 text-green-700 text-[9px] shrink-0">已生成</Badge>
          )}
          {!hasImage && !isGenerating && !isFailed && (
            <Badge className="bg-gray-100 text-gray-500 text-[9px] shrink-0">待生成</Badge>
          )}
          {isFailed && <Badge className="bg-red-100 text-red-700 text-[9px] shrink-0">失败</Badge>}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onDelete && (
            <button
              onClick={onDelete}
              className="text-gray-400 hover:text-red-500 p-1 rounded hover:bg-red-50"
              title="删除"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
          {/* 待生成状态：显示生成按钮（hover 无图可放按钮） */}
          {!hasImage && !isGenerating && !isFailed && (
            <button
              onClick={onGenerate}
              disabled={!canGenerate}
              className={cn(
                "text-xs px-2 py-0.5 rounded-full inline-flex items-center gap-1",
                !canGenerate
                  ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                  : "bg-blue-600 text-white hover:bg-blue-700",
              )}
            >
              <Sparkles className="h-3 w-3" />
              生成 ⚡20
            </button>
          )}
        </div>
      </div>
      <div
        className={cn(
          "relative aspect-[16/9] bg-gradient-to-br from-gray-50 to-gray-100",
          canZoom && "cursor-zoom-in",
        )}
        onClick={canZoom ? onZoom : undefined}
      >
        {hasImage && (
          <img
            src={asset!.imageUrl!}
            alt={label}
            loading="lazy"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        {isGenerating && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-100/80">
            <Loader2 className="h-6 w-6 animate-spin text-blue-500" />
            <span className="mt-1.5 text-[10px] text-blue-500 font-medium">生成中...</span>
          </div>
        )}
        {!hasImage && !isGenerating && !isFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400">
            <ImageIcon className="h-8 w-8 mb-1" />
            <span className="text-[10px]">尚未生成</span>
          </div>
        )}
        {isFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-50">
            <AlertCircle className="h-6 w-6 text-red-400 mb-1" />
            <span className="text-[10px] text-red-600">生成失败</span>
          </div>
        )}

        {/* Hover actions（与角色卡一致：图片中央浮出两个白底按钮） */}
        {hasImage && !isGenerating && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 pointer-events-none">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onEdit();
              }}
              className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
            >
              <Pencil className="inline mr-1 h-3 w-3" />
              编辑场景
            </button>
            {onUpload && (
              <button
                disabled={uploadingId === asset?.id}
                onClick={(e) => {
                  e.stopPropagation();
                  onUpload();
                }}
                className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
              >
                {uploadingId === asset?.id ? (
                  <Loader2 className="inline mr-1 h-3 w-3 animate-spin" />
                ) : (
                  <ImageIcon className="inline mr-1 h-3 w-3" />
                )}
                替换图片
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
