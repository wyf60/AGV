"use client";

import { useState, useEffect, useMemo } from "react";
import type { SceneAsset } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { X, Sparkles, Loader2, ImageIcon, Globe, Mountain } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { ReferenceImagePicker } from "../shared/ReferenceImagePicker";
import { ImageLightbox } from "./EditAppearanceModal";

interface EditSceneViewModalProps {
  projectId: string;
  sceneId: string;
  sceneName: string;
  sceneDescription: string;
  visualStyle?: string;
  /** 视图类型：'bird-eye' | 'panorama-720' | 'medium' | 'closeup' | 'distant' | 自定义字符串 */
  viewType: string;
  /** 视图中文标签（例: 鸟瞰图 / 全景图 / 中景）— 用于标题 */
  viewLabel: string;
  /** 当前已生成的资产（如有）— 用于回填 prompt 与缩略图 */
  asset: SceneAsset | null;
  /** 鸟瞰主图（多视角和全景的参考来源）— 用于可视化"基于鸟瞰" */
  birdEyeAsset: SceneAsset | null;
  /** 是否本身就是鸟瞰图（这种情况下不展示"参考鸟瞰") */
  isBirdEye?: boolean;
  onClose: () => void;
  onRegenerated?: () => void;
}

const IMAGE_MODELS = [
  { id: "gpt-image", label: "GPT Image", desc: "质量最高" },
  { id: "doubao-seedream-4.5", label: "豆包", desc: "速度快" },
  { id: "gemini", label: "Gemini", desc: "均衡" },
  { id: "midjourney", label: "Midjourney", desc: "风格锁定" },
];

// 全景图固有规范，与后端 PANORAMA_SPEC 保持一致
// 关键术语必须严格使用 equirectangular projection / 360-degree / 2:1 aspect ratio
const PANORAMA_SPEC = `基于参考图生成 360° 等距柱状投影（equirectangular projection）全景图，2:1 画幅（aspect ratio 2:1）。要求：左右边缘必须无缝衔接（seamless），放入 360° 全景查看器中能正确环绕浏览（wraps correctly when viewed in 360 panorama VR viewer）；光影色调与参考图完全统一，视角连续自然，无鱼眼畸变，无违和边缘，8K 细节，整体协调。`;

export function EditSceneViewModal({
  projectId,
  sceneId,
  sceneName,
  sceneDescription,
  visualStyle = "3d-realistic",
  viewType,
  viewLabel,
  asset,
  birdEyeAsset,
  isBirdEye = false,
  onClose,
  onRegenerated,
}: EditSceneViewModalProps) {
  const isPanorama = viewType === "panorama-720" || viewType === "panoramic";

  // 计算 prompt 初值：
  // - 优先用 asset.description（之前编辑过则保留）
  // - 全景图是 img2img，参考图已含场景信息，初值只用 PANORAMA_SPEC，不拼场景描述
  // - 其它视角默认用场景描述
  const initialPrompt = useMemo(() => {
    if (asset?.description) return asset.description;
    if (isPanorama) return PANORAMA_SPEC;
    return sceneDescription || "";
  }, [asset?.description, sceneDescription, isPanorama]);

  const [zhText, setZhText] = useState<string>(initialPrompt);
  const [imageModel, setImageModel] = useState("gpt-image");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [referenceImages, setReferenceImages] = useState<string[]>(asset?.referenceImages || []);

  // 监听生成完成
  useEffect(() => {
    const unsub = onAssetUpdate((event: AssetUpdateEvent) => {
      if (event.assetType !== "scene" || event.assetId !== sceneId) return;
      if (event.status === "completed") {
        setGenerating(false);
        setError("");
        onRegenerated?.();
      } else if (event.status === "failed") {
        setGenerating(false);
        setError(event.errorMessage || "生成失败，请稍后重试");
      }
    });
    return unsub;
  }, [sceneId, onRegenerated]);

  const handleGenerate = async () => {
    setError("");
    const finalPrompt = zhText.trim();
    if (!finalPrompt) {
      setError("描述不能为空");
      return;
    }
    setGenerating(true);
    try {
      // 鸟瞰图走 'front' 模式（重新生成主图）；其他视角走 'single-view' 通过 [viewType:xxx] 路由
      // verbatim:true → 后端直接用中文 prompt 送生图模型（GPT/豆包/Gemini 都支持中文），不再翻译
      if (isBirdEye) {
        await api.regenerateAsset(
          projectId,
          "scene",
          sceneId,
          imageModel,
          "front",
          finalPrompt,
          undefined,
          { useCustomPromptVerbatim: true },
        );
      } else {
        const customPrompt = `[viewType:${viewType}] ${finalPrompt}`;
        await api.regenerateAsset(
          projectId,
          "scene",
          sceneId,
          imageModel,
          "single-view",
          customPrompt,
          undefined,
          { useCustomPromptVerbatim: true },
        );
      }
    } catch (err: any) {
      setError(err?.message || "生成失败");
      setGenerating(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
        <div
          className="relative w-full max-w-4xl max-h-[90vh] rounded-2xl bg-white shadow-2xl flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
            <div className="flex items-center gap-2">
              {isPanorama ? (
                <Globe className="h-4 w-4 text-blue-500" />
              ) : isBirdEye ? (
                <Mountain className="h-4 w-4 text-blue-500" />
              ) : (
                <ImageIcon className="h-4 w-4 text-blue-500" />
              )}
              <h3 className="text-base font-bold text-gray-800">
                编辑视角 · {sceneName} - {viewLabel}
              </h3>
            </div>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 状态条 */}
          {generating && (
            <div className="mx-6 mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>正在生成{viewLabel}，可关闭弹窗，完成后自动更新…</span>
            </div>
          )}
          {error && (
            <div className="mx-6 mt-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* 左：当前图 + 参考鸟瞰 */}
            <div className="space-y-4">
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                  当前生成
                </label>
                <div
                  className="relative aspect-[16/10] rounded-xl bg-gray-50 border border-gray-200 overflow-hidden cursor-zoom-in"
                  onClick={() => asset?.imageUrl && setLightboxOpen(true)}
                >
                  {asset?.imageUrl ? (
                    <img
                      src={asset.imageUrl}
                      alt={viewLabel}
                      className="absolute inset-0 h-full w-full object-contain"
                    />
                  ) : (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-400">
                      <ImageIcon className="h-10 w-10 mb-1.5" />
                      <span className="text-xs">尚未生成</span>
                    </div>
                  )}
                </div>
              </div>

              {!isBirdEye && birdEyeAsset?.imageUrl && (
                <div>
                  <label className="text-xs font-semibold text-gray-700 mb-1.5 block flex items-center gap-1.5">
                    <Mountain className="h-3 w-3 text-blue-500" />
                    参考主图
                  </label>
                  <div className="relative aspect-[16/10] rounded-xl bg-gray-50 border border-blue-200 overflow-hidden">
                    <img
                      src={birdEyeAsset.imageUrl}
                      alt="场景主图参考"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                    <div className="absolute bottom-1.5 left-1.5 bg-black/60 text-white text-[10px] px-2 py-0.5 rounded-full">
                      生成时自动使用此图作 img2img 参考
                    </div>
                  </div>
                </div>
              )}

              {!isBirdEye && !birdEyeAsset?.imageUrl && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-700">
                  ⚠️ 当前场景尚无主图，建议先生成场景主图作为风格参考
                </div>
              )}

              {/* 参考图额外补充 */}
              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                  额外参考图（可选）
                </label>
                <ReferenceImagePicker
                  images={referenceImages}
                  onChange={(imgs) => {
                    setReferenceImages(imgs);
                    if (asset?.id) {
                      api.updateSceneAssetReferenceImages(projectId, asset.id, imgs).catch(() => {});
                    }
                  }}
                  projectId={projectId}
                  uploadFolder={`scenes/${sceneId}/${viewType}/ref`}
                />
              </div>
            </div>

            {/* 右：Prompt 编辑 */}
            <div className="space-y-3 flex flex-col">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-gray-700">
                    Prompt 描述
                  </label>
                  {isPanorama && (
                    <button
                      onClick={() => setZhText(PANORAMA_SPEC)}
                      className="text-[10px] text-blue-500 hover:text-blue-700"
                      title="重置为全景图固有规范（img2img 模式不需要场景描述）"
                    >
                      ↻ 套用全景规范模板
                    </button>
                  )}
                </div>
                <Textarea
                  value={zhText}
                  onChange={(e) => setZhText(e.target.value)}
                  placeholder="用中文描述你想要的画面..."
                  className="min-h-[200px] text-xs resize-y rounded-lg"
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  提交时直接以此描述送入生图模型，所见即所得
                </p>
              </div>

              <div>
                <label className="text-xs font-semibold text-gray-700 mb-1.5 block">
                  生图模型
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {IMAGE_MODELS.map((m) => (
                    <button
                      key={m.id}
                      onClick={() => setImageModel(m.id)}
                      className={cn(
                        "rounded-lg border px-2 py-1.5 text-left transition-colors",
                        imageModel === m.id
                          ? "border-blue-400 bg-blue-50"
                          : "border-gray-200 hover:border-blue-200",
                      )}
                    >
                      <p
                        className={cn(
                          "text-xs font-semibold",
                          imageModel === m.id ? "text-blue-700" : "text-gray-700",
                        )}
                      >
                        {m.label}
                      </p>
                      <p className="text-[10px] text-gray-400">{m.desc}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-gray-100 shrink-0">
            <Button variant="outline" onClick={onClose} className="rounded-full px-6">
              取消
            </Button>
            <Button
              onClick={handleGenerate}
              disabled={generating}
              className="rounded-full bg-gradient-to-r from-blue-500 to-indigo-600 px-6 hover:opacity-90"
            >
              {generating ? (
                <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="mr-1 h-3.5 w-3.5" />
              )}
              {asset?.imageUrl ? "重新生成" : "生成"}
              <span className="ml-1 opacity-80">⚡20</span>
            </Button>
          </div>
        </div>
      </div>

      {lightboxOpen && asset?.imageUrl && (
        <ImageLightbox
          images={[{ url: asset.imageUrl, label: viewLabel }]}
          initialIndex={0}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </>
  );
}
