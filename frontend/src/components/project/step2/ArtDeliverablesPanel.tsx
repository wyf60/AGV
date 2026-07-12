"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Sparkles, Eye, AlertTriangle, CheckCircle2, Info, RefreshCw, MapPin, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { DeliverableParamsModal } from "./DeliverableParamsModal";
import { PanoramaViewer } from "./PanoramaViewer";

const TYPES_WITH_PARAMS = new Set(["height-chart", "expression-sheet"]);

interface ArtDeliverablesPanelProps {
  projectId: string;
}

interface Suggestion {
  type: string;
  title: string;
  reason: string;
  priority: "high" | "medium" | "low";
  params: Record<string, any>;
}

interface Warning {
  severity: "error" | "warning" | "info";
  category: string;
  message: string;
}

interface Deliverable {
  id: string;
  type: string;
  title: string;
  status: "pending" | "generating" | "completed" | "failed";
  imageUrl: string | null;
  imageUrls: string[] | null;
  errorMessage: string | null;
  createdAt: string;
}

interface PanoramaScene {
  id: string;
  name: string;
  recommended: boolean;
}

const PRIORITY_COLORS = {
  high: "bg-red-100 text-red-700 border-red-200",
  medium: "bg-amber-100 text-amber-700 border-amber-200",
  low: "bg-blue-100 text-blue-700 border-blue-200",
};

const PRIORITY_LABELS = {
  high: "高优先",
  medium: "中优先",
  low: "低优先",
};

export function ArtDeliverablesPanel({ projectId }: ArtDeliverablesPanelProps) {
  const [loading, setLoading] = useState(true);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [deliverables, setDeliverables] = useState<Deliverable[]>([]);
  const [generating, setGenerating] = useState<Set<string>>(new Set());
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [panoramaScenes, setPanoramaScenes] = useState<PanoramaScene[]>([]);
  const [selectedPanoScenes, setSelectedPanoScenes] = useState<Set<string>>(new Set());
  const [generatingPano, setGeneratingPano] = useState(false);
  const [paramsModal, setParamsModal] = useState<Suggestion | null>(null);
  const [panoramaView, setPanoramaView] = useState<{ url: string; urls?: string[]; mode: "equirect" | "cubemap"; title?: string } | null>(null);
  const [panoMode, setPanoMode] = useState<"panorama-equirect" | "panorama-cubemap">("panorama-equirect");

  const fetchData = async (refresh = false, preserveSelection = false) => {
    try {
      const [analysis, items] = await Promise.all([
        api.getVisualAnalysis(projectId, refresh),
        api.listDeliverables(projectId),
      ]);
      setSuggestions(analysis.suggestions || []);
      setWarnings(analysis.warnings || []);
      setDeliverables(items || []);
      if (analysis.panoramaScenes) {
        setPanoramaScenes(analysis.panoramaScenes);
        if (!preserveSelection) {
          const recommended = new Set<string>(
            analysis.panoramaScenes
              .filter((s: PanoramaScene) => s.recommended)
              .map((s: PanoramaScene) => s.id)
          );
          setSelectedPanoScenes(recommended);
        }
      }
    } catch (err) {
      console.error("Failed to fetch visual analysis:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [projectId]);

  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const hasGenerating = deliverables.some(d => d.status === "generating");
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

  const handleRefreshAnalysis = () => {
    setRefreshing(true);
    fetchData(true);
  };

  const handleGenerateClick = (suggestion: Suggestion) => {
    if (TYPES_WITH_PARAMS.has(suggestion.type)) {
      setParamsModal(suggestion);
    } else {
      handleGenerate(suggestion, suggestion.params);
    }
  };

  const handleGenerate = async (suggestion: Suggestion, enrichedParams: Record<string, any>) => {
    setParamsModal(null);
    const key = suggestion.type + JSON.stringify(suggestion.params);
    setGenerating((prev) => new Set(prev).add(key));
    try {
      await api.generateDeliverable(projectId, suggestion.type, {
        ...enrichedParams,
        title: suggestion.title,
      });
      await fetchData();
    } catch (err: any) {
      alert(err.message || "生成失败");
    } finally {
      setGenerating((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handlePanoramaToggle = (sceneId: string) => {
    setSelectedPanoScenes((prev) => {
      const next = new Set(prev);
      if (next.has(sceneId)) next.delete(sceneId);
      else next.add(sceneId);
      return next;
    });
  };

  const handleGeneratePanoramas = async () => {
    if (selectedPanoScenes.size === 0) return;
    setGeneratingPano(true);
    try {
      const modeLabel = panoMode === "panorama-equirect" ? "720°全球面全景图" : "立方体全景图";
      for (const sceneId of selectedPanoScenes) {
        const scene = panoramaScenes.find(s => s.id === sceneId);
        await api.generateDeliverable(projectId, panoMode, {
          sceneId,
          title: `${scene?.name || "场景"} ${modeLabel}`,
        });
      }
      await fetchData(false, true);
    } catch (err: any) {
      alert(err.message || "全景图生成失败");
      await fetchData(false, true);
    } finally {
      setGeneratingPano(false);
    }
  };

  const handleCancel = async (deliverableId: string) => {
    try {
      await api.cancelDeliverable(deliverableId);
      await fetchData();
    } catch {}
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-violet-500" />
        <span className="ml-2 text-sm text-gray-500">视觉总监分析中...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top action bar */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-gray-400">
          视觉总监基于当前资产自动分析，建议生成前期美术产出物
        </p>
        <Button
          size="sm"
          variant="outline"
          className="text-xs rounded-lg"
          disabled={refreshing}
          onClick={handleRefreshAnalysis}
        >
          {refreshing ? (
            <><Loader2 className="h-3 w-3 mr-1 animate-spin" />分析中...</>
          ) : (
            <><RefreshCw className="h-3 w-3 mr-1" />重新分析</>
          )}
        </Button>
      </div>

      {/* Warnings */}
      {warnings.length > 0 && (
        <div className="space-y-2">
          {warnings.map((w, i) => (
            <div
              key={i}
              className={cn(
                "flex items-start gap-2 rounded-lg px-3 py-2 text-xs",
                w.severity === "error" ? "bg-red-50 text-red-700" :
                w.severity === "warning" ? "bg-amber-50 text-amber-700" :
                "bg-blue-50 text-blue-700"
              )}
            >
              {w.severity === "error" ? <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" /> :
               w.severity === "warning" ? <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" /> :
               <Info className="h-3.5 w-3.5 mt-0.5 shrink-0" />}
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Suggestions from Visual Director */}
      {suggestions.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-violet-500" />
            视觉总监建议
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {suggestions.map((s, i) => {
              const key = s.type + JSON.stringify(s.params);
              const isGenerating = generating.has(key);
              const existingDeliverable = deliverables.find(
                (d) => d.type === s.type && d.status === "completed" && d.title === s.title
              );

              return (
                <div
                  key={i}
                  className="rounded-xl border border-gray-100 bg-white p-4 shadow-sm hover:shadow-md transition-shadow"
                >
                  <div className="flex items-start justify-between mb-2">
                    <h4 className="text-sm font-medium text-gray-800">{s.title}</h4>
                    <Badge className={cn("text-[10px] border", PRIORITY_COLORS[s.priority])}>
                      {PRIORITY_LABELS[s.priority]}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-500 mb-3 line-clamp-2">{s.reason}</p>
                  <div className="flex items-center gap-2">
                    {existingDeliverable ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs rounded-lg"
                        onClick={() => {
                          if (s.type === "panorama-equirect" && existingDeliverable.imageUrl) {
                            setPanoramaView({ url: existingDeliverable.imageUrl, mode: "equirect", title: s.title });
                          } else if (s.type === "panorama-cubemap" && existingDeliverable.imageUrls?.length) {
                            setPanoramaView({ url: existingDeliverable.imageUrls[0], urls: existingDeliverable.imageUrls, mode: "cubemap", title: s.title });
                          } else {
                            setLightboxUrl(existingDeliverable.imageUrl);
                          }
                        }}
                      >
                        <Eye className="h-3 w-3 mr-1" />
                        查看
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={isGenerating}
                        className="text-xs rounded-lg bg-violet-500 hover:bg-violet-600 text-white"
                        onClick={() => handleGenerateClick(s)}
                      >
                        {isGenerating ? (
                          <><Loader2 className="h-3 w-3 mr-1 animate-spin" />生成中</>
                        ) : (
                          <><Sparkles className="h-3 w-3 mr-1" />确认生成</>
                        )}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Panorama Scene Picker */}
      {panoramaScenes.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-700 mb-3 flex items-center gap-2">
            <MapPin className="h-4 w-4 text-blue-500" />
            全景图场景选择
          </h3>
          <p className="text-xs text-gray-400 mb-3">AI 推荐的场景已预选（高亮标记），你也可以手动勾选其他场景</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 mb-3">
            {panoramaScenes.map((scene) => (
              <label
                key={scene.id}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-xs cursor-pointer transition-all",
                  selectedPanoScenes.has(scene.id)
                    ? "border-blue-300 bg-blue-50 text-blue-700"
                    : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                )}
              >
                <input
                  type="checkbox"
                  className="rounded border-gray-300 text-blue-600"
                  checked={selectedPanoScenes.has(scene.id)}
                  onChange={() => handlePanoramaToggle(scene.id)}
                />
                <span className="truncate">{scene.name}</span>
                {scene.recommended && (
                  <span className="shrink-0 text-[10px] bg-blue-100 text-blue-600 px-1 rounded">AI推荐</span>
                )}
              </label>
            ))}
          </div>
          <div className="flex items-center gap-3 mb-3">
            <span className="text-xs text-gray-500">生成模式：</span>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="pano-mode"
                value="panorama-equirect"
                checked={panoMode === "panorama-equirect"}
                onChange={() => setPanoMode("panorama-equirect")}
                className="w-3 h-3 accent-blue-500"
              />
              <span className="text-xs text-gray-700">等距柱状（720°全球面）</span>
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="radio"
                name="pano-mode"
                value="panorama-cubemap"
                checked={panoMode === "panorama-cubemap"}
                onChange={() => setPanoMode("panorama-cubemap")}
                className="w-3 h-3 accent-blue-500"
              />
              <span className="text-xs text-gray-700">立方体贴图（6面高质量）</span>
            </label>
          </div>
          <Button
            size="sm"
            className="text-xs rounded-lg bg-blue-500 hover:bg-blue-600 text-white"
            disabled={selectedPanoScenes.size === 0 || generatingPano}
            onClick={handleGeneratePanoramas}
          >
            {generatingPano ? (
              <><Loader2 className="h-3 w-3 mr-1 animate-spin" />生成中</>
            ) : (
              <><Sparkles className="h-3 w-3 mr-1" />生成 {selectedPanoScenes.size} 个全景图</>
            )}
          </Button>
        </div>
      )}

      {suggestions.length === 0 && deliverables.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <Sparkles className="h-8 w-8 mx-auto mb-3 text-violet-300" />
          <p className="text-sm">请先生成角色/场景/道具的基础图像</p>
          <p className="text-xs mt-1">视觉总监会根据已有资产自动分析并推荐需要生成的美术产出物</p>
        </div>
      )}

      {/* Params Modal */}
      {paramsModal && (
        <DeliverableParamsModal
          type={paramsModal.type}
          title={paramsModal.title}
          params={paramsModal.params}
          onConfirm={(enrichedParams) => handleGenerate(paramsModal, enrichedParams)}
          onClose={() => setParamsModal(null)}
          generating={generating.has(paramsModal.type + JSON.stringify(paramsModal.params))}
        />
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
