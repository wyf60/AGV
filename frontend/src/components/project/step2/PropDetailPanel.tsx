"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { Prop, Episode, Character } from "@/types/project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Sparkles, Loader2, ImageIcon, Package, AlertCircle, Pencil, Users, Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { EditPropModal } from "./EditPropModal";
import { ImageLightbox } from "./EditAppearanceModal";

interface PropDetailPageProps {
  props: Prop[];
  selectedId: string;
  projectId: string;
  episodes?: Episode[];
  characters?: Character[];
  visualStyle?: string;
  onSelect: (id: string) => void;
  onBack: () => void;
  onRefresh?: () => void;
  parentGeneratingIds?: Set<string>;
  onAddGenerating?: (id: string) => void;
}

const CATEGORY_OPTIONS = [
  { value: "角色配饰", label: "角色配饰", color: "purple" },
  { value: "场景道具", label: "场景道具", color: "gray" },
  { value: "共用道具", label: "共用道具", color: "blue" },
] as const;

export function PropDetailPage({
  props,
  selectedId,
  projectId,
  episodes = [],
  characters = [],
  visualStyle,
  onSelect,
  onBack,
  onRefresh,
  parentGeneratingIds,
  onAddGenerating,
}: PropDetailPageProps) {
  const [editProp, setEditProp] = useState<Prop | null>(null);
  const [uploadingAssetId, setUploadingAssetId] = useState<string | null>(null);
  const [lightboxImages, setLightboxImages] = useState<{ url: string; label: string }[] | null>(null);
  const [lightboxInitIdx, setLightboxInitIdx] = useState(0);
  const [editingRelatedChars, setEditingRelatedChars] = useState(false);
  const [selectedCharIds, setSelectedCharIds] = useState<Set<string>>(new Set());
  const [savingRelated, setSavingRelated] = useState(false);
  const [savingCategory, setSavingCategory] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const STORAGE_KEY = `generating-prop:${projectId}`;
  const [generatingPropIds, setGeneratingPropIds] = useState<Set<string>>(() => {
    const ids = new Set<string>();
    props.forEach(p => {
      if (p.assets.some(a => a.status === 'generating')) ids.add(p.id);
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

  const persistIds = useCallback((ids: Set<string>) => {
    try {
      if (ids.size > 0) {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]));
      } else {
        sessionStorage.removeItem(STORAGE_KEY);
      }
    } catch {}
  }, [STORAGE_KEY]);

  const addGeneratingPropId = useCallback((id: string) => {
    setGeneratingPropIds((prev) => {
      const next = new Set(prev).add(id);
      persistIds(next);
      return next;
    });
  }, [persistIds]);

  const removeGeneratingPropId = useCallback((id: string) => {
    setGeneratingPropIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      persistIds(next);
      return next;
    });
  }, [persistIds]);

  const prop = props.find((p) => p.id === selectedId);
  if (!prop) return null;

  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetType !== "prop") return;
      if (event.status === "generating") {
        addGeneratingPropId(event.assetId);
      } else if (event.status === "completed" || event.status === "failed") {
        removeGeneratingPropId(event.assetId);
        onRefreshRef.current?.();
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    propsUpdateCount.current += 1;
    const isFirstUpdate = propsUpdateCount.current <= 1;
    setGeneratingPropIds(prev => {
      const next = new Set<string>();
      props.forEach(p => {
        if (p.assets.some(a => a.status === 'generating')) next.add(p.id);
        else if (isFirstUpdate && prev.has(p.id)) next.add(p.id);
        else if (!isFirstUpdate && prev.has(p.id) && !p.assets.some(a => a.status === 'completed' || a.status === 'failed')) next.add(p.id);
      });
      return next;
    });
  }, [props]);

  useEffect(() => {
    persistIds(generatingPropIds);
  }, [generatingPropIds, persistIds]);

  const handleGenerateAll = async () => {
    addGeneratingPropId(prop.id);
    onAddGenerating?.(prop.id);
    try {
      await api.regenerateAsset(projectId, "prop", prop.id);
    } catch {
      removeGeneratingPropId(prop.id);
    }
  };

  const isGenerating = generatingPropIds.has(prop.id) || (parentGeneratingIds?.has(prop.id) ?? false) || prop.assets.some((a) => a.status === "generating");

  const handleCategoryChange = async (newCategory: string) => {
    if (newCategory === prop.category || savingCategory) return;
    setSavingCategory(true);
    try {
      await api.updateProp(projectId, prop.id, { category: newCategory });
      if (newCategory === '共用道具' && !editingRelatedChars) {
        setSelectedCharIds(new Set(prop.relatedCharacterIds || []));
        setEditingRelatedChars(true);
      }
      onRefresh?.();
    } catch {}
    setSavingCategory(false);
  };

  return (
    <div className="pb-24">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 mb-6 text-sm">
        <button
          onClick={onBack}
          className="flex items-center gap-1 text-gray-500 hover:text-orange-600 transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
          <span>返回</span>
        </button>
        <ChevronRight className="h-3 w-3 text-gray-300" />
        <button onClick={onBack} className="text-gray-500 hover:text-orange-600 transition-colors">
          全部道具
        </button>
        <ChevronRight className="h-3 w-3 text-gray-300" />
        <span className="text-gray-800 font-medium">{prop.name}</span>
      </div>

      <div className="flex gap-6 min-h-[calc(100vh-280px)]">
        {/* Left sidebar: prop list */}
        <div className="w-20 shrink-0 space-y-1">
          {props.map((p) => {
            const propIsGenerating = generatingPropIds.has(p.id) || p.assets.some(a => a.status === 'generating');
            return (
              <button
                key={p.id}
                onClick={() => onSelect(p.id)}
                className={cn(
                  "flex w-full flex-col items-center gap-1.5 rounded-xl px-1.5 py-3 transition-all",
                  selectedId === p.id
                    ? "bg-orange-50 ring-1 ring-orange-200"
                    : "hover:bg-gray-50"
                )}
              >
                <div className="relative">
                  {propIsGenerating && (
                    <div className="absolute -inset-1 rounded-lg border-2 border-transparent border-t-orange-500 border-r-orange-400 animate-spin" />
                  )}
                  <div className={cn(
                    "h-12 w-12 rounded-lg overflow-hidden flex items-center justify-center text-white text-sm font-medium bg-white",
                    selectedId === p.id ? "ring-2 ring-orange-400" : "",
                    propIsGenerating ? "ring-2 ring-orange-300 animate-pulse" : ""
                  )}>
                    {p.assets[0]?.imageUrl ? (
                      <img src={p.assets[0].imageUrl} alt={p.name} loading="lazy" className="h-full w-full object-contain" />
                    ) : (
                      <div className={cn(
                        "h-full w-full flex items-center justify-center",
                        selectedId === p.id ? "bg-orange-400" : "bg-gray-300"
                      )}>
                        <Package className="h-5 w-5" />
                      </div>
                    )}
                  </div>
                </div>
                <span className={cn(
                  "text-[10px] text-center leading-tight",
                  selectedId === p.id ? "text-orange-700 font-medium" : "text-gray-500"
                )}>
                  {p.name}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: Detail content */}
        <div className="flex-1 min-w-0">
          {/* Prop header */}
          <div className="flex items-start gap-5 mb-8 p-5 rounded-2xl bg-white border border-gray-100 shadow-sm">
            <div className="flex flex-col items-center gap-2">
              <div className="h-20 w-20 rounded-2xl overflow-hidden shrink-0 bg-white border border-gray-100">
                {prop.assets[0]?.imageUrl ? (
                  <img src={prop.assets[0].imageUrl} alt={prop.name} loading="lazy" className="h-full w-full object-contain" />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white text-xl font-medium">
                    <Package className="h-8 w-8" />
                  </div>
                )}
              </div>
              {prop.sourceSheetCropUrl && (
                <div className="h-14 w-14 rounded-lg overflow-hidden border border-dashed border-orange-200 bg-orange-50/50" title="设定图裁切">
                  <img src={prop.sourceSheetCropUrl} alt="裁切预览" className="h-full w-full object-contain" />
                </div>
              )}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <h2 className="text-xl font-bold text-gray-800">{prop.name}</h2>
              </div>
              <p className="text-sm text-gray-600 leading-relaxed mb-3">
                {prop.description}
              </p>
              {/* Category segmented control */}
              <div className="flex items-center gap-1 p-0.5 bg-gray-100 rounded-lg w-fit">
                {CATEGORY_OPTIONS.map((opt) => {
                  const isActive = (prop.category || '场景道具') === opt.value;
                  return (
                    <button
                      key={opt.value}
                      disabled={savingCategory}
                      onClick={() => handleCategoryChange(opt.value)}
                      className={cn(
                        "px-3 py-1.5 text-xs font-medium rounded-md transition-all",
                        isActive
                          ? opt.color === "purple"
                            ? "bg-white text-purple-700 shadow-sm ring-1 ring-purple-200"
                            : opt.color === "blue"
                              ? "bg-white text-blue-700 shadow-sm ring-1 ring-blue-200"
                              : "bg-white text-gray-700 shadow-sm ring-1 ring-gray-200"
                          : "text-gray-500 hover:text-gray-700 hover:bg-gray-50",
                        savingCategory && "opacity-50 cursor-not-allowed"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
                {savingCategory && <Loader2 className="h-3 w-3 animate-spin text-gray-400 ml-1" />}
              </div>
            </div>
          </div>

          {/* Related characters */}
          <div className="mb-8">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-gray-700">关联角色</h3>
              {!editingRelatedChars ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs text-gray-500 hover:text-purple-600"
                  onClick={() => {
                    setSelectedCharIds(new Set(prop.relatedCharacterIds || []));
                    setEditingRelatedChars(true);
                  }}
                >
                  <Pencil className="h-3 w-3 mr-1" />编辑
                </Button>
              ) : (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-green-600 hover:text-green-700"
                    disabled={savingRelated}
                    onClick={async () => {
                      setSavingRelated(true);
                      try {
                        const ids = [...selectedCharIds];
                        const newCategory = ids.length > 0 && prop.category === '场景道具' ? '角色配饰' : undefined;
                        await api.updateProp(projectId, prop.id, {
                          relatedCharacterIds: ids,
                          ...(newCategory ? { category: newCategory } : {}),
                        });
                        onRefresh?.();
                      } catch {}
                      setSavingRelated(false);
                      setEditingRelatedChars(false);
                    }}
                  >
                    {savingRelated ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3 mr-1" />}
                    保存
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs text-gray-500"
                    onClick={() => setEditingRelatedChars(false)}
                  >
                    <X className="h-3 w-3 mr-1" />取消
                  </Button>
                </div>
              )}
            </div>

            {editingRelatedChars ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {characters.map((char) => {
                  const baseApp = char.appearances?.find(a => a.type === '基础形象');
                  const selected = selectedCharIds.has(char.id);
                  return (
                    <button
                      key={char.id}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors",
                        selected ? "border-purple-300 bg-purple-50" : "border-gray-200 bg-white hover:border-purple-200",
                      )}
                      onClick={() => {
                        setSelectedCharIds(prev => {
                          const next = new Set(prev);
                          if (next.has(char.id)) next.delete(char.id);
                          else next.add(char.id);
                          return next;
                        });
                      }}
                    >
                      <div className="h-8 w-8 rounded-full overflow-hidden bg-purple-200 shrink-0">
                        {baseApp?.imageUrl ? (
                          <img src={baseApp.imageUrl} alt={char.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-purple-600 text-xs font-medium">
                            {char.name.charAt(0)}
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-800 truncate block">{char.name}</span>
                        <span className="text-[10px] text-gray-400">{char.type}</span>
                      </div>
                      {selected && <Check className="h-4 w-4 text-purple-600 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ) : prop.relatedCharacterIds && prop.relatedCharacterIds.length > 0 ? (
              <div className="flex flex-wrap gap-3">
                {prop.relatedCharacterIds.map((charId) => {
                  const char = characters.find(c => c.id === charId);
                  if (!char) return null;
                  const baseApp = char.appearances?.find(a => a.type === '基础形象');
                  return (
                    <div key={charId} className="flex items-center gap-2 rounded-lg border border-purple-100 bg-purple-50/50 px-3 py-2">
                      <div className="h-8 w-8 rounded-full overflow-hidden bg-purple-200 shrink-0">
                        {baseApp?.imageUrl ? (
                          <img src={baseApp.imageUrl} alt={char.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-purple-600 text-xs font-medium">
                            {char.name.charAt(0)}
                          </div>
                        )}
                      </div>
                      <span className="text-sm text-purple-700 font-medium">{char.name}</span>
                      <Badge variant="outline" className="text-[9px] border-purple-200 text-purple-500">
                        {char.type || '角色'}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-gray-400 flex items-center gap-1">
                <Users className="h-3 w-3" />
                暂无关联角色，点击编辑可添加
              </p>
            )}
          </div>

          {/* Episode info */}
          <div className="mb-8">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">出现剧集</h3>
            <div className="flex flex-wrap gap-2">
              {prop.episodeIds.length > 0 ? (
                prop.episodeIds.map((epId) => {
                  const ep = episodes.find(e => e.id === epId);
                  return (
                    <Badge key={epId} variant="secondary" className="text-xs bg-orange-50 text-orange-700">
                      {ep ? `第${ep.number}集` : `第${prop.episodeIds.indexOf(epId) + 1}集`}
                    </Badge>
                  );
                })
              ) : (
                <span className="text-xs text-gray-400">未分配到任何剧集</span>
              )}
            </div>
          </div>

          {/* Prop assets */}
          <div>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-gray-700">
                道具视角
                {prop.assets.some((a) => a.status === "pending") && (
                  <span className="ml-2 text-xs text-orange-500 font-normal">
                    {prop.assets.filter((a) => a.status === "pending").length}个形象待补充
                  </span>
                )}
              </h3>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-full text-xs"
                  onClick={() => setEditProp(prop)}
                >
                  编辑道具
                </Button>
                <Button
                  size="sm"
                  className="rounded-full bg-orange-500 text-xs hover:bg-orange-600"
                  onClick={handleGenerateAll}
                  disabled={isGenerating}
                >
                  {isGenerating ? (
                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                  ) : (
                    <Sparkles className="mr-1 h-3 w-3" />
                  )}
                  生成所有视角
                  <span className="ml-1 opacity-80">⚡120</span>
                </Button>
              </div>
            </div>

            <div className="flex gap-4 overflow-x-auto pb-2">
              {prop.assets.length === 0 && (
                <PropAssetCard
                  asset={null}
                  isGenerating={isGenerating}
                  onEdit={() => setEditProp(prop)}
                  onUpload={null}
                  uploadingId={null}
                />
              )}
              {prop.assets.map((asset) => (
                <PropAssetCard
                  key={asset.id}
                  asset={asset}
                  isGenerating={generatingPropIds.has(prop.id) || asset.status === 'generating'}
                  onEdit={() => setEditProp(prop)}
                  onUpload={() => {
                    setUploadingAssetId(asset.id);
                    fileInputRef.current?.click();
                  }}
                  onZoom={() => {
                    const completed = prop.assets.filter(a => a.imageUrl && a.status === 'completed');
                    if (completed.length === 0) return;
                    const currentIdx = completed.findIndex(a => a.id === asset.id);
                    setLightboxImages(completed.map(a => ({ url: a.imageUrl!, label: a.name })));
                    setLightboxInitIdx(currentIdx >= 0 ? currentIdx : 0);
                  }}
                  uploadingId={uploadingAssetId}
                />
              ))}
            </div>
          </div>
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
            const result = await api.uploadFile(file, `props/${prop.id}`);
            const imageUrl = result.url;
            await api.updatePropAssetImage(projectId, uploadingAssetId, imageUrl);
            onRefresh?.();
          } catch (err: any) {
            alert(err.message || '上传失败');
          } finally {
            setUploadingAssetId(null);
            e.target.value = '';
          }
        }}
      />

      {/* Edit Modal */}
      {editProp && (
        <EditPropModal
          prop={editProp}
          projectId={projectId}
          visualStyle={visualStyle}
          onClose={() => setEditProp(null)}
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
    </div>
  );
}

function PropAssetCard({
  asset,
  isGenerating,
  onEdit,
  onUpload,
  onZoom,
  uploadingId,
}: {
  asset: { id: string; name: string; imageUrl: string | null; viewType?: string; status: string; errorMessage?: string | null } | null;
  isGenerating: boolean;
  onEdit: () => void;
  onUpload: (() => void) | null;
  onZoom?: () => void;
  uploadingId: string | null;
}) {
  const assetId = asset?.id ?? '__new__';
  const hasImage = !!asset?.imageUrl;
  const isFailed = asset?.status === 'failed';
  const canZoom = !isGenerating && !isFailed && hasImage && !!onZoom;

  return (
    <div className={cn(
      "w-52 shrink-0 group relative rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md",
      isGenerating
        ? "border-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.4)] animate-pulse"
        : isFailed
          ? "border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.3)]"
          : "border-gray-100 hover:border-orange-200"
    )}>
      {isGenerating && (
        <div className="absolute inset-0 z-10 rounded-xl pointer-events-none" style={{
          background: 'linear-gradient(90deg, transparent, rgba(251,146,60,0.3), transparent)',
          backgroundSize: '200% 100%',
          animation: 'shimmer 2s linear infinite',
        }} />
      )}
      <div
        className={cn("relative aspect-[3/4] bg-white", canZoom && "cursor-zoom-in")}
        onClick={canZoom ? onZoom : undefined}
      >
        {!isGenerating && !isFailed && hasImage && (
          <img src={asset!.imageUrl!} alt={asset!.name} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
        )}
        {isGenerating && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-100/80">
            <Loader2 className="h-6 w-6 animate-spin text-orange-500" />
            <span className="mt-2 text-xs text-orange-500 font-medium">生成中...</span>
          </div>
        )}
        {!isGenerating && isFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-50/90 p-3">
            <div className="h-8 w-8 rounded-full bg-red-100 flex items-center justify-center mb-2">
              <AlertCircle className="h-4 w-4 text-red-500" />
            </div>
            <span className="text-xs font-medium text-red-600 text-center">生成失败</span>
            {asset?.errorMessage && (
              <span className="mt-1 text-[10px] text-red-500 text-center line-clamp-3 leading-tight">{asset.errorMessage}</span>
            )}
          </div>
        )}
        {!isGenerating && !isFailed && !hasImage && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-50">
            <ImageIcon className="h-8 w-8 text-orange-200" />
            <span className="mt-2 text-xs text-orange-400 font-medium">
              {asset ? '基础道具图' : '基础道具图'}
            </span>
            <span className="text-[10px] text-gray-400 mt-0.5">点击生成</span>
          </div>
        )}

        {/* Hover actions */}
        <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 pointer-events-none">
          <button
            onClick={(e) => { e.stopPropagation(); onEdit(); }}
            className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
          >
            <Pencil className="inline mr-1 h-3 w-3" />
            编辑形象
          </button>
          {onUpload && (
            <button
              disabled={uploadingId === assetId}
              onClick={(e) => { e.stopPropagation(); onUpload(); }}
              className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
            >
              {uploadingId === assetId
                ? <Loader2 className="inline mr-1 h-3 w-3 animate-spin" />
                : <ImageIcon className="inline mr-1 h-3 w-3" />}
              替换图片
            </button>
          )}
        </div>

        <Badge className="absolute bottom-2 left-2 bg-orange-500/90 text-[9px]">
          {asset?.status === 'completed' ? '基础形象' : '待生成'}
        </Badge>
      </div>

      <div className="p-2.5">
        <p className="text-xs font-medium text-gray-700 truncate">{asset?.name || '基础道具图'}</p>
        <p className="text-[10px] text-gray-400 mt-0.5">
          {asset?.viewType
            ? asset.viewType === "front" ? "正面" : asset.viewType === "three-quarter" ? "侧面" : asset.viewType === "top" ? "俯视" : asset.viewType
            : "正面"}
        </p>
      </div>
    </div>
  );
}
