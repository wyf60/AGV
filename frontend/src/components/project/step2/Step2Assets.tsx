"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import type { Project } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ChevronLeft, ChevronRight, ChevronDown, Sparkles, Loader2, MapPin, Archive, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";
import { CharacterDetailPage } from "./CharacterDetailPanel";
import { SceneDetailPage } from "./SceneDetailPanel";
import { PropDetailPage } from "./PropDetailPanel";
import { ArtDeliverablesPanel } from "./ArtDeliverablesPanel";
import { DesignBiblePanel } from "./DesignBiblePanel";
import { api } from "@/lib/api";
import { connectSocket, onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";

function ArchivedSection<T extends { id: string }>({
  items,
  label,
  onRestore,
  renderItem,
}: {
  items: T[];
  label: string;
  onRestore: (id: string) => void;
  renderItem: (item: T) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <div className="col-span-full mt-4">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 text-xs text-gray-400 hover:text-gray-600 transition-colors"
      >
        <Archive className="h-3.5 w-3.5" />
        <span>{items.length} 个已归档{label}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", !open && "-rotate-90")} />
      </button>
      {open && (
        <div className="mt-2 space-y-1.5">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between rounded-lg border border-dashed border-gray-200 bg-gray-50/50 px-3 py-2 text-sm text-gray-500">
              {renderItem(item)}
              <button
                onClick={() => onRestore(item.id)}
                className="flex items-center gap-1 text-xs text-indigo-500 hover:text-indigo-700"
              >
                <RotateCcw className="h-3 w-3" />
                恢复
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface Step2Props {
  project: Project;
  onNext: () => void;
  onPrev: () => void;
  onRefresh?: () => void;
  onDetailViewChange?: (isDetail: boolean) => void;
}

type AssetTab = "characters" | "scenes" | "props" | "art-deliverables" | "design-bible";

type DetailView = { type: "character" | "scene" | "prop"; id: string } | null;

export function Step2Assets({ project, onNext, onPrev, onRefresh, onDetailViewChange }: Step2Props) {
  const [activeTab, setActiveTab] = useState<AssetTab>("characters");
  const [generating, setGenerating] = useState(false);
  const [artMounted, setArtMounted] = useState(false);
  const [bibleMounted, setBibleMounted] = useState(false);
  const [detailView, setDetailViewRaw] = useState<DetailView>(() => {
    if (typeof window !== 'undefined') {
      const saved = sessionStorage.getItem(`step2-detail-${project.id}`);
      if (saved) try { return JSON.parse(saved); } catch {}
    }
    return null;
  });

  const setDetailView = (view: DetailView) => {
    setDetailViewRaw(view);
    onDetailViewChange?.(!!view);
    if (view) {
      sessionStorage.setItem(`step2-detail-${project.id}`, JSON.stringify(view));
    } else {
      sessionStorage.removeItem(`step2-detail-${project.id}`);
    }
  };

  const [appearanceMap, setAppearanceMap] = useState<{ characterMap: Record<string, string[]>; sceneMap: Record<string, string[]>; propMap: Record<string, string[]> }>({ characterMap: {}, sceneMap: {}, propMap: {} });
  const [collapsedLocations, setCollapsedLocations] = useState<Set<string>>(new Set());

  // Global generating IDs — persisted in parent to survive detail<->grid navigation
  const GEN_KEY = `generating:${project.id}`;
  const [generatingAssetIds, setGeneratingAssetIds] = useState<Set<string>>(() => {
    const ids = new Set<string>();
    project.characters.forEach(c => c.appearances.forEach(a => { if (a.status === 'generating') ids.add(a.id); }));
    project.scenes.forEach(s => { if (s.assets.some(a => a.status === 'generating')) ids.add(s.id); });
    project.props.forEach(p => { if (p.assets.some(a => a.status === 'generating')) ids.add(p.id); });
    try {
      const stored = sessionStorage.getItem(GEN_KEY);
      if (stored) JSON.parse(stored).forEach((id: string) => ids.add(id));
    } catch {}
    return ids;
  });

  const persistGenIds = useCallback((ids: Set<string>) => {
    try {
      if (ids.size > 0) sessionStorage.setItem(GEN_KEY, JSON.stringify([...ids]));
      else sessionStorage.removeItem(GEN_KEY);
    } catch {}
  }, [GEN_KEY]);

  const addGeneratingId = useCallback((id: string) => {
    setGeneratingAssetIds(prev => {
      const next = new Set(prev).add(id);
      persistGenIds(next);
      return next;
    });
  }, [persistGenIds]);

  const removeGeneratingId = useCallback((id: string) => {
    setGeneratingAssetIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      persistGenIds(next);
      return next;
    });
  }, [persistGenIds]);

  // WS listener at parent level — survives grid<->detail navigation
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  useEffect(() => {
    try { connectSocket(); } catch {}
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.status === 'generating') {
        addGeneratingId(event.assetId);
      } else if (event.status === 'completed' || event.status === 'failed') {
        removeGeneratingId(event.assetId);
        onRefreshRef.current?.();
      }
    });
    return unsub;
  }, [addGeneratingId, removeGeneratingId]);

  // Sync generating IDs from project data (remove completed/failed)
  useEffect(() => {
    setGeneratingAssetIds(prev => {
      const next = new Set(prev);
      // Characters use appearance IDs
      project.characters.flatMap(c => c.appearances).forEach(a => {
        if (a.status === 'generating') next.add(a.id);
        else if (prev.has(a.id) && (a.status === 'completed' || a.status === 'failed')) next.delete(a.id);
      });
      // Scenes use scene IDs
      project.scenes.forEach(s => {
        if (s.assets.some(a => a.status === 'generating')) next.add(s.id);
        else if (prev.has(s.id) && s.assets.some(a => a.status === 'completed' || a.status === 'failed')) next.delete(s.id);
      });
      // Props use prop IDs
      project.props.forEach(p => {
        if (p.assets.some(a => a.status === 'generating')) next.add(p.id);
        else if (prev.has(p.id) && p.assets.some(a => a.status === 'completed' || a.status === 'failed')) next.delete(p.id);
      });
      persistGenIds(next);
      return next;
    });
  }, [project, persistGenIds]);

  // Notify parent on mount if already in detail view
  useEffect(() => {
    onDetailViewChange?.(!!detailView);
  }, []);

  useEffect(() => {
    api.getAppearanceMap(project.id).then(setAppearanceMap).catch(() => {});
  }, [project.id]);

  const handleRestoreArchived = useCallback(async (type: "character" | "scene" | "prop", id: string) => {
    try {
      if (type === "character") {
        await api.updateCharacter(project.id, id, { archived: false } as any);
      } else if (type === "scene") {
        await api.updateScene(project.id, id, { archived: false } as any);
      } else {
        await api.updateProp(project.id, id, { archived: false } as any);
      }
      onRefresh?.();
    } catch (err) {
      console.error("恢复归档失败:", err);
    }
  }, [project.id, onRefresh]);

  const toggleLocation = useCallback((locationId: string) => {
    setCollapsedLocations(prev => {
      const next = new Set(prev);
      if (next.has(locationId)) next.delete(locationId);
      else next.add(locationId);
      return next;
    });
  }, []);

  const sceneGroups = useMemo(() => {
    const locations = project.locations;
    if (!locations || locations.length === 0) return null;

    const groupedSceneIds = new Set<string>();
    const groups: Array<{
      id: string;
      name: string;
      locationType: string | null;
      canonicalImageUrl: string | null;
      scenes: typeof project.scenes;
    }> = [];

    for (const loc of locations) {
      const locScenes = project.scenes.filter(s => s.locationId === loc.id);
      locScenes.forEach(s => groupedSceneIds.add(s.id));
      if (locScenes.length > 0) {
        groups.push({
          id: loc.id,
          name: loc.name,
          locationType: loc.locationType,
          canonicalImageUrl: loc.canonicalImageUrl,
          scenes: locScenes,
        });
      }
    }

    const ungrouped = project.scenes.filter(s => !groupedSceneIds.has(s.id));
    if (ungrouped.length > 0) {
      groups.push({
        id: "__ungrouped__",
        name: "未分组",
        locationType: null,
        canonicalImageUrl: null,
        scenes: ungrouped,
      });
    }

    return groups;
  }, [project.locations, project.scenes]);

  useEffect(() => {
    if (activeTab === "art-deliverables") setArtMounted(true);
    if (activeTab === "design-bible") setBibleMounted(true);
  }, [activeTab]);

  const completedChars = project.characters.filter((c) =>
    c.appearances.length > 0 && c.appearances.every((a) => a.status === "completed")
  ).length;
  const completedScenes = project.scenes.filter((s) =>
    s.assets.length > 0 && s.assets.every((a) => a.status === "completed")
  ).length;
  const completedProps = project.props.filter((p) =>
    p.assets.length > 0 && p.assets.every((a) => a.status === "completed")
  ).length;

  const tabs = [
    { id: "characters" as const, label: "全部角色", count: `${completedChars}/${project.characters.length}` },
    { id: "scenes" as const, label: "全部场景", count: `${completedScenes}/${project.scenes.length}` },
    { id: "props" as const, label: "全部道具", count: `${completedProps}/${project.props.length}` },
    { id: "art-deliverables" as const, label: "美术产出", count: "" },
    { id: "design-bible" as const, label: "设定集", count: "" },
  ];

  // If a detail view is active, render the full-page detail sub-view
  if (detailView) {
    if (detailView.type === "character") {
      return (
        <CharacterDetailPage
          characters={project.characters}
          selectedId={detailView.id}
          projectId={project.id}
          episodes={project.episodes}
          props={project.props}
          visualStyle={project.settings?.visualStyle}
          onSelect={(id: string) => setDetailView({ type: "character", id })}
          onBack={() => setDetailView(null)}
          onRefresh={onRefresh}
          parentGeneratingIds={generatingAssetIds}
          onAddGenerating={addGeneratingId}
          onRemoveGenerating={removeGeneratingId}
        />
      );
    }
    if (detailView.type === "scene") {
      return (
        <SceneDetailPage
          scenes={project.scenes}
          selectedId={detailView.id}
          projectId={project.id}
          episodes={project.episodes}
          visualStyle={project.settings?.visualStyle}
          onSelect={(id: string) => setDetailView({ type: "scene", id })}
          onBack={() => setDetailView(null)}
          parentGeneratingIds={generatingAssetIds}
          onAddGenerating={addGeneratingId}
          onRefresh={onRefresh}
        />
      );
    }
    if (detailView.type === "prop") {
      return (
        <PropDetailPage
          props={project.props}
          selectedId={detailView.id}
          projectId={project.id}
          episodes={project.episodes}
          characters={project.characters}
          visualStyle={project.settings?.visualStyle}
          onSelect={(id: string) => setDetailView({ type: "prop", id })}
          onBack={() => setDetailView(null)}
          onRefresh={onRefresh}
          parentGeneratingIds={generatingAssetIds}
          onAddGenerating={addGeneratingId}
        />
      );
    }
  }

  return (
    <div className="pb-24">
      {/* Sub tabs */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex gap-6">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "text-sm font-medium transition-colors",
                activeTab === tab.id
                  ? "border-b-2 border-cyan-100/65 pb-1 text-cyan-50/86"
                  : "text-white/42 hover:text-white/70"
              )}
            >
              {tab.label}
              {tab.count && (
                <span className={cn(
                  "ml-1.5 text-xs",
                  activeTab === tab.id ? "text-cyan-100/72" : "text-amber-100/62"
                )}>
                  ({tab.count})
                </span>
              )}
            </button>
          ))}
        </div>

        <Button
          className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] text-sm text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] hover:bg-cyan-100/[0.18]"
          disabled={generating}
          onClick={async () => {
            setGenerating(true);
            try {
              await api.startStep2Assets(project.id);
            } catch (err: any) {
              alert(err.message || '生成失败');
            }
            setGenerating(false);
          }}
        >
          {generating ? (
            <><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />生成中...</>
          ) : (
            <><Sparkles className="mr-1.5 h-3.5 w-3.5" />AI批量生成</>
          )}
        </Button>
      </div>

      {/* Asset Grid */}
      {activeTab === "characters" && (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
          {project.characters.filter(c => !c.archived).map((char) => {
            const defaultApp = char.appearances.find((a) => a.type === "基础形象");
            const pendingCount = char.appearances.filter((a) => a.status === "pending").length;
            const hasGenerating = char.appearances.some(a => a.status === "generating" || generatingAssetIds.has(a.id));
            return (
              <div
                key={char.id}
                onClick={() => setDetailView({ type: "character", id: char.id })}
                className={cn(
                  "group cursor-pointer rounded-xl border bg-white p-3 shadow-sm transition-all hover:border-indigo-200 hover:shadow-md",
                  hasGenerating
                    ? "border-indigo-400 shadow-[0_0_12px_rgba(99,102,241,0.4)] animate-pulse"
                    : "border-gray-100"
                )}
              >
                <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-white">
                  {char.appearances[0]?.imageUrl ? (
                    <img src={char.appearances[0].imageUrl} alt={char.name} loading="lazy" className="h-full w-full object-contain" />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-br from-slate-200 to-slate-300 flex items-center justify-center">
                      <span className="text-4xl text-white/60">{char.name.charAt(0)}</span>
                    </div>
                  )}
                  {char.type === "主角" && (
                    <Badge className="absolute top-2 left-2 z-10 bg-orange-500 text-[10px]">
                      主角
                    </Badge>
                  )}
                  {hasGenerating && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                      <Loader2 className="h-6 w-6 animate-spin text-white" />
                    </div>
                  )}
                  {!hasGenerating && pendingCount > 0 && (
                    <Badge className="absolute bottom-2 left-2 z-10 bg-orange-500/90 text-[10px]">
                      {pendingCount}个形象待补充
                    </Badge>
                  )}
                </div>
                <p className="mt-2 text-sm font-medium text-gray-800 text-center">{char.name}</p>
                {appearanceMap.characterMap[char.id]?.length > 0 && (
                  <p className="mt-0.5 text-[10px] text-gray-400 text-center truncate" title={appearanceMap.characterMap[char.id].join(", ")}>
                    {appearanceMap.characterMap[char.id].slice(0, 3).join(", ")}
                    {appearanceMap.characterMap[char.id].length > 3 && ` +${appearanceMap.characterMap[char.id].length - 3}`}
                  </p>
                )}
              </div>
            );
          })}
          <ArchivedSection
            items={project.characters.filter(c => c.archived)}
            label="角色"
            onRestore={(id) => handleRestoreArchived("character", id)}
            renderItem={(char) => <span>{char.name} ({char.type})</span>}
          />
        </div>
      )}

      {activeTab === "scenes" && (
        <>
        {sceneGroups ? (
          <div className="space-y-5">
            {sceneGroups.map((group) => {
              const isCollapsed = collapsedLocations.has(group.id);
              return (
                <div key={group.id} className="rounded-xl border border-gray-100 bg-white shadow-sm overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleLocation(group.id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-gray-50 transition-colors"
                  >
                    {group.canonicalImageUrl ? (
                      <img
                        src={group.canonicalImageUrl}
                        alt={group.name}
                        className="h-10 w-14 rounded-md object-cover shrink-0 border border-gray-200"
                      />
                    ) : (
                      <div className="flex h-10 w-14 items-center justify-center rounded-md bg-gradient-to-br from-blue-100 to-indigo-200 shrink-0">
                        <MapPin className="h-4 w-4 text-indigo-400" />
                      </div>
                    )}
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-sm font-semibold text-gray-800 truncate">{group.name}</span>
                      {group.locationType && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0 border-blue-300 text-blue-600">
                          {group.locationType}
                        </Badge>
                      )}
                      <span className="text-xs text-gray-400 shrink-0">{group.scenes.length}个场景</span>
                    </div>
                    <ChevronDown className={cn(
                      "h-4 w-4 text-gray-400 shrink-0 transition-transform",
                      isCollapsed && "-rotate-90"
                    )} />
                  </button>

                  {!isCollapsed && (
                    <div className="grid grid-cols-2 gap-4 px-4 pb-4 sm:grid-cols-3 lg:grid-cols-4">
                      {group.scenes.filter(s => !s.archived).map((scene) => {
                        const hasGenerating = scene.assets.some(a => a.status === "generating") || generatingAssetIds.has(scene.id);
                        const hasFailed = scene.assets.some(a => a.status === "failed");
                        return (
                          <div
                            key={scene.id}
                            onClick={() => setDetailView({ type: "scene", id: scene.id })}
                            className={cn(
                              "group cursor-pointer rounded-xl border bg-white p-3 shadow-sm transition-all hover:border-blue-200 hover:shadow-md",
                              hasGenerating
                                ? "border-blue-400 shadow-[0_0_12px_rgba(59,130,246,0.4)] animate-pulse"
                                : hasFailed ? "border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.3)]" : "border-gray-100"
                            )}
                          >
                            <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-white">
                              {scene.assets[0]?.imageUrl ? (
                                <img src={scene.assets[0].imageUrl} alt={scene.name} loading="lazy" className="h-full w-full object-contain" />
                              ) : (
                                <div className="h-full w-full bg-gradient-to-br from-blue-200 to-indigo-300 flex items-center justify-center">
                                  <span className="text-3xl text-white/60">{scene.name.charAt(0)}</span>
                                </div>
                              )}
                              {hasGenerating && (
                                <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                                  <Loader2 className="h-5 w-5 animate-spin text-white" />
                                </div>
                              )}
                              <Badge className={cn(
                                "absolute bottom-2 left-2 z-10 text-[10px]",
                                scene.assets.length > 0 && scene.assets.every(a => a.status === "completed")
                                  ? "bg-green-500/90" : hasFailed ? "bg-red-500/90" : "bg-orange-500/90"
                              )}>
                                {scene.assets.filter(a => a.status === "completed").length}/{scene.assets.length}个场图
                              </Badge>
                              <div className="absolute top-2 right-2 z-10 flex flex-col gap-1 items-end">
                                {scene.timeOfDay && (
                                  <Badge className="bg-amber-500/90 text-[10px] px-1.5 py-0">{scene.timeOfDay}</Badge>
                                )}
                                {scene.weather && (
                                  <Badge className="bg-sky-500/90 text-[10px] px-1.5 py-0">{scene.weather}</Badge>
                                )}
                              </div>
                            </div>
                            <p className="mt-2 text-sm font-medium text-gray-800 line-clamp-1">{scene.name}</p>
                            {appearanceMap.sceneMap[scene.id]?.length > 0 && (
                              <p className="mt-0.5 text-[10px] text-gray-400 truncate" title={appearanceMap.sceneMap[scene.id].join(", ")}>
                                {appearanceMap.sceneMap[scene.id].slice(0, 3).join(", ")}
                                {appearanceMap.sceneMap[scene.id].length > 3 && ` +${appearanceMap.sceneMap[scene.id].length - 3}`}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
            {project.scenes.filter(s => !s.archived).map((scene) => {
              const hasGenerating = scene.assets.some(a => a.status === "generating") || generatingAssetIds.has(scene.id);
              const hasFailed = scene.assets.some(a => a.status === "failed");
              return (
                <div
                  key={scene.id}
                  onClick={() => setDetailView({ type: "scene", id: scene.id })}
                  className={cn(
                    "group cursor-pointer rounded-xl border bg-white p-3 shadow-sm transition-all hover:border-blue-200 hover:shadow-md",
                    hasGenerating
                      ? "border-blue-400 shadow-[0_0_12px_rgba(59,130,246,0.4)] animate-pulse"
                      : hasFailed ? "border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.3)]" : "border-gray-100"
                  )}
                >
                  <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-white">
                    {scene.assets[0]?.imageUrl ? (
                      <img src={scene.assets[0].imageUrl} alt={scene.name} loading="lazy" className="h-full w-full object-contain" />
                    ) : (
                      <div className="h-full w-full bg-gradient-to-br from-blue-200 to-indigo-300 flex items-center justify-center">
                        <span className="text-3xl text-white/60">{scene.name.charAt(0)}</span>
                      </div>
                    )}
                    {hasGenerating && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <Loader2 className="h-5 w-5 animate-spin text-white" />
                      </div>
                    )}
                    <Badge className={cn(
                      "absolute bottom-2 left-2 z-10 text-[10px]",
                      scene.assets.length > 0 && scene.assets.every(a => a.status === "completed")
                        ? "bg-green-500/90" : hasFailed ? "bg-red-500/90" : "bg-orange-500/90"
                    )}>
                      {scene.assets.filter(a => a.status === "completed").length}/{scene.assets.length}个场图
                    </Badge>
                  </div>
                  <p className="mt-2 text-sm font-medium text-gray-800 line-clamp-1">{scene.name}</p>
                  {appearanceMap.sceneMap[scene.id]?.length > 0 && (
                    <p className="mt-0.5 text-[10px] text-gray-400 truncate" title={appearanceMap.sceneMap[scene.id].join(", ")}>
                      {appearanceMap.sceneMap[scene.id].slice(0, 3).join(", ")}
                      {appearanceMap.sceneMap[scene.id].length > 3 && ` +${appearanceMap.sceneMap[scene.id].length - 3}`}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
        <ArchivedSection
          items={project.scenes.filter(s => s.archived)}
          label="场景"
          onRestore={(id) => handleRestoreArchived("scene", id)}
          renderItem={(scene) => <span>{scene.name}</span>}
        />
        </>
      )}

      {activeTab === "props" && (
        <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
          {project.props.filter(p => !p.archived).map((prop) => {
            const hasGenerating = prop.assets.some(a => a.status === "generating") || generatingAssetIds.has(prop.id);
            const hasFailed = prop.assets.some(a => a.status === "failed");
            return (
              <div
                key={prop.id}
                onClick={() => setDetailView({ type: "prop", id: prop.id })}
                className={cn(
                  "group cursor-pointer rounded-xl border bg-white p-3 shadow-sm transition-all hover:border-orange-200 hover:shadow-md",
                  hasGenerating
                    ? "border-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.4)] animate-pulse"
                    : hasFailed ? "border-red-300 shadow-[0_0_8px_rgba(239,68,68,0.3)]" : "border-gray-100"
                )}
              >
                <div className="relative aspect-square overflow-hidden rounded-lg bg-white">
                  {prop.assets[0]?.imageUrl ? (
                    <img src={prop.assets[0].imageUrl} alt={prop.name} loading="lazy" className="h-full w-full object-contain" />
                  ) : (
                    <div className="h-full w-full bg-gradient-to-br from-amber-100 to-orange-200 flex items-center justify-center">
                      <span className="text-3xl text-gray-600/60">{prop.name.charAt(0)}</span>
                    </div>
                  )}
                  {hasGenerating && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                      <Loader2 className="h-5 w-5 animate-spin text-white" />
                    </div>
                  )}
                  <Badge className={cn(
                    "absolute bottom-2 left-2 z-10 text-[10px]",
                    prop.assets.length > 0 && prop.assets.every(a => a.status === "completed")
                      ? "bg-green-500/90" : hasFailed ? "bg-red-500/90" : "bg-orange-500/90"
                  )}>
                    {prop.assets.filter(a => a.status === "completed").length}/{prop.assets.length}个道具图
                  </Badge>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <p className="text-sm font-medium text-gray-800 truncate">{prop.name}</p>
                  {prop.category && prop.category !== '场景道具' && (
                    <Badge variant="outline" className={cn("text-[9px] px-1 py-0 shrink-0",
                      prop.category === '角色配饰' ? "border-purple-300 text-purple-600" : "border-blue-300 text-blue-600"
                    )}>
                      {prop.category === '角色配饰' ? '配饰' : '共用'}
                    </Badge>
                  )}
                </div>
                {prop.relatedCharacterIds && prop.relatedCharacterIds.length > 0 && (
                  <p className="mt-0.5 text-[10px] text-purple-500 truncate">
                    {prop.relatedCharacterIds.map(cid => project.characters.find(c => c.id === cid)?.name).filter(Boolean).join('、')}
                  </p>
                )}
                {appearanceMap.propMap[prop.id]?.length > 0 && (
                  <p className="mt-0.5 text-[10px] text-gray-400 truncate" title={appearanceMap.propMap[prop.id].join(", ")}>
                    {appearanceMap.propMap[prop.id].slice(0, 3).join(", ")}
                    {appearanceMap.propMap[prop.id].length > 3 && ` +${appearanceMap.propMap[prop.id].length - 3}`}
                  </p>
                )}
              </div>
            );
          })}
          <ArchivedSection
            items={project.props.filter(p => p.archived)}
            label="道具"
            onRestore={(id) => handleRestoreArchived("prop", id)}
            renderItem={(prop) => <span>{prop.name} {prop.category && `(${prop.category})`}</span>}
          />
        </div>
      )}

      {artMounted && (
        <div className={cn(activeTab !== "art-deliverables" && "hidden")}>
          <ArtDeliverablesPanel projectId={project.id} />
        </div>
      )}

      {bibleMounted && (
        <div className={cn(activeTab !== "design-bible" && "hidden")}>
          <DesignBiblePanel projectId={project.id} />
        </div>
      )}

      {/* Bottom Navigation */}
      <div className="fixed bottom-0 left-0 right-0 flex items-center justify-center gap-4 border-t border-white/10 bg-black/35 py-4 backdrop-blur-2xl">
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
