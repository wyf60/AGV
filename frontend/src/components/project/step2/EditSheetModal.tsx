"use client";

import { useState, useEffect } from "react";
import type { CharacterAppearance } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { X, Sparkles, Loader2, ZoomIn, PenTool, ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { onAssetUpdate, type AssetUpdateEvent } from "@/lib/socket";
import { ImageAnnotator } from "../shared/ImageAnnotator";

const SHEET_TEMPLATE = `五视图（正面、左侧、背面、右侧、3/4角度）
8个表情（开心、愤怒、悲伤、惊讶、害羞、坚定、哭泣、中性）
4-6套动作姿态展示角色性格
配饰服饰详细拆分标注`;

interface EditSheetModalProps {
  appearance: CharacterAppearance;
  characterName: string;
  projectId: string;
  onClose: () => void;
  onRegenerated?: () => void;
}

export function EditSheetModal({
  appearance,
  characterName,
  projectId,
  onClose,
  onRegenerated,
}: EditSheetModalProps) {
  const [sheetDesc, setSheetDesc] = useState(
    appearance.sheetDescription || SHEET_TEMPLATE
  );
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [sheetUrl, setSheetUrl] = useState(appearance.characterSheetUrl || null);
  const [lightbox, setLightbox] = useState(false);
  const [annotatingImage, setAnnotatingImage] = useState<string | null>(null);
  const [exportingAnnotation, setExportingAnnotation] = useState(false);

  useEffect(() => {
    const unsub = onAssetUpdate((evt: AssetUpdateEvent) => {
      if (evt.assetId === appearance.id && evt.status === "completed") {
        setGenerating(false);
        if (evt.characterSheetUrl) {
          setSheetUrl(evt.characterSheetUrl);
        }
      }
      if (evt.assetId === appearance.id && evt.status === "failed") {
        setGenerating(false);
        setError(evt.errorMessage || "设定稿生成失败");
      }
    });
    return unsub;
  }, [appearance.id]);

  async function handleGenerate() {
    if (!appearance.imageUrl) {
      setError("请先生成基础形象正视图");
      return;
    }
    setGenerating(true);
    setError("");
    try {
      await api.updateSheetDescription(projectId, appearance.id, sheetDesc);
      await api.regenerateAsset(
        projectId,
        "character-appearance",
        appearance.id,
        "gpt-image",
        "three-views",
      );
      onRegenerated?.();
    } catch (err: any) {
      setError(err.message || "提交失败");
      setGenerating(false);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
        <div className="relative w-full max-w-4xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden flex flex-col">
          {/* Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
            <div>
              <h2 className="text-lg font-bold text-gray-800">
                {characterName} · {appearance.name} · 设定稿
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">编辑设定稿描述后生成角色设定图</p>
            </div>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-gray-100 transition-colors">
              <X className="h-5 w-5 text-gray-500" />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Left: Preview */}
              <div>
                <h3 className="text-sm font-semibold text-gray-700 mb-3">设定稿预览</h3>
                {sheetUrl ? (
                  <div className="group relative rounded-xl border border-gray-200 overflow-hidden">
                    <img
                      src={sheetUrl}
                      alt="设定稿"
                      className="w-full object-contain cursor-pointer"
                      onClick={() => setLightbox(true)}
                    />
                    <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity bg-black/20">
                      <button
                        onClick={() => setLightbox(true)}
                        className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
                      >
                        <ZoomIn className="inline mr-1 h-3 w-3" />
                        查看大图
                      </button>
                      <button
                        onClick={() => setAnnotatingImage(sheetUrl!)}
                        className="rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm hover:bg-gray-50"
                      >
                        <PenTool className="inline mr-1 h-3 w-3" />
                        标注修改
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center h-48 rounded-xl border-2 border-dashed border-gray-200 bg-gray-50">
                    <ImageIcon className="h-10 w-10 text-gray-300 mb-2" />
                    <span className="text-sm text-gray-400">
                      {generating ? "正在生成..." : "尚未生成设定稿"}
                    </span>
                    {!appearance.imageUrl && (
                      <span className="text-xs text-orange-400 mt-1">需先生成基础形象正视图</span>
                    )}
                  </div>
                )}

                {generating && (
                  <div className="mt-3 flex items-center gap-2 text-sm text-indigo-600">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>设定稿生成中，请稍候...</span>
                  </div>
                )}
              </div>

              {/* Right: Description + Generate */}
              <div>
                <h3 className="text-sm font-semibold text-gray-700 mb-3">设定稿描述</h3>
                <p className="text-xs text-gray-400 mb-2">
                  描述设定稿需要包含的内容，AI 将根据基础形象和此描述生成
                </p>
                <Textarea
                  value={sheetDesc}
                  onChange={(e) => setSheetDesc(e.target.value)}
                  rows={8}
                  className="w-full text-sm resize-none"
                  placeholder="输入设定稿描述..."
                />

                <div className="mt-2 flex flex-wrap gap-1.5">
                  {["五视图", "8个表情", "4-6套动作", "配饰拆分", "武器分解", "Q版形象"].map((tag) => (
                    <button
                      key={tag}
                      onClick={() => {
                        if (!sheetDesc.includes(tag)) {
                          setSheetDesc((prev) => prev ? `${prev}\n${tag}` : tag);
                        }
                      }}
                      className={cn(
                        "px-2 py-0.5 text-[10px] rounded-full border transition-colors",
                        sheetDesc.includes(tag)
                          ? "bg-indigo-50 border-indigo-200 text-indigo-600"
                          : "bg-gray-50 border-gray-200 text-gray-500 hover:border-indigo-300"
                      )}
                    >
                      + {tag}
                    </button>
                  ))}
                </div>

                {error && (
                  <p className="mt-3 text-sm text-red-500">{error}</p>
                )}

                <Button
                  className="w-full mt-4 rounded-full bg-gradient-to-r from-indigo-500 to-purple-600"
                  disabled={generating || !appearance.imageUrl || !sheetDesc.trim()}
                  onClick={handleGenerate}
                >
                  {generating ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="mr-2 h-4 w-4" />
                  )}
                  {generating
                    ? "生成中..."
                    : sheetUrl
                      ? "重新生成设定稿"
                      : "生成设定稿"
                  }
                </Button>

                {!appearance.imageUrl && (
                  <p className="mt-2 text-xs text-center text-orange-400">
                    需先在形象卡片中生成基础正视图
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Lightbox */}
      {lightbox && sheetUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setLightbox(false)}
        >
          <img src={sheetUrl} alt="设定稿大图" className="max-w-[95vw] max-h-[95vh] object-contain rounded-lg shadow-2xl" />
        </div>
      )}

      {/* ImageAnnotator */}
      {annotatingImage && (
        <ImageAnnotator
          imageUrl={annotatingImage}
          exporting={exportingAnnotation}
          initialDescription={sheetDesc}
          onCancel={() => setAnnotatingImage(null)}
          onSubmit={async (blob, editDesc) => {
            setExportingAnnotation(true);
            try {
              const file = new File([blob], "annotated-sheet.png", { type: "image/png" });
              const { url: annotatedUrl } = await api.uploadFile(file, `annotations/${appearance.id}`);
              await api.updateSheetDescription(projectId, appearance.id, editDesc);
              await api.regenerateAsset(
                projectId,
                "character-appearance",
                appearance.id,
                "gpt-image",
                "edit-sheet",
                editDesc,
                annotatedUrl,
              );
              setAnnotatingImage(null);
              setGenerating(true);
              setSheetDesc(editDesc);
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
