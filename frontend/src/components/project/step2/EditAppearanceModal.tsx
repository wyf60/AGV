"use client";

import { useState, useEffect, useRef } from "react";
import type { CharacterAppearance } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { X, Upload, Sparkles, ImageIcon, Loader2, ZoomIn, ZoomOut, ChevronLeft, ChevronRight, RotateCcw, RotateCw, Wand2, Eye, PenTool, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { ReferenceImagePicker } from "../shared/ReferenceImagePicker";
import { ImageAnnotator } from "../shared/ImageAnnotator";

interface EditAppearanceModalProps {
  appearance: CharacterAppearance;
  characterName: string;
  projectId: string;
  visualStyle?: string;
  baseImageUrl?: string | null;
  onClose: () => void;
  onRegenerated?: () => void;
}

export function EditAppearanceModal({
  appearance,
  characterName,
  projectId,
  visualStyle = "3d-realistic",
  baseImageUrl,
  onClose,
  onRegenerated,
}: EditAppearanceModalProps) {
  const [referenceImages, setReferenceImages] = useState<string[]>(appearance.referenceImages);
  const [generatingFront, setGeneratingFront] = useState(false);
  const [generatingViews, setGeneratingViews] = useState(false);
  const [error, setError] = useState("");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [imageModel, setImageModel] = useState("gpt-image");
  const [annotatingImage, setAnnotatingImage] = useState<string | null>(null);
  const [exportingAnnotation, setExportingAnnotation] = useState(false);
  const generating = generatingFront || generatingViews;

  // 最终 Prompt（verbatim）：中/英两个独立 tab。
  const [enText, setEnText] = useState<string>(
    appearance.lastPrompt && /^[\x00-\x7F\s.,'"\-:;()/\[\]&!?]+$/.test(appearance.lastPrompt)
      ? appearance.lastPrompt
      : ""
  );
  const [zhText, setZhText] = useState<string>(appearance.description || "");
  const [activeLang, setActiveLang] = useState<"zh" | "en">(enText ? "en" : "zh");
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [translating, setTranslating] = useState(false);

  const templateLoadedRef = useRef(false);
  useEffect(() => {
    if (templateLoadedRef.current) return;
    if (enText) { templateLoadedRef.current = true; return; }
    templateLoadedRef.current = true;
    setLoadingTemplate(true);
    api.previewPrompt(projectId, zhText || characterName, visualStyle, true, "character")
      .then(({ prompt }) => { setEnText(prompt); })
      .catch(() => {})
      .finally(() => setLoadingTemplate(false));
  }, []);

  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetId !== appearance.id) return;
      if (event.status === 'completed') {
        setGeneratingFront(false);
        setGeneratingViews(false);
        setError("");
        onRegenerated?.();
      } else if (event.status === 'failed') {
        setGeneratingFront(false);
        setGeneratingViews(false);
        setError(event.errorMessage || '图片生成失败，请稍后重试');
      }
    });
    return unsub;
  }, [appearance.id]);

  const isBase = appearance.type === "基础形象";

  const allViews = [
    { label: "正面", url: appearance.imageUrl },
    { label: "侧面", url: appearance.sideImageUrl },
    { label: "背面", url: appearance.backImageUrl },
    { label: "特写", url: appearance.faceCloseupUrl },
  ];

  const viewsWithImages = allViews.filter((v) => v.url);

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

        <div
          className="relative w-full max-w-5xl rounded-2xl bg-white p-6 shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-gray-800">
              {characterName}-{appearance.name || appearance.type}
            </h3>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="h-5 w-5" />
            </button>
          </div>

          {generatingFront && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在生成正视图，可关闭弹窗，完成后自动更新...</span>
            </div>
          )}

          <div className="flex gap-5">
            {/* Left: Front view + reference images */}
            <div className="w-64 shrink-0 flex flex-col">
              <div
                className="relative aspect-[3/4] rounded-xl bg-white border border-gray-200 flex items-center justify-center overflow-hidden cursor-pointer group"
                onClick={() => appearance.imageUrl && setLightboxIdx(0)}
              >
                {appearance.imageUrl ? (
                  <>
                    <img
                      src={appearance.imageUrl}
                      alt={characterName}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                      <button
                        onClick={(e) => { e.stopPropagation(); setAnnotatingImage(appearance.imageUrl!); }}
                        className="rounded-lg bg-white/90 px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-white flex items-center gap-1"
                      >
                        <PenTool className="h-3 w-3" />
                        标注修改
                      </button>
                      <button className="rounded-lg bg-white/90 px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-white flex items-center gap-1">
                        <ZoomIn className="h-3 w-3" />
                        查看大图
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-2 text-gray-300">
                    <ImageIcon className="h-12 w-12" />
                    <span className="text-sm">暂无图片</span>
                  </div>
                )}
              </div>

              {/* Action buttons: generate/regenerate front view */}
              <div className="flex flex-col items-center gap-2 mt-3 text-xs text-gray-500">
                <div className="flex items-center gap-4">
                  <button
                    disabled={generatingFront || loadingTemplate}
                    onClick={async () => {
                      setError("");
                      const finalPrompt = activeLang === "en" ? enText : zhText;
                      if (!finalPrompt.trim()) { setError("请先填写 Prompt"); return; }
                      setGeneratingFront(true);
                      try {
                        if (zhText && zhText !== appearance.description) {
                          await api.updateAppearanceDescription(projectId, appearance.id, zhText);
                        }
                        await api.regenerateAsset(
                          projectId, "character-appearance", appearance.id, imageModel, "front",
                          finalPrompt, undefined, { useCustomPromptVerbatim: true },
                        );
                        onRegenerated?.();
                      } catch (err: any) {
                        setError(err.message || "生成失败");
                        setGeneratingFront(false);
                      }
                    }}
                    className="flex items-center gap-1 hover:text-indigo-600 transition-colors disabled:opacity-50"
                  >
                    {generatingFront ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    <span>{appearance.imageUrl ? "重新生成" : "生成正视图"}</span>
                    <span className="text-amber-500">| ⚡40</span>
                  </button>
                  <button className="flex items-center gap-1 hover:text-indigo-600 transition-colors">
                    <Upload className="h-3.5 w-3.5" />
                    <span>替换图片</span>
                  </button>
                </div>
              </div>

              {/* Reference images (only affects front view) */}
              <div className="mt-4">
                <ReferenceImagePicker
                  images={referenceImages}
                  onChange={(imgs) => {
                    setReferenceImages(imgs);
                    api.updateAppearanceReferenceImages(projectId, appearance.id, imgs).catch(() => {});
                  }}
                  projectId={projectId}
                  uploadFolder={`appearances/${appearance.id}/ref`}
                />
              </div>

              {/* Base image reference (for variants) */}
              {baseImageUrl && (
                <div className="mt-4">
                  <label className="text-xs font-medium text-gray-700 mb-1.5 block">关联基础形象</label>
                  <div className="flex items-center gap-2">
                    <div className="h-16 w-12 rounded-lg border border-indigo-200 bg-indigo-50 overflow-hidden flex items-center justify-center">
                      <img src={baseImageUrl} alt="基础形象" loading="lazy" className="h-full w-full object-cover" />
                    </div>
                    <span className="text-[10px] text-gray-400 leading-tight">生成时将以此形象作为参考<br/>保持角色一致性</span>
                  </div>
                </div>
              )}
            </div>

            {/* Right: Description + model + three views */}
            <div className="flex-1 min-w-0">
              {/* Final Prompt（verbatim）：中/英两个独立 tab */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-700">最终 Prompt</label>
                  <div className="flex items-center gap-2">
                    <div className="flex rounded-md border border-gray-200 bg-gray-50 p-0.5">
                      <button
                        onClick={() => setActiveLang("zh")}
                        className={cn(
                          "px-2 py-0.5 text-[11px] rounded transition-colors",
                          activeLang === "zh" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >中文意图</button>
                      <button
                        onClick={() => setActiveLang("en")}
                        className={cn(
                          "px-2 py-0.5 text-[11px] rounded transition-colors",
                          activeLang === "en" ? "bg-white text-indigo-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >英文 Prompt</button>
                    </div>
                    {activeLang === "en" && (
                      <button
                        disabled={loadingTemplate || translating}
                        onClick={async () => {
                          setLoadingTemplate(true); setError("");
                          try {
                            const { prompt } = await api.previewPrompt(projectId, zhText || characterName, visualStyle, true, "character");
                            setEnText(prompt);
                          } catch (err: any) {
                            setError(err.message || "重新生成模板失败");
                          } finally { setLoadingTemplate(false); }
                        }}
                        className="text-[11px] text-indigo-500 hover:text-indigo-700 disabled:opacity-50 flex items-center gap-1"
                        title="基于左侧'中文意图'重新让 AI 扩写一份英文 Prompt"
                      >
                        {loadingTemplate ? <Loader2 className="h-3 w-3 animate-spin" /> : <Wand2 className="h-3 w-3" />}
                        <span>从中文重新生成</span>
                      </button>
                    )}
                    {activeLang === "zh" && enText && (
                      <button
                        disabled={translating}
                        onClick={async () => {
                          setTranslating(true);
                          try {
                            const { translation } = await api.translatePrompt(projectId, enText);
                            setZhText(translation || zhText);
                          } catch {} finally { setTranslating(false); }
                        }}
                        className="text-[11px] text-indigo-500 hover:text-indigo-700 disabled:opacity-50 flex items-center gap-1"
                        title="把右侧英文 Prompt 翻译回中文，方便对照检查"
                      >
                        {translating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
                        <span>从英文翻译</span>
                      </button>
                    )}
                    {activeLang === "zh" && (
                      <button
                        onClick={async () => {
                          if (!confirm("确定要恢复 AI 初次生成的描述吗？当前描述会被覆盖。")) return;
                          try {
                            const r = await api.restoreAppearanceDescription(projectId, appearance.id);
                            if (r.success && r.description) {
                              setZhText(r.description);
                            } else {
                              alert(r.error || "恢复失败");
                            }
                          } catch (err: any) {
                            alert(err?.message || "恢复失败");
                          }
                        }}
                        className="text-[11px] text-blue-500 hover:text-blue-700 flex items-center gap-1"
                        title="恢复 AI 初次生成的描述（撤销我的所有编辑）"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>恢复初始</span>
                      </button>
                    )}
                  </div>
                </div>
                {activeLang === "zh" ? (
                  <Textarea
                    value={zhText}
                    onChange={(e) => setZhText(e.target.value)}
                    placeholder="用中文写你想要的画面意图..."
                    className="min-h-[120px] max-h-[160px] resize-none rounded-xl text-xs bg-gray-50 border-gray-200"
                    maxLength={1500}
                  />
                ) : (
                  <Textarea
                    value={enText}
                    onChange={(e) => setEnText(e.target.value)}
                    placeholder={loadingTemplate ? "AI 正在为你扩写英文 Prompt..." : "Final English prompt sent to the image model..."}
                    className="min-h-[120px] max-h-[160px] resize-none rounded-xl text-xs bg-gray-50 border-gray-200"
                    maxLength={3000}
                  />
                )}
                <div className="mt-0.5 flex justify-between text-[10px] text-gray-400">
                  <span>{activeLang === "en" ? "提交时直接发给图像模型，后端不再二次扩写" : "提交时会自动翻译成英文（如果你切到右侧已编辑过英文，则用英文）"}</span>
                  <span>{(activeLang === "zh" ? zhText : enText).length}/{activeLang === "zh" ? 1500 : 3000}</span>
                </div>
              </div>

              {/* Image model selector */}
              <div className="mb-4">
                <label className="text-xs font-medium text-gray-700 mb-1.5 block">生图模型</label>
                <div className="flex gap-2">
                  {[
                    { id: "gpt-image", label: "GPT Image", desc: "质量最高" },
                    { id: "doubao", label: "豆包", desc: "速度快" },
                    { id: "gemini", label: "Gemini", desc: "均衡" },
                    { id: "midjourney", label: "Midjourney", desc: "风格锁定" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setImageModel(m.id)}
                      className={cn(
                        "flex-1 rounded-lg border px-2 py-1.5 text-center transition-all",
                        imageModel === m.id
                          ? "border-indigo-400 bg-indigo-50 text-indigo-700"
                          : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                      )}
                    >
                      <span className="text-xs font-medium block">{m.label}</span>
                      <span className="text-[10px] text-gray-400">{m.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Multi-view grid: side / back / face closeup */}
              {appearance.imageUrl && (
                <div className="mb-4">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-xs font-medium text-gray-700">多视角</span>
                    <span className="text-[10px] text-gray-400">基于正视图生成侧面/背面/特写</span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {allViews.slice(1).map((view, idx) => (
                      <div
                        key={view.label}
                        className="group relative rounded-xl border border-gray-200 bg-gray-50 overflow-hidden"
                      >
                        <div
                          className="aspect-[3/4] flex items-center justify-center cursor-pointer"
                          onClick={() => view.url && setLightboxIdx(idx + 1)}
                        >
                          {view.url ? (
                            <img
                              src={view.url}
                              alt={view.label}
                              loading="lazy"
                              className="h-full w-full object-contain"
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-1 text-gray-300">
                              <ImageIcon className="h-6 w-6" />
                              <span className="text-[10px]">待生成</span>
                            </div>
                          )}
                        </div>
                        <div className="px-2 py-1.5 border-t border-gray-100 flex items-center justify-between">
                          <span className="text-[10px] text-gray-500 font-medium">{view.label}</span>
                          {view.url && (
                            <button
                              disabled={generating}
                              onClick={async () => {
                                const viewModeMap: Record<string, string> = { "侧面": "side", "背面": "back", "特写": "face" };
                                setGeneratingViews(true);
                                setError("");
                                try {
                                  await api.regenerateAsset(
                                    projectId, "character-appearance", appearance.id,
                                    imageModel, "character-three-views",
                                    undefined, undefined,
                                    { targetViewType: viewModeMap[view.label] || view.label },
                                  );
                                  onRegenerated?.();
                                } catch (err: any) {
                                  setError(err.message || "重新生成失败");
                                  setGeneratingViews(false);
                                }
                              }}
                              className="text-[10px] text-indigo-500 hover:text-indigo-700 disabled:opacity-40 flex items-center gap-0.5"
                            >
                              <RotateCcw className="h-2.5 w-2.5" />
                              重新生成
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Generate all three views button */}
                  <div className="mt-3">
                    <Button
                      size="sm"
                      className="w-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 text-sm"
                      disabled={generatingViews || !appearance.imageUrl}
                      onClick={async () => {
                        setGeneratingViews(true);
                        setError("");
                        try {
                          await api.regenerateAsset(
                            projectId, "character-appearance", appearance.id,
                            imageModel, "character-three-views",
                          );
                          onRegenerated?.();
                        } catch (err: any) {
                          setError(err.message || "提交失败");
                          setGeneratingViews(false);
                        }
                      }}
                    >
                      {generatingViews ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Users className="mr-2 h-4 w-4" />}
                      {generatingViews
                        ? "三视图生成中..."
                        : (appearance.sideImageUrl ? "重新生成三视图" : "生成三视图")
                      } | ⚡120
                    </Button>
                  </div>
                </div>
              )}

              {generatingViews && (
                <div className="mb-3 flex items-center gap-2 rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-xs text-indigo-700">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>正在生成三视图，可关闭弹窗，完成后自动更新...</span>
                </div>
              )}

              {error && (
                <p className="mt-2 text-xs text-red-500 bg-red-50 rounded-lg px-3 py-1.5 text-center">{error}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Lightbox */}
      {lightboxIdx !== null && viewsWithImages.length > 0 && (
        <ImageLightbox
          images={allViews.filter((v) => v.url).map((v) => ({ url: v.url!, label: v.label }))}
          initialIndex={Math.min(lightboxIdx, viewsWithImages.length - 1)}
          onClose={() => setLightboxIdx(null)}
        />
      )}

      {/* Image Annotator */}
      {annotatingImage && (
        <ImageAnnotator
          imageUrl={annotatingImage}
          exporting={exportingAnnotation}
          initialDescription={zhText}
          onCancel={() => setAnnotatingImage(null)}
          onSubmit={async (blob, editDesc) => {
            setExportingAnnotation(true);
            try {
              const file = new File([blob], "annotated.png", { type: "image/png" });
              const { url: annotatedUrl } = await api.uploadFile(file, `annotations/${appearance.id}`);
              await api.regenerateAsset(
                projectId,
                "character-appearance",
                appearance.id,
                imageModel,
                "front",
                editDesc,
                annotatedUrl,
              );
              setAnnotatingImage(null);
              setGeneratingFront(true);
              onRegenerated?.();
            } catch (err: any) {
              setError(err.message || "标注提交失败");
            } finally {
              setExportingAnnotation(false);
            }
          }}
        />
      )}
    </>
  );
}

export function ImageLightbox({
  images,
  initialIndex = 0,
  onClose,
}: {
  images: { url: string; label: string }[];
  initialIndex?: number;
  onClose: () => void;
}) {
  const [currentIdx, setCurrentIdx] = useState(initialIndex);
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);

  if (images.length === 0) return null;
  const current = images[currentIdx];

  const handlePrev = () => {
    setCurrentIdx((prev) => (prev - 1 + images.length) % images.length);
    setScale(1);
    setRotation(0);
  };
  const handleNext = () => {
    setCurrentIdx((prev) => (prev + 1) % images.length);
    setScale(1);
    setRotation(0);
  };
  const handleZoomIn = () => setScale((s) => Math.min(s + 0.25, 3));
  const handleZoomOut = () => setScale((s) => Math.max(s - 0.25, 0.5));
  const handleRotate = () => setRotation((r) => r + 90);

  return (
    <div className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/90" onClick={onClose}>
      {/* Close button */}
      <button
        onClick={onClose}
        className="absolute top-5 right-5 z-10 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 transition-colors"
      >
        <X className="h-5 w-5" />
      </button>

      {/* Image area */}
      <div className="flex-1 flex items-center justify-center w-full" onClick={(e) => e.stopPropagation()}>
        <img
          src={current.url}
          alt={current.label}
          className="max-h-[78vh] max-w-[85vw] object-contain rounded-lg shadow-2xl transition-transform duration-200"
          style={{ transform: `scale(${scale}) rotate(${rotation}deg)` }}
        />
      </div>

      {/* Bottom toolbar */}
      <div className="pb-6 pt-3 flex flex-col items-center gap-2" onClick={(e) => e.stopPropagation()}>
        <span className="text-white/70 text-sm">{currentIdx + 1} / {images.length}</span>
        <div className="flex items-center gap-1 bg-white/95 rounded-full px-3 py-2 shadow-lg">
          <button
            onClick={handlePrev}
            disabled={images.length <= 1}
            className="p-2 rounded-full hover:bg-gray-100 disabled:opacity-30 transition-colors"
          >
            <ChevronLeft className="h-5 w-5 text-gray-700" />
          </button>
          <button
            onClick={handleNext}
            disabled={images.length <= 1}
            className="p-2 rounded-full hover:bg-gray-100 disabled:opacity-30 transition-colors"
          >
            <ChevronRight className="h-5 w-5 text-gray-700" />
          </button>
          <div className="w-px h-5 bg-gray-200 mx-1" />
          <button onClick={handleZoomOut} className="p-2 rounded-full hover:bg-gray-100 transition-colors">
            <ZoomOut className="h-5 w-5 text-gray-700" />
          </button>
          <button onClick={handleZoomIn} className="p-2 rounded-full hover:bg-gray-100 transition-colors">
            <ZoomIn className="h-5 w-5 text-gray-700" />
          </button>
          <button onClick={handleRotate} className="p-2 rounded-full hover:bg-gray-100 transition-colors">
            <RotateCw className="h-5 w-5 text-gray-700" />
          </button>
        </div>
      </div>
    </div>
  );
}
