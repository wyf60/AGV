"use client";

import { useState, useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import {
  Loader2,
  Eye,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Users,
  MapPin,
  Palette,
  Box,
  Edit3,
  X,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { PanoramaViewer } from "./PanoramaViewer";

interface DesignBiblePanelProps {
  projectId: string;
}

interface Deliverable {
  id: string;
  type: string;
  title: string;
  status: "pending" | "generating" | "completed" | "failed";
  imageUrl: string | null;
  imageUrls: string[] | null;
  errorMessage: string | null;
  sourceAssetIds: string[] | null;
  category: string | null;
  version: number;
  createdAt: string;
}

type BibleSection = "character" | "scene" | "prop" | "visual";

const SECTIONS: { id: BibleSection; label: string; icon: typeof Users }[] = [
  { id: "character", label: "角色设定", icon: Users },
  { id: "scene", label: "场景设定", icon: MapPin },
  { id: "prop", label: "道具设定", icon: Box },
  { id: "visual", label: "视觉总览", icon: Palette },
];

const TYPE_LABELS: Record<string, string> = {
  "height-chart": "身高比例图",
  "expression-sheet": "表情图示",
  "character-design-sheet": "角色设定图",
  "turnaround": "角色转面图",
  "costume-overview": "多形象总览",
  "lineup": "站位图",
  "char-scene-scale": "角色-场景比例图",
  "panorama-equirect": "场景全景图",
  "panorama-cubemap": "场景全景图(六面)",
  "char-prop-scale": "角色-道具比例图",
  "color-script": "色彩脚本",
};

export function DesignBiblePanel({ projectId }: DesignBiblePanelProps) {
  const [loading, setLoading] = useState(true);
  const [deliverables, setDeliverables] = useState<Deliverable[]>([]);
  const [activeSection, setActiveSection] = useState<BibleSection>("character");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [revisionTarget, setRevisionTarget] = useState<Deliverable | null>(null);
  const [revisionNotes, setRevisionNotes] = useState("");
  const [revising, setRevising] = useState(false);
  const [panoramaView, setPanoramaView] = useState<{ url: string; urls?: string[]; mode: "equirect" | "cubemap"; title?: string } | null>(null);
  const [appearanceMap, setAppearanceMap] = useState<{ characterMap: Record<string, string[]>; sceneMap: Record<string, string[]>; propMap: Record<string, string[]> }>({ characterMap: {}, sceneMap: {}, propMap: {} });
  const [entityNames, setEntityNames] = useState<{ characters: { id: string; name: string }[]; scenes: { id: string; name: string }[]; props: { id: string; name: string }[] }>({ characters: [], scenes: [], props: [] });

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchDeliverables = async () => {
    try {
      const items = await api.listDeliverables(projectId);
      setDeliverables(items || []);
    } catch (err) {
      console.error("Failed to fetch deliverables:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDeliverables();
    api.getAppearanceMap(projectId).then(setAppearanceMap).catch(() => {});
    fetch(`/api/projects/${projectId}`).then(r => r.json()).then(p => {
      setEntityNames({
        characters: (p.characters || []).map((c: any) => ({ id: c.id, name: c.name })),
        scenes: (p.scenes || []).map((s: any) => ({ id: s.id, name: s.name })),
        props: (p.props || []).map((pr: any) => ({ id: pr.id, name: pr.name })),
      });
    }).catch(() => {});
  }, [projectId]);

  useEffect(() => {
    const hasGenerating = deliverables.some((d) => d.status === "generating");
    if (hasGenerating && !pollingRef.current) {
      pollingRef.current = setInterval(async () => {
        try {
          const items = await api.listDeliverables(projectId);
          setDeliverables(items || []);
          if (!items?.some((d: any) => d.status === "generating")) {
            if (pollingRef.current) clearInterval(pollingRef.current);
            pollingRef.current = null;
          }
        } catch {}
      }, 3000);
    } else if (!hasGenerating && pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
      pollingRef.current = null;
    };
  }, [deliverables, projectId]);

  const handleCancel = async (deliverableId: string) => {
    try {
      await api.cancelDeliverable(deliverableId);
      await fetchDeliverables();
    } catch {}
  };

  const handleRevise = async () => {
    if (!revisionTarget || !revisionNotes.trim()) return;
    setRevising(true);
    try {
      await api.reviseDeliverable(revisionTarget.id, revisionNotes.trim());
      setRevisionTarget(null);
      setRevisionNotes("");
      await fetchDeliverables();
    } catch (err: any) {
      alert(err.message || "修订失败");
    } finally {
      setRevising(false);
    }
  };

  const handleRegenerate = async (deliverableId: string) => {
    try {
      await api.regenerateDeliverable(deliverableId);
      await fetchDeliverables();
    } catch (err: any) {
      alert(err.message || "重新生成失败");
    }
  };

  const handleDelete = async (deliverableId: string, title: string) => {
    if (!confirm(`确定要删除「${title}」吗？此操作不可撤销。`)) return;
    try {
      await api.deleteDeliverable(deliverableId);
      await fetchDeliverables();
    } catch (err: any) {
      alert(err.message || "删除失败");
    }
  };

  const sectionDeliverables = deliverables.filter(
    (d) => d.category === activeSection && d.status === "completed"
  );
  const generatingItems = deliverables.filter(
    (d) => d.category === activeSection && d.status === "generating"
  );

  const getDeliverableSceneLabels = (d: Deliverable): string[] => {
    const labels: string[] = [];
    for (const entity of entityNames.characters) {
      if (d.title.includes(entity.name)) {
        const mapped = appearanceMap.characterMap[entity.id];
        if (mapped) labels.push(...mapped);
      }
    }
    for (const entity of entityNames.scenes) {
      if (d.title.includes(entity.name)) {
        const mapped = appearanceMap.sceneMap[entity.id];
        if (mapped) labels.push(...mapped);
      }
    }
    for (const entity of entityNames.props) {
      if (d.title.includes(entity.name)) {
        const mapped = appearanceMap.propMap[entity.id];
        if (mapped) labels.push(...mapped);
      }
    }
    return [...new Set(labels)];
  };

  const sectionCounts = SECTIONS.map((s) => ({
    ...s,
    count: deliverables.filter((d) => d.category === s.id && d.status === "completed").length,
  }));

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
        <span className="ml-2 text-sm text-gray-500">加载设定集...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Section Tabs */}
      <div className="flex gap-2 border-b border-gray-100 pb-3">
        {sectionCounts.map((section) => {
          const Icon = section.icon;
          return (
            <button
              key={section.id}
              onClick={() => setActiveSection(section.id)}
              className={cn(
                "flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all",
                activeSection === section.id
                  ? "bg-violet-50 text-violet-700 shadow-sm"
                  : "text-gray-500 hover:text-gray-700 hover:bg-gray-50"
              )}
            >
              <Icon className="h-4 w-4" />
              {section.label}
              {section.count > 0 && (
                <span className="ml-1 text-xs bg-violet-100 text-violet-600 px-1.5 py-0.5 rounded-full">
                  {section.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Generating items */}
      {generatingItems.length > 0 && (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {generatingItems.map((d) => (
            <div
              key={d.id}
              className="rounded-xl border border-violet-100 bg-violet-50/30 overflow-hidden shadow-sm animate-pulse"
            >
              <div className="aspect-video flex items-center justify-center relative">
                <Loader2 className="h-6 w-6 animate-spin text-violet-400" />
                <button
                  onClick={() => handleCancel(d.id)}
                  className="absolute top-2 right-2 bg-white/90 rounded-full p-1 shadow-sm hover:bg-red-50 transition-colors"
                  title="取消生成"
                >
                  <X className="h-3 w-3 text-gray-500 hover:text-red-500" />
                </button>
              </div>
              <div className="px-3 py-2">
                <p className="text-xs font-medium text-violet-600 truncate">{d.title}</p>
                <p className="text-[10px] text-violet-400 mt-0.5">生成中...</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Completed Gallery */}
      {sectionDeliverables.length > 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {sectionDeliverables.map((d) => (
            <div
              key={d.id}
              className="group rounded-xl border border-gray-100 bg-white overflow-hidden shadow-sm hover:shadow-md transition-shadow"
            >
              <div
                className="relative aspect-video bg-gray-50 cursor-pointer"
                onClick={() => {
                  if (!d.imageUrl) return;
                  if (d.type === "panorama-equirect") {
                    setPanoramaView({ url: d.imageUrl, mode: "equirect", title: d.title });
                  } else if (d.type === "panorama-cubemap" && d.imageUrls?.length) {
                    setPanoramaView({ url: d.imageUrls[0], urls: d.imageUrls, mode: "cubemap", title: d.title });
                  } else {
                    setLightboxUrl(d.imageUrl);
                  }
                }}
              >
                {d.imageUrl ? (
                  <img
                    src={d.imageUrl}
                    alt={d.title}
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center text-gray-300">
                    <Sparkles className="h-5 w-5" />
                  </div>
                )}
                <CheckCircle2 className="absolute top-2 right-2 h-4 w-4 text-green-500 drop-shadow" />
                <div className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity flex gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRegenerate(d.id);
                    }}
                    className="bg-white/90 rounded-md p-1.5 shadow-sm hover:bg-violet-50"
                    title="重新生成"
                  >
                    <RefreshCw className="h-3 w-3 text-violet-600" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setRevisionTarget(d);
                      setRevisionNotes("");
                    }}
                    className="bg-white/90 rounded-md p-1.5 shadow-sm hover:bg-white"
                    title="修订"
                  >
                    <Edit3 className="h-3 w-3 text-gray-600" />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete(d.id, d.title);
                    }}
                    className="bg-white/90 rounded-md p-1.5 shadow-sm hover:bg-red-50"
                    title="删除"
                  >
                    <Trash2 className="h-3 w-3 text-red-500" />
                  </button>
                </div>
              </div>
              <div className="px-3 py-2">
                <p className="text-xs font-medium text-gray-700 truncate">{d.title}</p>
                <div className="flex items-center justify-between mt-0.5">
                  <span className="text-[10px] text-gray-400">
                    {TYPE_LABELS[d.type] || d.type}
                  </span>
                  {d.version > 1 && (
                    <span className="text-[10px] text-violet-500">v{d.version}</span>
                  )}
                </div>
                {d.sourceAssetIds && d.sourceAssetIds.length > 0 && (
                  <p className="text-[10px] text-gray-300 mt-1 truncate">
                    引用 {d.sourceAssetIds.length} 个资产
                  </p>
                )}
                {(() => {
                  const sceneLabels = getDeliverableSceneLabels(d);
                  return sceneLabels.length > 0 ? (
                    <p className="text-[10px] text-indigo-400 mt-0.5 truncate" title={sceneLabels.join(", ")}>
                      出场：{sceneLabels.slice(0, 4).join(", ")}
                      {sceneLabels.length > 4 && ` +${sceneLabels.length - 4}`}
                    </p>
                  ) : null;
                })()}
              </div>
            </div>
          ))}
        </div>
      ) : generatingItems.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <Sparkles className="h-8 w-8 mx-auto mb-3 text-violet-300" />
          <p className="text-sm">暂无{SECTIONS.find(s => s.id === activeSection)?.label}内容</p>
          <p className="text-xs mt-1">请在「美术产出」标签页中确认生成建议</p>
        </div>
      ) : null}

      {/* Revision Modal */}
      {revisionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full mx-4 overflow-hidden">
            <div className="p-4 border-b border-gray-100">
              <h3 className="text-sm font-semibold text-gray-800">修订：{revisionTarget.title}</h3>
              <p className="text-xs text-gray-400 mt-0.5">输入修改意见后重新生成</p>
            </div>
            {revisionTarget.imageUrl && (
              <div className="px-4 pt-4">
                <img
                  src={revisionTarget.imageUrl}
                  alt={revisionTarget.title}
                  className="w-full rounded-lg border border-gray-100"
                />
              </div>
            )}
            <div className="p-4 space-y-3">
              <textarea
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm placeholder:text-gray-300 focus:outline-none focus:ring-2 focus:ring-violet-200 resize-none"
                rows={3}
                placeholder="例如：A角色再高一些、表情不够明显、背景颜色太暗..."
                value={revisionNotes}
                onChange={(e) => setRevisionNotes(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="text-xs rounded-lg"
                  onClick={() => setRevisionTarget(null)}
                >
                  取消
                </Button>
                <Button
                  size="sm"
                  className="text-xs rounded-lg bg-violet-500 hover:bg-violet-600 text-white"
                  disabled={!revisionNotes.trim() || revising}
                  onClick={handleRevise}
                >
                  {revising ? (
                    <><Loader2 className="h-3 w-3 mr-1 animate-spin" />修订中</>
                  ) : (
                    <><Edit3 className="h-3 w-3 mr-1" />重新生成</>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setLightboxUrl(null)}
        >
          <img
            src={lightboxUrl}
            alt="Preview"
            className="max-h-[90vh] max-w-[90vw] rounded-lg shadow-2xl"
          />
        </div>
      )}

      {/* Panorama Viewer */}
      {panoramaView && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 backdrop-blur-sm">
          <div className="flex items-center justify-between px-6 py-3 bg-black/50">
            <span className="text-white text-sm font-medium">
              {panoramaView.title || "全景图"} — {panoramaView.mode === "equirect" ? "等距柱状" : "立方体贴图"}
            </span>
            <button
              onClick={() => setPanoramaView(null)}
              className="text-white/70 hover:text-white transition-colors"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="flex-1">
            <PanoramaViewer
              imageUrl={panoramaView.url}
              imageUrls={panoramaView.urls}
              mode={panoramaView.mode}
              title={panoramaView.title}
              onClose={() => setPanoramaView(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
