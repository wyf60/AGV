"use client";

import { useState, useMemo, useEffect } from "react";
import { X, Check, Search, Loader2, Scissors } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import type { Project } from "@/types/project";
import { Button } from "@/components/ui/button";
import { LassoCrop } from "./LassoCrop";

interface GalleryImage {
  url: string;
  label: string;
  category: string;
}

interface ProjectImageGalleryProps {
  project?: Project;
  projectId?: string;
  existingImages: string[];
  maxSelect: number;
  onConfirm: (urls: string[]) => void;
  onClose: () => void;
}

type TabId = "characters" | "scenes" | "props" | "sheets" | "deliverables" | "storyboard";

const TABS: { id: TabId; label: string }[] = [
  { id: "characters", label: "角色" },
  { id: "scenes", label: "场景" },
  { id: "props", label: "道具" },
  { id: "sheets", label: "设定稿" },
  { id: "deliverables", label: "美术产出" },
  { id: "storyboard", label: "分镜" },
];

export function ProjectImageGallery({
  project: projectProp,
  projectId: projectIdProp,
  existingImages,
  maxSelect,
  onConfirm,
  onClose,
}: ProjectImageGalleryProps) {
  const [activeTab, setActiveTab] = useState<TabId>("characters");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deliverableImages, setDeliverableImages] = useState<GalleryImage[]>([]);
  const [loadingDeliverables, setLoadingDeliverables] = useState(false);
  const [fetchedProject, setFetchedProject] = useState<Project | null>(null);
  const [loadingProject, setLoadingProject] = useState(false);
  const [lassoCropImage, setLassoCropImage] = useState<string | null>(null);
  const [croppingUpload, setCroppingUpload] = useState(false);

  const project = projectProp || fetchedProject;
  const resolvedProjectId = projectProp?.id || projectIdProp;

  useEffect(() => {
    if (projectProp || !projectIdProp) return;
    setLoadingProject(true);
    api.getProject(projectIdProp)
      .then((p: Project) => setFetchedProject(p))
      .catch(() => {})
      .finally(() => setLoadingProject(false));
  }, [projectProp, projectIdProp]);

  useEffect(() => {
    if (!resolvedProjectId) return;
    let cancelled = false;
    setLoadingDeliverables(true);
    api
      .listDeliverables(resolvedProjectId)
      .then((items: any[]) => {
        if (cancelled) return;
        const imgs: GalleryImage[] = [];
        for (const item of items || []) {
          if (item.imageUrl) {
            imgs.push({
              url: item.imageUrl,
              label: item.name || item.type || "美术产出",
              category: "deliverables",
            });
          }
          if (item.imageUrls) {
            for (const url of item.imageUrls) {
              imgs.push({
                url,
                label: item.name || item.type || "美术产出",
                category: "deliverables",
              });
            }
          }
        }
        setDeliverableImages(imgs);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDeliverables(false);
      });
    return () => { cancelled = true; };
  }, [resolvedProjectId]);

  const allImages = useMemo(() => {
    if (!project) return [];
    const imgs: GalleryImage[] = [];

    for (const char of project.characters) {
      for (const app of char.appearances) {
        if (app.imageUrl) {
          imgs.push({ url: app.imageUrl, label: `${char.name} - ${app.name}`, category: "characters" });
        }
        if (app.sideImageUrl) {
          imgs.push({ url: app.sideImageUrl, label: `${char.name} - ${app.name} (侧)`, category: "characters" });
        }
        if (app.backImageUrl) {
          imgs.push({ url: app.backImageUrl, label: `${char.name} - ${app.name} (背)`, category: "characters" });
        }
        if (app.faceCloseupUrl) {
          imgs.push({ url: app.faceCloseupUrl, label: `${char.name} - 面部特写`, category: "characters" });
        }
        if (app.characterSheetUrl) {
          imgs.push({ url: app.characterSheetUrl, label: `${char.name} - ${app.name} 设定稿`, category: "sheets" });
        }
      }
    }

    for (const scene of project.scenes) {
      for (const asset of scene.assets) {
        if (asset.imageUrl) {
          imgs.push({ url: asset.imageUrl, label: `${scene.name} - ${asset.name}`, category: "scenes" });
        }
      }
    }

    for (const prop of project.props) {
      for (const asset of prop.assets) {
        if (asset.imageUrl) {
          imgs.push({ url: asset.imageUrl, label: `${prop.name} - ${asset.name}`, category: "props" });
        }
      }
    }

    for (const ep of project.episodes) {
      for (const shot of ep.storyboard || []) {
        if (shot.imageUrl) {
          imgs.push({ url: shot.imageUrl, label: `第${ep.number}集 镜头#${shot.order}`, category: "storyboard" });
        }
      }
    }

    return imgs;
  }, [project]);

  const filteredImages = useMemo(() => {
    if (activeTab === "deliverables") return deliverableImages;
    return allImages.filter((img) => img.category === activeTab);
  }, [activeTab, allImages, deliverableImages]);

  const existingSet = useMemo(() => new Set(existingImages), [existingImages]);

  const toggleSelect = (url: string) => {
    const next = new Set(selected);
    if (next.has(url)) {
      next.delete(url);
    } else if (next.size < maxSelect) {
      next.add(url);
    }
    setSelected(next);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      <div className="relative w-full max-w-2xl max-h-[80vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 shrink-0">
          <h3 className="text-sm font-bold text-gray-800">从项目图片中选择参考图</h3>
          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-400">
              已选 {selected.size}/{maxSelect}
            </span>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-5 py-2 border-b border-gray-50 shrink-0 overflow-x-auto">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "px-3 py-1.5 rounded-full text-xs font-medium transition-all whitespace-nowrap",
                activeTab === tab.id
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-indigo-50 hover:text-indigo-600"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {loadingProject ? (
            <div className="flex flex-col items-center justify-center h-40 text-gray-400">
              <Loader2 className="h-8 w-8 mb-2 animate-spin opacity-50" />
              <p className="text-sm">加载项目图片...</p>
            </div>
          ) : filteredImages.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-gray-400">
              <Search className="h-8 w-8 mb-2 opacity-50" />
              <p className="text-sm">
                {activeTab === "deliverables" && loadingDeliverables
                  ? "加载中..."
                  : "暂无图片"}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 gap-2">
              {filteredImages.map((img, idx) => {
                const isExisting = existingSet.has(img.url);
                const isSelected = selected.has(img.url);
                const disabled = isExisting || (!isSelected && selected.size >= maxSelect);

                return (
                  <div
                    key={`${img.url}-${idx}`}
                    className={cn(
                      "relative aspect-square rounded-lg overflow-hidden border-2 transition-all group",
                      isExisting
                        ? "border-gray-300 opacity-40 cursor-not-allowed"
                        : isSelected
                        ? "border-indigo-500 ring-2 ring-indigo-200"
                        : disabled
                        ? "border-gray-200 opacity-60 cursor-not-allowed"
                        : "border-gray-200 hover:border-indigo-300 cursor-pointer"
                    )}
                    title={isExisting ? "已添加" : img.label}
                  >
                    <button
                      onClick={() => !isExisting && toggleSelect(img.url)}
                      disabled={isExisting}
                      className="absolute inset-0 w-full h-full"
                    >
                      <img
                        src={img.url}
                        alt={img.label}
                        className="h-full w-full object-cover"
                      />
                    </button>
                    {isSelected && (
                      <div className="absolute inset-0 bg-indigo-600/20 flex items-center justify-center pointer-events-none">
                        <Check className="h-5 w-5 text-white drop-shadow" />
                      </div>
                    )}
                    {isExisting && (
                      <div className="absolute inset-0 bg-gray-500/30 flex items-center justify-center pointer-events-none">
                        <span className="text-[9px] text-white font-medium bg-black/50 px-1.5 py-0.5 rounded">
                          已添加
                        </span>
                      </div>
                    )}
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <div className="flex items-center justify-between">
                        <span className="text-[9px] text-white line-clamp-1">
                          {img.label}
                        </span>
                        {!isExisting && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setLassoCropImage(img.url); }}
                            className="flex items-center gap-0.5 text-[8px] text-white bg-black/40 rounded px-1 py-0.5 hover:bg-indigo-600 transition-colors"
                            title="裁剪区域"
                          >
                            <Scissors className="h-2.5 w-2.5" />
                            裁剪
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-5 py-3 border-t border-gray-100 shrink-0">
          <Button variant="outline" size="sm" onClick={onClose} className="rounded-full px-5">
            取消
          </Button>
          <Button
            size="sm"
            onClick={() => onConfirm(Array.from(selected))}
            disabled={selected.size === 0}
            className="rounded-full bg-indigo-600 px-5 hover:bg-indigo-700"
          >
            确认选择 ({selected.size})
          </Button>
        </div>
      </div>

      {/* LassoCrop for irregular region selection */}
      {lassoCropImage && (
        <LassoCrop
          imageUrl={lassoCropImage}
          cropping={croppingUpload}
          onCancel={() => setLassoCropImage(null)}
          onCrop={async (blob) => {
            setCroppingUpload(true);
            try {
              const file = new File([blob], "cropped-ref.png", { type: "image/png" });
              const { url } = await api.uploadFile(file, `cropped-refs/${resolvedProjectId}`);
              if (url && selected.size < maxSelect) {
                setSelected((prev) => new Set([...prev, url]));
              }
              setLassoCropImage(null);
            } catch (err) {
              console.error("裁剪上传失败:", err);
            } finally {
              setCroppingUpload(false);
            }
          }}
        />
      )}
    </div>
  );
}
