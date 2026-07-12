"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import type { Character, CharacterAppearance, Episode, Prop } from "@/types/project";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, Loader2, Pencil, ImageIcon, Volume2, ZoomIn } from "lucide-react";
import { cn } from "@/lib/utils";
import { EditAppearanceModal, ImageLightbox } from "./EditAppearanceModal";
import { EditSheetModal } from "./EditSheetModal";
import { VoiceSelectModal } from "./VoiceSelectModal";
import { api } from "@/lib/api";
import { connectSocket, onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { useQueryClient } from "@tanstack/react-query";

interface CharacterDetailPageProps {
  characters: Character[];
  selectedId: string;
  projectId: string;
  episodes?: Episode[];
  props?: Prop[];
  visualStyle?: string;
  onSelect: (id: string) => void;
  onBack: () => void;
  onRefresh?: () => void;
  parentGeneratingIds?: Set<string>;
  onAddGenerating?: (id: string) => void;
  onRemoveGenerating?: (id: string) => void;
}

export function CharacterDetailPage({
  characters,
  selectedId,
  projectId,
  episodes = [],
  props = [],
  visualStyle = "3d-realistic",
  onSelect,
  onBack,
  onRefresh,
  parentGeneratingIds,
  onAddGenerating,
}: CharacterDetailPageProps) {
  const queryClient = useQueryClient();
  const [editingAppearance, setEditingAppearance] = useState<CharacterAppearance | null>(null);
  const [editingSheet, setEditingSheet] = useState<CharacterAppearance | null>(null);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [uploadingAppearanceId, setUploadingAppearanceId] = useState<string | null>(null);
  const [lightboxImages, setLightboxImages] = useState<{ url: string; label: string }[] | null>(null);
  const [lightboxInitIdx, setLightboxInitIdx] = useState(0);

  // Use parent-level generating state (survives grid<->detail navigation)
  const generatingIds = parentGeneratingIds ?? new Set<string>();
  const addGeneratingId = useCallback((id: string) => {
    onAddGenerating?.(id);
  }, [onAddGenerating]);

  // Separate generating state for character sheets
  const [generatingSheetIds, setGeneratingSheetIds] = useState<Set<string>>(() => new Set());
  const addGeneratingSheetId = useCallback((id: string) => {
    setGeneratingSheetIds(prev => new Set(prev).add(id));
  }, []);
  const removeGeneratingSheetId = useCallback((id: string) => {
    setGeneratingSheetIds(prev => { const next = new Set(prev); next.delete(id); return next; });
  }, []);

  const [errorToast, setErrorToast] = useState<{ id: string; message: string } | null>(null);
  const [failedMessages, setFailedMessages] = useState<Map<string, string>>(() => {
    const character = characters.find((c) => c.id === selectedId);
    const map = new Map<string, string>();
    character?.appearances.forEach((a) => {
      if (a.status === 'failed' && a.errorMessage) {
        map.set(a.id, a.errorMessage);
      }
    });
    return map;
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync failedMessages for selected character
  useEffect(() => {
    const character = characters.find((c) => c.id === selectedId);
    if (!character) return;
    setFailedMessages((prev) => {
      const next = new Map(prev);
      character.appearances.forEach((a) => {
        if (a.status === 'failed' && a.errorMessage) {
          next.set(a.id, a.errorMessage);
        } else if (a.status !== 'failed') {
          next.delete(a.id);
        }
      });
      return next;
    });
  }, [characters, selectedId]);


  // Keep editingAppearance in sync with latest data from props
  const editingAppearanceId = editingAppearance?.id;
  useEffect(() => {
    if (!editingAppearanceId) return;
    const character = characters.find((c) => c.id === selectedId);
    const latest = character?.appearances.find((a) => a.id === editingAppearanceId);
    if (latest) {
      setEditingAppearance(latest);
    }
  }, [characters, selectedId, editingAppearanceId]);

  useEffect(() => {
    try { connectSocket(); } catch {}
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetType !== 'character') return;
      const isSheetEvent = event.viewMode === 'three-views' || event.viewMode === 'edit-sheet';

      if (event.status === 'generating') {
        if (isSheetEvent) {
          addGeneratingSheetId(event.assetId);
        }
        setFailedMessages((prev) => { const n = new Map(prev); n.delete(event.assetId); return n; });
      } else if (event.status === 'completed') {
        if (isSheetEvent) {
          removeGeneratingSheetId(event.assetId);
        }
        setFailedMessages((prev) => { const n = new Map(prev); n.delete(event.assetId); return n; });
        if (event.imageUrl || event.characterSheetUrl) {
          queryClient.setQueryData(['project', projectId], (old: any) => {
            if (!old) return old;
            return {
              ...old,
              characters: old.characters.map((c: any) => ({
                ...c,
                appearances: c.appearances.map((a: any) =>
                  a.id === event.assetId
                    ? {
                        ...a,
                        imageUrl: event.imageUrl || a.imageUrl,
                        sideImageUrl: event.sideImageUrl ?? a.sideImageUrl,
                        backImageUrl: event.backImageUrl ?? a.backImageUrl,
                        faceCloseupUrl: event.faceCloseupUrl ?? a.faceCloseupUrl,
                        characterSheetUrl: event.characterSheetUrl ?? a.characterSheetUrl,
                        status: 'completed',
                        errorMessage: null,
                      }
                    : a
                ),
              })),
            };
          });
        }
      } else if (event.status === 'failed') {
        if (isSheetEvent) {
          removeGeneratingSheetId(event.assetId);
        }
        const msg = event.errorMessage || '图片生成失败';
        setErrorToast({ id: event.assetId, message: msg });
        setFailedMessages((prev) => new Map(prev).set(event.assetId, msg));
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (errorToast) {
      const timer = setTimeout(() => setErrorToast(null), 8000);
      return () => clearTimeout(timer);
    }
  }, [errorToast]);

  const character = characters.find((c) => c.id === selectedId);
  if (!character) return null;

  return (
    <>
      {/* Error toast */}
      {errorToast && (
        <div className="fixed top-6 right-6 z-[200] max-w-md animate-in slide-in-from-top-2 fade-in">
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 shadow-lg">
            <div className="shrink-0 mt-0.5 h-5 w-5 rounded-full bg-red-100 flex items-center justify-center">
              <span className="text-red-600 text-xs font-bold">!</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-red-800">图片生成失败</p>
              <p className="text-xs text-red-600 mt-0.5 break-words">{errorToast.message}</p>
            </div>
            <button
              onClick={() => setErrorToast(null)}
              className="shrink-0 text-red-400 hover:text-red-600 transition-colors"
            >
              <span className="text-lg leading-none">&times;</span>
            </button>
          </div>
        </div>
      )}

      <div className="pb-24">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 mb-6 text-sm">
          <button
            onClick={onBack}
            className="flex items-center gap-1 text-gray-500 hover:text-indigo-600 transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>返回</span>
          </button>
          <ChevronRight className="h-3 w-3 text-gray-300" />
          <button onClick={onBack} className="text-gray-500 hover:text-indigo-600 transition-colors">
            全部角色
          </button>
          <ChevronRight className="h-3 w-3 text-gray-300" />
          <span className="text-gray-800 font-medium">{character.name}</span>
        </div>

        <div className="flex gap-6 min-h-[calc(100vh-280px)]">
          {/* Left sidebar: character list */}
          <div className="w-20 shrink-0 space-y-1">
            {characters.map((char) => {
              const charIsGenerating = char.appearances.some(a => generatingIds.has(a.id) || a.status === 'generating');
              return (
                <button
                  key={char.id}
                  onClick={() => onSelect(char.id)}
                  className={cn(
                    "flex w-full flex-col items-center gap-1.5 rounded-xl px-1.5 py-3 transition-all",
                    selectedId === char.id
                      ? "bg-indigo-50 ring-1 ring-indigo-200"
                      : "hover:bg-gray-50"
                  )}
                >
                  {char.type === "主角" && (
                    <Badge className="bg-orange-500 text-[8px] px-1 py-0">主角</Badge>
                  )}
                  <div className="relative">
                    {charIsGenerating && (
                      <div className="absolute -inset-1 rounded-full border-2 border-transparent border-t-indigo-500 border-r-indigo-400 animate-spin" />
                    )}
                    <div className={cn(
                      "h-12 w-12 rounded-full overflow-hidden flex items-center justify-center text-white text-sm font-medium bg-white",
                      selectedId === char.id ? "ring-2 ring-indigo-400" : "",
                      charIsGenerating ? "ring-2 ring-indigo-300 animate-pulse" : ""
                    )}>
                      {char.appearances[0]?.imageUrl ? (
                        <img src={char.appearances[0].imageUrl} alt={char.name} loading="lazy" className="h-full w-full object-contain" />
                      ) : (
                        <div className={cn(
                          "h-full w-full flex items-center justify-center",
                          selectedId === char.id ? "bg-indigo-500" : "bg-gray-300"
                        )}>
                          {char.name.charAt(0)}
                        </div>
                      )}
                    </div>
                  </div>
                  <span className={cn(
                    "text-[10px] text-center leading-tight",
                    selectedId === char.id ? "text-indigo-700 font-medium" : "text-gray-500"
                  )}>
                    {char.name}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right: Detail content */}
          <div className="flex-1 min-w-0">
            {/* Character header */}
            <div className="flex items-start gap-5 mb-8 p-5 rounded-2xl bg-white border border-gray-100 shadow-sm">
              <div className="h-28 w-28 rounded-2xl overflow-hidden shrink-0 bg-white border border-gray-100">
                {character.appearances[0]?.imageUrl ? (
                  <img src={character.appearances[0].imageUrl} alt={character.name} loading="lazy" className="h-full w-full object-contain" />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-indigo-400 to-purple-500 flex items-center justify-center text-white text-3xl font-medium">
                    {character.name.charAt(0)}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-2">
                  <h2 className="text-xl font-bold text-gray-800">{character.name}</h2>
                  <Badge className="bg-orange-500 text-xs">{character.type}</Badge>
                </div>
                <p className="text-sm text-gray-600 leading-relaxed">
                  {character.description}
                </p>
              </div>
            </div>

            {/* Voice config */}
            <div className="mb-8">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">音色配置</h3>
              <button
                onClick={() => setShowVoiceModal(true)}
                className="w-full flex items-center justify-between rounded-xl border border-gray-200 bg-white px-5 py-4 text-sm transition-colors hover:border-indigo-300 hover:bg-indigo-50/30"
              >
                {character.voiceConfig ? (
                  <div className="flex items-center gap-2">
                    <Volume2 className="h-4 w-4 text-indigo-500" />
                    <span className="text-gray-800">{character.voiceConfig.voiceName}</span>
                    <div className="flex gap-1">
                      {character.voiceConfig.tags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="text-[10px]">{tag}</Badge>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-gray-400">
                    未配置，可能导致角色在不同分镜下声音不一致...
                  </span>
                )}
                <span className="text-xs text-indigo-500">切换</span>
              </button>
            </div>

            {/* Appearance assets */}
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-gray-700">
                  形象资产列表
                  {character.appearances.some((a) => a.status === "pending") && (
                    <span className="ml-2 text-xs text-orange-500 font-normal">
                      {character.appearances.filter((a) => a.status === "pending").length}个形象待补充
                    </span>
                  )}
                </h3>
              </div>

              {(() => {
                const baseApp = character.appearances.find(a => a.type === '基础形象');
                const variantApps = character.appearances.filter(a => a.type === '造型变体');
                const baseCompleted = baseApp?.status === 'completed' && baseApp?.imageUrl;
                const allApps = [...(baseApp ? [baseApp] : []), ...variantApps];

                return (
                  <div className="space-y-4">
                    {/* Appearance cards + Sheet cards interleaved */}
                    <div className="flex gap-4 overflow-x-auto pb-2">
                      {allApps.map((appearance) => (
                        <div key={appearance.id} className="contents">
                          {/* Appearance card */}
                          <div className="w-52 shrink-0">
                            <AppearanceCard
                              appearance={appearance}
                              characterName={character.name}
                              onEdit={() => setEditingAppearance(appearance)}
                              onUpload={() => {
                                setUploadingAppearanceId(appearance.id);
                                fileInputRef.current?.click();
                                const handleFocus = () => {
                                  setTimeout(() => {
                                    if (!fileInputRef.current?.files?.length) {
                                      setUploadingAppearanceId(null);
                                    }
                                  }, 300);
                                  window.removeEventListener('focus', handleFocus);
                                };
                                window.addEventListener('focus', handleFocus);
                              }}
                              onZoom={() => {
                                if (!appearance.imageUrl) return;
                                setLightboxImages([{ url: appearance.imageUrl, label: appearance.name }]);
                                setLightboxInitIdx(0);
                              }}
                              uploadingId={uploadingAppearanceId}
                              isVariant={appearance.type === '造型变体'}
                              baseReady={!!baseCompleted}
                              episodes={episodes}
                              isGeneratingOverride={generatingIds.has(appearance.id)}
                              failedMessage={failedMessages.get(appearance.id)}
                              onDismissError={() => setFailedMessages((prev) => { const next = new Map(prev); next.delete(appearance.id); return next; })}
                            />
                          </div>
                          {/* Sheet card */}
                          <div className="w-[35rem] shrink-0">
                            <SheetCard
                              appearance={appearance}
                              characterName={character.name}
                              onEdit={() => setEditingSheet(appearance)}
                              onZoom={() => {
                                if (!appearance.characterSheetUrl) return;
                                setLightboxImages([{ url: appearance.characterSheetUrl, label: `${appearance.name} · 设定稿` }]);
                                setLightboxInitIdx(0);
                              }}
                              isGenerating={generatingSheetIds.has(appearance.id)}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      {/* Related props (accessories) */}
      {(() => {
        const relatedProps = props.filter(p =>
          p.relatedCharacterIds?.includes(character.id)
        );
        if (relatedProps.length === 0) return null;
        return (
          <div className="mt-6 mb-4 px-1">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">配饰道具</h3>
            <div className="flex flex-wrap gap-3">
              {relatedProps.map(p => (
                <div key={p.id} className="flex items-center gap-2 rounded-lg border border-orange-100 bg-orange-50/50 px-3 py-2">
                  <div className="h-8 w-8 rounded-lg overflow-hidden bg-orange-200 shrink-0">
                    {p.assets?.[0]?.imageUrl ? (
                      <img src={p.assets[0].imageUrl} alt={p.name} className="h-full w-full object-contain" />
                    ) : (
                      <div className="h-full w-full flex items-center justify-center text-orange-600 text-xs font-medium">
                        {p.name.charAt(0)}
                      </div>
                    )}
                  </div>
                  <span className="text-sm text-orange-700 font-medium">{p.name}</span>
                  <Badge variant="outline" className="text-[9px] border-orange-200 text-orange-500">
                    {p.category || '道具'}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {/* Hidden file input for image replacement */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onAbort={() => setUploadingAppearanceId(null)}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file || !uploadingAppearanceId) {
            setUploadingAppearanceId(null);
            return;
          }
          try {
            await api.uploadFile(file, `characters/${character.id}`);
            onRefresh?.();
          } catch (err: any) {
            alert(err.message || '上传失败');
          } finally {
            setUploadingAppearanceId(null);
            e.target.value = '';
          }
        }}
      />

      {editingAppearance && (
        <EditAppearanceModal
          appearance={editingAppearance}
          characterName={character.name}
          projectId={projectId}
          visualStyle={visualStyle}
          baseImageUrl={
            editingAppearance.type !== '基础形象'
              ? character.appearances.find((a) => a.id === editingAppearance.parentId)?.imageUrl || character.appearances.find((a) => a.type === '基础形象')?.imageUrl || null
              : null
          }
          onClose={() => setEditingAppearance(null)}
          onRegenerated={() => {
            if (editingAppearance) {
              addGeneratingId(editingAppearance.id);
            }
          }}
        />
      )}

      {editingSheet && (
        <EditSheetModal
          appearance={editingSheet}
          characterName={character.name}
          projectId={projectId}
          onClose={() => setEditingSheet(null)}
          onRegenerated={() => {
            if (editingSheet) {
              addGeneratingSheetId(editingSheet.id);
            }
          }}
        />
      )}

      {showVoiceModal && (
        <VoiceSelectModal
          currentVoice={character.voiceConfig}
          onClose={() => setShowVoiceModal(false)}
          onSelect={async (voice) => {
            try {
              await api.updateCharacterVoice(projectId, character.id, voice);
              onRefresh?.();
            } catch (err: any) {
              alert(err.message || '保存音色失败');
            }
          }}
        />
      )}

      {lightboxImages && (
        <ImageLightbox
          images={lightboxImages}
          initialIndex={lightboxInitIdx}
          onClose={() => setLightboxImages(null)}
        />
      )}
    </>
  );
}

function AppearanceCard({
  appearance,
  characterName,
  onEdit,
  onUpload,
  onZoom,
  uploadingId,
  isVariant,
  baseReady,
  episodes = [],
  isGeneratingOverride,
  failedMessage,
  onDismissError,
}: {
  appearance: CharacterAppearance;
  characterName: string;
  onEdit: () => void;
  onUpload: () => void;
  onZoom: () => void;
  uploadingId: string | null;
  isVariant?: boolean;
  baseReady?: boolean;
  episodes?: Episode[];
  isGeneratingOverride?: boolean;
  failedMessage?: string;
  onDismissError?: () => void;
}) {
  const isGenerating = isGeneratingOverride || appearance.status === "generating";
  const isFailed = !!failedMessage || appearance.status === "failed";
  const canZoom = !isGenerating && !isFailed && appearance.status === "completed" && !!appearance.imageUrl;
  return (
    <div className={cn(
      "group relative rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md",
      isGenerating
        ? "border-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.4)] animate-pulse"
        : isFailed
          ? "border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.3)]"
          : "border-gray-100 hover:border-indigo-200"
    )}>
      {isGenerating && (
        <div className="absolute inset-0 z-10 rounded-xl pointer-events-none border-2 border-transparent bg-gradient-to-r from-indigo-400 via-purple-400 to-indigo-400 bg-clip-border opacity-60 animate-[shimmer_2s_linear_infinite]" style={{
          background: 'linear-gradient(90deg, transparent, rgba(99,102,241,0.3), transparent)',
          backgroundSize: '200% 100%',
          animation: 'shimmer 2s linear infinite',
        }} />
      )}
      <div
        className={cn("relative aspect-[3/4] bg-white", canZoom && "cursor-zoom-in")}
        onClick={canZoom ? onZoom : undefined}
      >
        {!isGenerating && !isFailed && appearance.status === "completed" && (
          appearance.imageUrl ? (
            <img src={appearance.imageUrl} alt={appearance.name} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-indigo-200 to-purple-300 flex items-center justify-center">
              <span className="text-3xl text-white/60">{characterName.charAt(0)}</span>
            </div>
          )
        )}
        {isGenerating && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-gray-100/80">
            <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
            <span className="mt-2 text-xs text-indigo-500 font-medium">生成中...</span>
          </div>
        )}
        {!isGenerating && isFailed && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-red-50/90 p-3">
            <div className="h-8 w-8 rounded-full bg-red-100 flex items-center justify-center mb-2">
              <span className="text-red-500 text-sm font-bold">!</span>
            </div>
            <span className="text-xs font-medium text-red-600 text-center">生成失败</span>
            <span className="mt-1 text-[10px] text-red-500 text-center line-clamp-3 leading-tight">{failedMessage || appearance.errorMessage || '生成失败'}</span>
            {onDismissError && (
              <button onClick={(e) => { e.stopPropagation(); onDismissError(); }} className="mt-2 text-[10px] text-red-400 hover:text-red-600 underline">
                关闭
              </button>
            )}
          </div>
        )}
        {!isGenerating && !isFailed && appearance.status === "pending" && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-50">
            <ImageIcon className="h-8 w-8 text-gray-300" />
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
          <button
            disabled={uploadingId === appearance.id}
            onClick={(e) => { e.stopPropagation(); onUpload(); }}
            className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
          >
            {uploadingId === appearance.id
              ? <Loader2 className="inline mr-1 h-3 w-3 animate-spin" />
              : <ImageIcon className="inline mr-1 h-3 w-3" />}
            替换图片
          </button>
        </div>

        {appearance.type === "基础形象" && (
          <Badge className="absolute bottom-2 left-2 bg-green-500/90 text-[9px]">
            基础形象
          </Badge>
        )}
        {isVariant && (
          <Badge className="absolute bottom-2 left-2 bg-indigo-500/90 text-[9px]">
            {baseReady ? "基于基础形象生成" : "待基础形象就绪"}
          </Badge>
        )}
      </div>

      <div className="p-2.5">
        <p className="text-xs font-medium text-gray-700 truncate">{appearance.name}</p>
        <p className="text-[10px] text-gray-400 mt-0.5">
          {appearance.episodeIds.length > 0
            ? `出现集数：${appearance.episodeIds.map((id) => {
                const ep = episodes.find(e => e.id === id);
                return ep ? `第${ep.number}集` : null;
              }).filter(Boolean).join("、") || "未分配"}`
            : ""}
        </p>
      </div>
    </div>
  );
}

function SheetCard({
  appearance,
  characterName,
  onEdit,
  onZoom,
  isGenerating,
}: {
  appearance: CharacterAppearance;
  characterName: string;
  onEdit: () => void;
  onZoom: () => void;
  isGenerating?: boolean;
}) {
  const hasSheet = !!appearance.characterSheetUrl;
  const generating = isGenerating && !hasSheet;
  const canZoom = hasSheet && !generating;

  return (
    <div className={cn(
      "group relative rounded-xl border bg-white overflow-hidden transition-all hover:shadow-md",
      generating
        ? "border-purple-400 shadow-[0_0_12px_rgba(147,51,234,0.3)] animate-pulse"
        : "border-gray-100 hover:border-purple-200"
    )}>
      <div
        className={cn("relative aspect-[2/1] bg-gray-50", canZoom && "cursor-zoom-in")}
        onClick={canZoom ? onZoom : undefined}
      >
        {hasSheet ? (
          <img src={appearance.characterSheetUrl!} alt={`${appearance.name}设定稿`} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
        ) : generating ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <Loader2 className="h-6 w-6 animate-spin text-purple-500" />
            <span className="mt-2 text-xs text-purple-500 font-medium">设定稿生成中...</span>
          </div>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <ImageIcon className="h-8 w-8 text-gray-200" />
            <span className="mt-1 text-[10px] text-gray-400">
              {appearance.imageUrl ? "点击编辑生成" : "需先生成正视图"}
            </span>
          </div>
        )}

        {/* Hover actions */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity bg-black/30 pointer-events-none">
          <button
            onClick={(e) => { e.stopPropagation(); onEdit(); }}
            className="pointer-events-auto rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
          >
            <Pencil className="inline mr-1 h-3 w-3" />
            编辑设定稿
          </button>
        </div>

        <Badge className="absolute bottom-2 left-2 bg-purple-500/90 text-[9px]">
          设定稿
        </Badge>
      </div>

      <div className="p-2.5">
        <p className="text-xs font-medium text-gray-700 truncate">{appearance.name} · 设定稿</p>
        <p className="text-[10px] text-gray-400 mt-0.5 truncate">
          {appearance.sheetDescription
            ? appearance.sheetDescription.split('\n')[0]
            : "五视图+表情+动作+配饰拆分"
          }
        </p>
      </div>
    </div>
  );
}
