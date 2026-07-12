"use client";

import { useState, useEffect, useRef } from "react";
import type { Prop, PropAsset } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { X, Upload, Sparkles, ImageIcon, Loader2, ZoomIn, RotateCcw, Wand2, Eye, PenTool } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { ImageLightbox } from "./EditAppearanceModal";
import { ReferenceImagePicker } from "../shared/ReferenceImagePicker";
import { ImageAnnotator } from "../shared/ImageAnnotator";

interface EditPropModalProps {
  prop: Prop;
  projectId: string;
  visualStyle?: string;
  onClose: () => void;
  onRegenerated?: () => void;
}

export function EditPropModal({
  prop,
  projectId,
  visualStyle = "3d-realistic",
  onClose,
  onRegenerated,
}: EditPropModalProps) {
  const [generatingMain, setGeneratingMain] = useState(false);
  const [generatingViews, setGeneratingViews] = useState(false);
  const [error, setError] = useState("");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [imageModel, setImageModel] = useState("gpt-image");
  const [customViewInput, setCustomViewInput] = useState("");
  const [annotatingImage, setAnnotatingImage] = useState<string | null>(null);
  const [exportingAnnotation, setExportingAnnotation] = useState(false);
  const generating = generatingMain || generatingViews;

  const [referenceImages, setReferenceImages] = useState<string[]>(
    prop.assets[0]?.referenceImages || []
  );
  const frontAsset = prop.assets.find((a) => a.viewType === "front") || prop.assets[0];
  const threeQuarterAsset = prop.assets.find((a) => a.viewType === "three-quarter");
  const topAsset = prop.assets.find((a) => a.viewType === "top");
  const customAssets = prop.assets.filter(
    (a) => a.viewType && !["front", "three-quarter", "top"].includes(a.viewType)
  );

  // 最终 Prompt：用户在框里看到啥，后端就用啥（verbatim 模式）。中/英两个独立 tab。
  const lastPrompt = frontAsset?.lastPrompt || null;
  const [enText, setEnText] = useState<string>(lastPrompt && /^[\x00-\x7F\s.,'"\-:;()/\[\]&!?]+$/.test(lastPrompt) ? lastPrompt : "");
  const [zhText, setZhText] = useState<string>(prop.description || "");
  const [activeLang, setActiveLang] = useState<"zh" | "en">(enText ? "en" : "zh");
  const [loadingTemplate, setLoadingTemplate] = useState(false);
  const [translating, setTranslating] = useState(false);

  // 首次打开：如果还没有保存过的英文 prompt，调 LLM 拿一份扩写好的英文模板填进 enText
  const templateLoadedRef = useRef(false);
  useEffect(() => {
    if (templateLoadedRef.current) return;
    if (enText) { templateLoadedRef.current = true; return; }
    templateLoadedRef.current = true;
    setLoadingTemplate(true);
    api.previewPrompt(projectId, zhText || prop.name, visualStyle, true, "prop")
      .then(({ prompt }) => { setEnText(prompt); })
      .catch(() => {})
      .finally(() => setLoadingTemplate(false));
  }, []);

  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetId !== prop.id) return;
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
  }, [prop.id]);

  const allViews: { label: string; url: string | null; asset?: PropAsset }[] = [
    { label: "正面", url: frontAsset?.imageUrl || null, asset: frontAsset },
    { label: "侧四分之三", url: threeQuarterAsset?.imageUrl || null, asset: threeQuarterAsset },
    { label: "俯视", url: topAsset?.imageUrl || null, asset: topAsset },
    ...customAssets.map((a) => ({ label: (a.viewType && a.viewType.length <= 10) ? a.viewType : "自定义", url: a.imageUrl || null, asset: a })),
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
              道具 - {prop.name}
            </h3>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="h-5 w-5" />
            </button>
          </div>

          {generatingMain && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-orange-50 border border-orange-200 px-3 py-2 text-xs text-orange-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在生成正面主图，可关闭弹窗，完成后自动更新...</span>
            </div>
          )}
          {generatingViews && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-orange-50 border border-orange-200 px-3 py-2 text-xs text-orange-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在生成多视角（侧面/俯视），可关闭弹窗，完成后自动更新...</span>
            </div>
          )}

          <div className="flex gap-5">
            {/* Left: Main view (front) */}
            <div className="w-64 shrink-0 flex flex-col">
              <div
                className="relative aspect-square rounded-xl bg-white border border-gray-200 flex items-center justify-center overflow-hidden cursor-pointer group"
                onClick={() => frontAsset?.imageUrl && setLightboxIdx(0)}
              >
                {frontAsset?.imageUrl ? (
                  <>
                    <img
                      src={frontAsset.imageUrl}
                      alt={prop.name}
                      loading="lazy"
                      className="h-full w-full object-contain"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100">
                      <button
                        onClick={(e) => { e.stopPropagation(); setAnnotatingImage(frontAsset.imageUrl!); }}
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
                        // 同步 description 到库（保留中文意图供后续展示），后端 verbatim 直接用 customPrompt
                        if (zhText && zhText !== prop.description) {
                          await api.updatePropDescription(projectId, prop.id, zhText);
                        }
                        await api.regenerateAsset(
                          projectId, "prop", prop.id, imageModel, "front",
                          finalPrompt, undefined, { useCustomPromptVerbatim: true },
                        );
                        onRegenerated?.();
                      } catch (err: any) {
                        setError(err.message || "生成失败");
                        setGeneratingMain(false);
                      }
                    }}
                    className="flex items-center gap-1 hover:text-orange-600 transition-colors disabled:opacity-50"
                  >
                    {generatingMain ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                    <span>{frontAsset?.imageUrl ? "重新生成" : "生成正面图"}</span>
                    <span className="text-amber-500">| ⚡40</span>
                  </button>
                  <button className="flex items-center gap-1 hover:text-orange-600 transition-colors">
                    <Upload className="h-3.5 w-3.5" />
                    <span>替换图片</span>
                  </button>
                </div>
              </div>

              {/* Reference images */}
              <div className="mt-4">
                <ReferenceImagePicker
                  images={referenceImages}
                  onChange={(imgs) => {
                    setReferenceImages(imgs);
                    if (frontAsset) {
                      api.updatePropAssetReferenceImages(projectId, frontAsset.id, imgs).catch(() => {});
                    }
                  }}
                  projectId={projectId}
                  uploadFolder={`props/${prop.id}/ref`}
                />
              </div>
            </div>

            {/* Right: Description + model + multi views */}
            <div className="flex-1 min-w-0">
              {/* Final Prompt: 你看到啥就生成啥（verbatim 模式）。中/英两个独立 tab。 */}
              <div className="mb-4">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-gray-700">最终 Prompt</label>
                  <div className="flex items-center gap-2">
                    <div className="flex rounded-md border border-gray-200 bg-gray-50 p-0.5">
                      <button
                        onClick={() => setActiveLang("zh")}
                        className={cn(
                          "px-2 py-0.5 text-[11px] rounded transition-colors",
                          activeLang === "zh" ? "bg-white text-orange-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >中文意图</button>
                      <button
                        onClick={() => setActiveLang("en")}
                        className={cn(
                          "px-2 py-0.5 text-[11px] rounded transition-colors",
                          activeLang === "en" ? "bg-white text-orange-700 shadow-sm" : "text-gray-500 hover:text-gray-700"
                        )}
                      >英文 Prompt</button>
                    </div>
                    {activeLang === "en" && (
                      <button
                        disabled={loadingTemplate || translating}
                        onClick={async () => {
                          setLoadingTemplate(true);
                          setError("");
                          try {
                            const { prompt } = await api.previewPrompt(projectId, zhText || prop.name, visualStyle, true, "prop");
                            setEnText(prompt);
                          } catch (err: any) {
                            setError(err.message || "重新生成模板失败");
                          } finally {
                            setLoadingTemplate(false);
                          }
                        }}
                        className="text-[11px] text-orange-500 hover:text-orange-700 disabled:opacity-50 flex items-center gap-1"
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
                        className="text-[11px] text-orange-500 hover:text-orange-700 disabled:opacity-50 flex items-center gap-1"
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
                            const r = await api.restorePropDescription(projectId, prop.id);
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
                    placeholder="用中文写你想要的画面意图，例如：兽皮，与参考图保持一致..."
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
                  <span>
                    {activeLang === "en"
                      ? "提交时直接发给图像模型，后端不再二次扩写"
                      : "提交时会自动翻译成英文（如果你切到右侧已编辑过英文，则用英文）"}
                  </span>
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
                          ? "border-orange-400 bg-orange-50 text-orange-700"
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
                  <span className="text-[10px] text-gray-400">基于正面主图生成</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {allViews.slice(1).map((view, idx) => (
                    <div
                      key={view.label}
                      className={cn(
                        "relative rounded-lg border border-gray-200 bg-white overflow-hidden cursor-pointer group",
                        view.url ? "hover:border-orange-300" : ""
                      )}
                      onClick={() => view.url && setLightboxIdx(idx + 1)}
                    >
                      <div className="aspect-square flex items-center justify-center">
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
                      <div className="px-1.5 py-1 border-t border-gray-100 text-center">
                        <span className="text-[10px] text-gray-500">{view.label}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Custom view input */}
              <div className="mb-4 flex items-center gap-2">
                <input
                  type="text"
                  value={customViewInput}
                  onChange={(e) => setCustomViewInput(e.target.value)}
                  placeholder="输入自定义视角，如: 正视图、背面、底部..."
                  className="flex-1 rounded-lg border border-gray-200 bg-gray-50 px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-orange-200 focus:border-orange-300"
                />
                <Button
                  size="sm"
                  variant="outline"
                  className="rounded-lg text-[11px] px-3 py-1.5 border-orange-300 text-orange-600 hover:bg-orange-50"
                  disabled={!customViewInput.trim() || !frontAsset?.imageUrl || generating}
                  onClick={async () => {
                    const viewName = customViewInput.trim();
                    if (!viewName || !frontAsset?.imageUrl) return;
                    setGeneratingViews(true);
                    setError("");
                    try {
                      await api.regenerateAsset(projectId, "prop", prop.id, imageModel, "custom", viewName);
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

              {/* Generate multi views button */}
              <div className="relative">
                <Button
                  size="sm"
                  className="w-full rounded-full bg-gradient-to-r from-orange-500 to-amber-600 text-sm"
                  disabled={generatingViews || !frontAsset?.imageUrl}
                  onClick={async () => {
                    setGeneratingViews(true);
                    setError("");
                    try {
                      if (zhText && zhText !== prop.description) {
                        await api.updatePropDescription(projectId, prop.id, zhText);
                      }
                      // 多视角是基于 front 主图做 image-to-image，prompt 由后端按视角拼装。
                      await api.regenerateAsset(projectId, "prop", prop.id, imageModel, "three-views");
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
                    : (!frontAsset?.imageUrl
                      ? "请先生成正面主图"
                      : (threeQuarterAsset?.imageUrl ? "重新生成多视角" : "生成多视角")
                    )} | ⚡120
                </Button>
                {!frontAsset?.imageUrl && (
                  <p className="mt-1 text-[10px] text-gray-400 text-center">需要先在左侧生成正面主图</p>
                )}
              </div>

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
              const { url: annotatedUrl } = await api.uploadFile(file, `annotations/prop-${prop.id}`);
              await api.regenerateAsset(
                projectId,
                "prop",
                prop.id,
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
