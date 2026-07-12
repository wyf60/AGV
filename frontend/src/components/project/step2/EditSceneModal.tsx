"use client";

import { useState, useEffect, useRef } from "react";
import type { Scene, SceneAsset } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { X, Upload, Sparkles, ImageIcon, Loader2, ZoomIn, RotateCcw, Wand2, Eye, Crop, PenTool } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { ImageLightbox } from "./EditAppearanceModal";
import { ImageCropSelector } from "./ImageCropSelector";
import { ReferenceImagePicker } from "../shared/ReferenceImagePicker";
import { ImageAnnotator } from "../shared/ImageAnnotator";

interface EditSceneModalProps {
  scene: Scene;
  projectId: string;
  visualStyle?: string;
  onClose: () => void;
  onRegenerated?: () => void;
}

export function EditSceneModal({
  scene,
  projectId,
  visualStyle = "3d-realistic",
  onClose,
  onRegenerated,
}: EditSceneModalProps) {
  const [generatingMain, setGeneratingMain] = useState(false);
  const [generatingViews, setGeneratingViews] = useState(false);
  const [error, setError] = useState("");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [imageModel, setImageModel] = useState("gpt-image");
  const [showCrop, setShowCrop] = useState(false);
  const [cropLoading, setCropLoading] = useState(false);
  const [cropDescInput, setCropDescInput] = useState("");
  const [pendingCropBlob, setPendingCropBlob] = useState<{ blob: Blob; region: { x: number; y: number; width: number; height: number } } | null>(null);
  const [annotatingImage, setAnnotatingImage] = useState<string | null>(null);
  const [exportingAnnotation, setExportingAnnotation] = useState(false);
  const generating = generatingMain || generatingViews;

  const [referenceImages, setReferenceImages] = useState<string[]>(
    scene.assets[0]?.referenceImages || []
  );
  const wideAsset = scene.assets.find((a) => a.viewType === "wide") || scene.assets[0];
  const mediumAsset = scene.assets.find((a) => a.viewType === "medium");
  const closeupAsset = scene.assets.find((a) => a.viewType === "closeup");
  const panoramicAsset = scene.assets.find((a) => a.viewType === "panoramic");
  const customAssets = scene.assets.filter(
    (a) => a.viewType && !["wide", "medium", "closeup", "panoramic"].includes(a.viewType)
  );

  const [customViewInput, setCustomViewInput] = useState("");

  // 最终 Prompt（verbatim）：中/英两个独立 tab。
  const lastPrompt = wideAsset?.lastPrompt || null;
  const [enText, setEnText] = useState<string>(
    lastPrompt && /^[\x00-\x7F\s.,'"\-:;()/\[\]&!?]+$/.test(lastPrompt) ? lastPrompt : ""
  );
  const [zhText, setZhText] = useState<string>(scene.description || "");
  const [activeLang, setActiveLang] = useState<"zh" | "en">(enText ? "en" : "zh");
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [translating, setTranslating] = useState(false);

  const templateLoadedRef = useRef(false);
  useEffect(() => {
    if (templateLoadedRef.current) return;
    if (enText) { templateLoadedRef.current = true; return; }
    templateLoadedRef.current = true;
    setLoadingTemplate(true);
    api.previewPrompt(projectId, zhText || scene.name, visualStyle, true, "scene")
      .then(({ prompt }) => { setEnText(prompt); })
      .catch(() => {})
      .finally(() => setLoadingTemplate(false));
  }, []);

  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetId !== scene.id) return;
      if (event.status === "completed") {
        setGeneratingMain(false);
        setGeneratingViews(false);
        setError("");
        onRegenerated?.();
      } else if (event.status === "failed") {
        setGeneratingMain(false);
        setGeneratingViews(false);
        setError(event.errorMessage || "图片生成失败，请稍后重试");
      }
    });
    return unsub;
  }, [scene.id]);

  const allViews: { label: string; url: string | null; asset?: SceneAsset; viewType?: string }[] = [
    { label: "远景", url: wideAsset?.imageUrl || null, asset: wideAsset, viewType: "wide" },
    { label: "中景", url: mediumAsset?.imageUrl || null, asset: mediumAsset, viewType: "medium" },
    { label: "特写", url: closeupAsset?.imageUrl || null, asset: closeupAsset, viewType: "closeup" },
    { label: "全景", url: panoramicAsset?.imageUrl || null, asset: panoramicAsset, viewType: "panoramic" },
    ...customAssets.map((a) => ({ label: (a.viewType && a.viewType.length <= 10) ? a.viewType : "自定义", url: a.imageUrl || null, asset: a, viewType: a.viewType })),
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
            <h3 className="text-base font-bold text-gray-800 truncate max-w-[400px]">
              场景 - {scene.name}
            </h3>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="h-5 w-5" />
            </button>
          </div>

          {generatingMain && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在生成远景主图，可关闭弹窗，完成后自动更新...</span>
            </div>
          )}
          {generatingViews && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在生成多视角（中景/特写），可关闭弹窗，完成后自动更新...</span>
            </div>
          )}

          <div className="flex gap-5">
            {/* Left: Main view (wide) */}
            <div className="w-72 shrink-0 flex flex-col">
              <div
                className="relative aspect-[16/10] rounded-xl bg-white border border-gray-200 flex items-center justify-center overflow-hidden cursor-pointer group"
                onClick={() => wideAsset?.imageUrl && setLightboxIdx(0)}
              >
                {wideAsset?.imageUrl ? (
                  <>
                    <img
                      src={wideAsset.imageUrl}
                      alt={scene.name}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                      <button
                        onClick={(e) => { e.stopPropagation(); setAnnotatingImage(wideAsset.imageUrl!); }}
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

              {/* Action buttons */}
              <div className="flex flex-col items-center gap-2 mt-3 text-xs text-gray-500">
                <div className="flex items-center gap-4">
                  <button
                    disabled={generatingMain || loadingTemplate}
                    onClick={async () => {
                      setError("");
                      const finalPrompt = activeLang === "en" ? enText : zhText;
                      if (!finalPrompt.trim()) { setError("请先填写 Prompt"); return; }
                      setGeneratingMain(true);
                      try {
                        if (zhText && zhText !== scene.description) {
                          await api.updateSceneDescription(projectId, scene.id, zhText);
                        }
                        await api.regenerateAsset(
                          projectId, "scene", scene.id, imageModel, "front",
                          finalPrompt, undefined, { useCustomPromptVerbatim: true },
                        );
                        onRegenerated?.();
                      } catch (err: any) {
                        setError(err.message || "生成失败");
                        setGeneratingMain(false);
                      }
                    }}
                    className="flex items-center gap-1 hover:text-emerald-600 transition-colors disabled:opacity-50"
                  >
                    {generatingMain ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    <span>{wideAsset?.imageUrl ? "重新生成" : "生成远景"}</span>
                    <span className="text-amber-500">| ⚡40</span>
                  </button>
                  <button className="flex items-center gap-1 hover:text-emerald-600 transition-colors">
                    <Upload className="h-3.5 w-3.5" />
                    <span>替换图片</span>
                  </button>
                  {wideAsset?.imageUrl && (
                    <button
                      onClick={() => setShowCrop(true)}
                      className="flex items-center gap-1 hover:text-emerald-600 transition-colors"
                    >
                      <Crop className="h-3.5 w-3.5" />
                      <span>框选区域</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Reference images */}
              <div className="mt-4">
                <ReferenceImagePicker
                  images={referenceImages}
                  onChange={(imgs) => {
                    setReferenceImages(imgs);
                    if (wideAsset) {
                      api.updateSceneAssetReferenceImages(projectId, wideAsset.id, imgs).catch(() => {});
                    }
                  }}
                  projectId={projectId}
                  uploadFolder={`scenes/${scene.id}/ref`}
                />
              </div>
            </div>

            {/* Right: Description + model + multi views */}
            <div className="flex-1 min-w-0">
              {/* Description */}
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
                          activeLang === "zh" ? "bg-white text-emerald-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >中文意图</button>
                      <button
                        onClick={() => setActiveLang("en")}
                        className={cn(
                          "px-2 py-0.5 text-[11px] rounded transition-colors",
                          activeLang === "en" ? "bg-white text-emerald-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >英文 Prompt</button>
                    </div>
                    {activeLang === "en" && (
                      <button
                        disabled={loadingTemplate || translating}
                        onClick={async () => {
                          setLoadingTemplate(true); setError("");
                          try {
                            const { prompt } = await api.previewPrompt(projectId, zhText || scene.name, visualStyle, true, "scene");
                            setEnText(prompt);
                          } catch (err: any) {
                            setError(err.message || "重新生成模板失败");
                          } finally { setLoadingTemplate(false); }
                        }}
                        className="text-[11px] text-emerald-500 hover:text-emerald-700 disabled:opacity-50 flex items-center gap-1"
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
                        className="text-[11px] text-emerald-500 hover:text-emerald-700 disabled:opacity-50 flex items-center gap-1"
                        title="把右侧英文 Prompt 翻译回中文"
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
                            const r = await api.restoreSceneDescription(projectId, scene.id);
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
                          ? "border-emerald-400 bg-emerald-50 text-emerald-700"
                          : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                      )}
                    >
                      <span className="text-xs font-medium block">{m.label}</span>
                      <span className="text-[10px] text-gray-400">{m.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Multi views grid */}
              <div className="mb-4">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-medium text-gray-700">多视角</span>
                  <span className="text-[10px] text-gray-400">基于远景主图生成</span>
                </div>
                <div className="space-y-2">
                  {allViews.slice(1).map((view, idx) => (
                    <ViewCard
                      key={view.viewType || view.label}
                      view={view}
                      idx={idx}
                      wideAsset={wideAsset}
                      scene={scene}
                      projectId={projectId}
                      imageModel={imageModel}
                      generating={generating}
                      onLightbox={() => setLightboxIdx(idx + 1)}
                      onRegenerated={onRegenerated}
                      onError={setError}
                    />
                  ))}
                </div>

                {/* Custom view input */}
                <div className="mt-3 flex items-center gap-2">
                  <input
                    type="text"
                    value={customViewInput}
                    onChange={(e) => setCustomViewInput(e.target.value)}
                    placeholder="输入自定义视角，如: 鸟瞰、仰拍、侧面..."
                    className="flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-200 focus:border-emerald-300"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-lg text-[11px] px-3 py-1.5 border-emerald-300 text-emerald-600 hover:bg-emerald-50"
                    disabled={!customViewInput.trim() || !wideAsset?.imageUrl || generating}
                    onClick={async () => {
                      const viewName = customViewInput.trim();
                      if (!viewName || !wideAsset?.imageUrl) return;
                      setGeneratingViews(true);
                      setError("");
                      try {
                        await api.regenerateAsset(projectId, "scene", scene.id, imageModel, "custom", viewName);
                        setCustomViewInput("");
                        onRegenerated?.();
                      } catch (err: any) {
                        setError(err.message || "自定义视角生成失败");
                        setGeneratingViews(false);
                      }
                    }}
                  >
                    <Sparkles className="mr-1 h-3 w-3" />
                    生成
                  </Button>
                </div>
              </div>

              {/* Generate multi views button */}
              <div className="relative">
                <Button
                  size="sm"
                  className="w-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 text-sm"
                  disabled={generatingViews || !wideAsset?.imageUrl}
                  onClick={async () => {
                    setGeneratingViews(true);
                    setError("");
                    try {
                      if (zhText && zhText !== scene.description) {
                        await api.updateSceneDescription(projectId, scene.id, zhText);
                      }
                      await api.regenerateAsset(projectId, "scene", scene.id, imageModel, "three-views");
                      onRegenerated?.();
                    } catch (err: any) {
                      setError(err.message || "提交失败");
                      setGeneratingViews(false);
                    }
                  }}
                >
                  {generatingViews ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                  {generatingViews
                    ? "多视角生成中..."
                    : (!wideAsset?.imageUrl
                      ? "请先生成远景主图"
                      : (mediumAsset?.imageUrl ? "重新生成多视角" : "生成多视角")
                    )} | ⚡120
                </Button>
                {!wideAsset?.imageUrl && (
                  <p className="mt-1 text-[10px] text-gray-400 text-center">需要先在左侧生成远景主图</p>
                )}
              </div>

              {error && (
                <p className="mt-2 text-xs text-red-500 bg-red-50 rounded-lg px-3 py-1.5 text-center">{error}</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Crop selector */}
      {showCrop && wideAsset?.imageUrl && (
        <ImageCropSelector
          imageUrl={wideAsset.imageUrl}
          loading={cropLoading}
          onCancel={() => setShowCrop(false)}
          onCrop={(blob, region) => {
            setPendingCropBlob({ blob, region });
            setShowCrop(false);
          }}
        />
      )}

      {/* Crop description dialog */}
      {pendingCropBlob && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center" onClick={() => setPendingCropBlob(null)}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div className="relative w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl mx-4" onClick={(e) => e.stopPropagation()}>
            <h4 className="text-sm font-bold text-gray-800 mb-3">描述你想生成的细节</h4>
            <textarea
              value={cropDescInput}
              onChange={(e) => setCropDescInput(e.target.value)}
              placeholder="如：放大城门的木纹纹理、展示屋顶的瓦片细节..."
              className="w-full h-24 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2 text-xs resize-none focus:outline-none focus:ring-2 focus:ring-emerald-200"
            />
            <div className="flex justify-end gap-3 mt-4">
              <button onClick={() => { setPendingCropBlob(null); setCropDescInput(""); }} className="px-4 py-2 text-sm text-gray-500">取消</button>
              <button
                disabled={cropLoading}
                onClick={async () => {
                  if (!pendingCropBlob) return;
                  setCropLoading(true);
                  try {
                    const formData = new FormData();
                    formData.append("file", pendingCropBlob.blob, "crop.png");
                    const uploadRes = await fetch("/api/files/upload", { method: "POST", body: formData });
                    const uploadData = await uploadRes.json();
                    const cropImageUrl = uploadData.url || uploadData.fileUrl;
                    if (!cropImageUrl) throw new Error("上传裁剪图失败");
                    await api.regenerateAsset(projectId, "scene", scene.id, imageModel, "crop", cropDescInput || undefined, undefined, {
                      cropImageUrl,
                      cropRegion: pendingCropBlob.region,
                    });
                    setPendingCropBlob(null);
                    setCropDescInput("");
                    setGeneratingViews(true);
                    onRegenerated?.();
                  } catch (err: any) {
                    setError(err.message || "裁剪生成失败");
                  } finally {
                    setCropLoading(false);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-sm font-medium flex items-center gap-1.5"
              >
                {cropLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                生成细节
              </button>
            </div>
          </div>
        </div>
      )}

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
              const { url: annotatedUrl } = await api.uploadFile(file, `annotations/scene-${scene.id}`);
              await api.regenerateAsset(
                projectId,
                "scene",
                scene.id,
                imageModel,
                "front",
                editDesc,
                annotatedUrl,
              );
              setAnnotatingImage(null);
              setGeneratingMain(true);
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

function ViewCard({
  view,
  idx,
  wideAsset,
  scene,
  projectId,
  imageModel,
  generating,
  onLightbox,
  onRegenerated,
  onError,
}: {
  view: { label: string; url: string | null; asset?: SceneAsset; viewType?: string };
  idx: number;
  wideAsset: SceneAsset | undefined;
  scene: Scene;
  projectId: string;
  imageModel: string;
  generating: boolean;
  onLightbox: () => void;
  onRegenerated?: () => void;
  onError: (msg: string) => void;
}) {
  const [regenerating, setRegenerating] = useState(false);

  const parentLabel = view.asset?.parentAssetId ? "基于远景主图衍生" : null;

  return (
    <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
      <div className="flex items-stretch">
        {/* Thumbnail */}
        <div
          className="w-28 shrink-0 aspect-[16/10] bg-gray-50 flex items-center justify-center cursor-pointer group relative"
          onClick={() => view.url && onLightbox()}
        >
          {view.url ? (
            <>
              <img src={view.url} alt={view.label} loading="lazy" className="h-full w-full object-contain" />
              <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                <ZoomIn className="h-4 w-4 text-white opacity-0 group-hover:opacity-80 transition-opacity" />
              </div>
            </>
          ) : (
            <ImageIcon className="h-5 w-5 text-gray-200" />
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0 px-3 py-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-gray-700">{view.label}</span>
            {parentLabel && (
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-500">
                {parentLabel}
              </span>
            )}
          </div>
          <button
            disabled={regenerating || generating || !wideAsset?.imageUrl}
            onClick={async () => {
              setRegenerating(true);
              onError("");
              try {
                const viewType = view.viewType || view.label;
                const customPrompt = `${scene.description}, ${view.label} [viewType:${viewType}]`;
                await api.regenerateAsset(projectId, "scene", scene.id, imageModel, "single-view", customPrompt);
                onRegenerated?.();
              } catch (err: any) {
                onError(err.message || "重新生成失败");
              } finally {
                setRegenerating(false);
              }
            }}
            className={cn(
              "text-[10px] px-2 py-0.5 rounded border transition-colors",
              regenerating
                ? "border-gray-200 text-gray-400"
                : "border-emerald-300 text-emerald-600 hover:bg-emerald-50"
            )}
          >
            {regenerating ? <Loader2 className="h-3 w-3 animate-spin inline" /> : <RotateCcw className="h-3 w-3 inline mr-0.5" />}
            重新生成
          </button>
        </div>
      </div>
    </div>
  );
}
