"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Check, Plus, X, Palette, Sparkles, Loader2, Upload, Trash2, Image as ImageIcon, Blend } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";

export interface VisualStyle {
  id: string;
  name: string;
  color: string;
  preview?: string;
  isCustom?: boolean;
  description?: string;
}

export const PRESET_STYLES: VisualStyle[] = [
  {
    id: "realistic",
    name: "真人实拍",
    color: "from-amber-600 to-orange-700",
    preview: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&h=280&fit=crop",
  },
  {
    id: "anime-2d",
    name: "2D动漫",
    color: "from-pink-400 to-rose-500",
    preview: "https://images.unsplash.com/photo-1578632767115-351597cf2477?w=200&h=280&fit=crop",
  },
  {
    id: "3d-beautiful",
    name: "3D欧美",
    color: "from-cyan-400 to-blue-500",
    preview: "https://images.unsplash.com/photo-1618336753974-aae8e04506aa?w=200&h=280&fit=crop",
  },
  {
    id: "3d-fantasy",
    name: "3D玄幻",
    color: "from-purple-500 to-indigo-600",
    preview: "https://images.unsplash.com/photo-1578662996442-48f60103fc96?w=200&h=280&fit=crop",
  },
  {
    id: "cyberpunk",
    name: "赛博朋克",
    color: "from-violet-500 to-fuchsia-600",
    preview: "https://images.unsplash.com/photo-1550745165-9bc0b252726f?w=200&h=280&fit=crop",
  },
];

interface VisualStylePickerProps {
  selected: VisualStyle;
  onSelect: (style: VisualStyle) => void;
  onClose: () => void;
}

export function VisualStylePicker({ selected, onSelect, onClose }: VisualStylePickerProps) {
  const [userStyles, setUserStyles] = useState<VisualStyle[]>([]);
  const [loadingStyles, setLoadingStyles] = useState(true);
  const [showCustomInput, setShowCustomInput] = useState(false);

  // Custom style creation state
  const [createMode, setCreateMode] = useState<'image' | 'manual'>('image');
  const [analysisMode, setAnalysisMode] = useState<'semantic' | 'img2prompt' | 'gemini-reverse' | 'gemini-direct' | 'mj-describe'>('gemini-reverse');
  const [refImages, setRefImages] = useState<string[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<{
    name: string;
    description: string;
    styleGuide: Record<string, any>;
    thumbnailUrl: string;
  } | null>(null);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedStyleId, setSavedStyleId] = useState<string | null>(null);
  const [generatingAnchor, setGeneratingAnchor] = useState(false);
  const [anchorUrl, setAnchorUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.getCustomStyles()
      .then((styles) => {
        setUserStyles(
          styles.map((s: any) => ({
            id: s.id,
            name: s.name,
            color: "from-gray-400 to-gray-600",
            preview: s.thumbnailUrl,
            isCustom: true,
            description: s.description,
          }))
        );
      })
      .catch(() => {})
      .finally(() => setLoadingStyles(false));
  }, []);

  const allStyles = [...PRESET_STYLES, ...userStyles];

  const uploadFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const maxCount = 10;
    const toUpload = files.slice(0, maxCount - refImages.length);
    if (toUpload.length === 0) return;

    setUploading(true);
    try {
      const results = await Promise.all(
        toUpload.map((f) => api.uploadFile(f, "visual-style-ref"))
      );
      const urls = results.map((r) => r.url).filter(Boolean);
      setRefImages((prev) => [...prev, ...urls].slice(0, maxCount));
    } catch (err) {
      console.error("上传失败:", err);
    } finally {
      setUploading(false);
    }
  }, [refImages.length]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).filter((f) => f.type.startsWith("image/"));
    uploadFiles(files);
    e.target.value = "";
  };

  const handlePaste = useCallback((e: ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imageFiles: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      uploadFiles(imageFiles);
    }
  }, [uploadFiles]);

  useEffect(() => {
    if (!showCustomInput) return;
    const container = dropRef.current;
    if (container) {
      container.addEventListener("paste", handlePaste as any);
      return () => container.removeEventListener("paste", handlePaste as any);
    }
  }, [showCustomInput, handlePaste]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
    uploadFiles(files);
  };

  const removeImage = (idx: number) => {
    setRefImages((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleDragStart = (idx: number) => {
    setDragIdx(idx);
  };
  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dragIdx === null || dragIdx === idx) return;
    setDragOverIdx(idx);
  };
  const handleDragEnd = () => {
    if (dragIdx !== null && dragOverIdx !== null && dragIdx !== dragOverIdx) {
      setRefImages((prev) => {
        const arr = [...prev];
        const [moved] = arr.splice(dragIdx, 1);
        arr.splice(dragOverIdx, 0, moved);
        return arr;
      });
    }
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const handleAnalyze = async () => {
    if (refImages.length === 0) return;
    setAnalyzing(true);
    setAnalysisResult(null);
    try {
      const result = await api.analyzeVisualStyle(refImages, analysisMode);
      setAnalysisResult(result);
      setEditName(result.name);
      setEditDesc(result.description);
    } catch (err: any) {
      alert(err.message || "AI 分析失败，请重试");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSave = async () => {
    if (!editName.trim()) return;
    if (createMode === 'image' && !analysisResult) return;
    setSaving(true);
    try {
      const thumbUrl = analysisResult?.thumbnailUrl || '';
      const guide = analysisResult?.styleGuide
        ? { ...analysisResult.styleGuide, userDescription: editDesc.trim() }
        : { userDescription: editDesc.trim(), palette: [], lightingLanguage: '', materialPreference: '', eraConstraints: [], cameraStyle: '', referenceKeywords: [], tone: '' };
      const saved = await api.saveCustomStyle({
        name: editName.trim(),
        description: editDesc.trim(),
        thumbnailUrl: thumbUrl,
        referenceImageUrls: refImages,
        styleGuide: guide,
      });
      const newStyle: VisualStyle = {
        id: saved.id,
        name: editName.trim(),
        color: "from-gray-400 to-gray-600",
        preview: thumbUrl || undefined,
        isCustom: true,
        description: editDesc.trim(),
      };
      setUserStyles((prev) => [newStyle, ...prev]);
      onSelect(newStyle);
      if (createMode === 'image' && refImages.length >= 2) {
        setSavedStyleId(saved.id);
      } else {
        resetCustomForm();
      }
    } catch (err: any) {
      alert(err.message || "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustom = async (styleId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("确定删除该自定义风格？")) return;
    try {
      await api.deleteCustomStyle(styleId);
      setUserStyles((prev) => prev.filter((s) => s.id !== styleId));
    } catch {}
  };

  const handleGenerateAnchor = async () => {
    if (!savedStyleId) return;
    setGeneratingAnchor(true);
    try {
      const result = await api.generateAnchorImage(savedStyleId);
      setAnchorUrl(result.anchorImageUrl);
    } catch (err: any) {
      alert(err.message || "锚图生成失败，请重试");
    } finally {
      setGeneratingAnchor(false);
    }
  };

  const resetCustomForm = () => {
    setShowCustomInput(false);
    setCreateMode('image');
    setRefImages([]);
    setAnalysisResult(null);
    setEditName("");
    setEditDesc("");
    setSavedStyleId(null);
    setGeneratingAnchor(false);
    setAnchorUrl(null);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" />

      <div
        className="relative w-full max-w-lg max-h-[90vh] rounded-2xl bg-white p-6 shadow-2xl overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <Palette className="h-5 w-5 text-indigo-500" />
            <h3 className="text-lg font-semibold">选择视觉风格</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
          {allStyles.map((style) => (
            <div
              key={style.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(style)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onSelect(style); }}
              className={cn(
                "group relative flex flex-col items-center gap-2 rounded-xl p-2 transition-all cursor-pointer",
                selected.id === style.id
                  ? "bg-indigo-50 ring-2 ring-indigo-500"
                  : "hover:bg-gray-50 border border-transparent hover:border-gray-200"
              )}
            >
              <div className="relative h-24 w-full overflow-hidden rounded-lg">
                {style.preview ? (
                  <img
                    src={style.preview}
                    alt={style.name}
                    className="h-full w-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).style.display = "none";
                      (e.target as HTMLImageElement).nextElementSibling?.classList.remove("hidden");
                    }}
                  />
                ) : null}
                <div
                  className={cn(
                    "absolute inset-0 bg-gradient-to-br flex items-center justify-center",
                    style.color,
                    style.preview ? "hidden" : ""
                  )}
                >
                  <span className="text-2xl text-white/80">{style.name.charAt(0)}</span>
                </div>

                {selected.id === style.id && (
                  <div className="absolute top-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-indigo-500">
                    <Check className="h-3 w-3 text-white" />
                  </div>
                )}

                {style.isCustom && (
                  <button
                    onClick={(e) => handleDeleteCustom(style.id, e)}
                    className="absolute top-1 left-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <Trash2 className="h-2.5 w-2.5 text-white" />
                  </button>
                )}
              </div>

              <span className="text-xs font-medium text-gray-700">{style.name}</span>
            </div>
          ))}

          {/* 创建自定义风格 */}
          <button
            onClick={() => setShowCustomInput(true)}
            className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-gray-200 p-2 transition-all hover:border-indigo-300 hover:bg-indigo-50/30"
          >
            <div className="flex h-24 w-full items-center justify-center rounded-lg bg-gray-50">
              <Plus className="h-6 w-6 text-gray-400" />
            </div>
            <span className="text-xs font-medium text-gray-500">创建自定义风格</span>
          </button>
        </div>

        {/* 自定义风格创建面板 */}
        {showCustomInput && (
          <div
            ref={dropRef}
            tabIndex={0}
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            className="mt-4 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4 outline-none focus:ring-2 focus:ring-indigo-200"
          >
            <p className="mb-3 text-sm font-medium text-gray-700">创建自定义风格</p>

            {/* 创建模式 Tab */}
            <div className="flex items-center gap-1 mb-3 rounded-lg bg-gray-100 p-0.5">
              <button
                type="button"
                onClick={() => setCreateMode('image')}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                  createMode === 'image'
                    ? "bg-white text-indigo-600 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                )}
              >
                <span className="flex items-center justify-center gap-1">
                  <ImageIcon className="h-3 w-3" />
                  图片训练
                </span>
              </button>
              <button
                type="button"
                onClick={() => setCreateMode('manual')}
                className={cn(
                  "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-all",
                  createMode === 'manual'
                    ? "bg-white text-indigo-600 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                )}
              >
                <span className="flex items-center justify-center gap-1">
                  <Palette className="h-3 w-3" />
                  手动创建
                </span>
              </button>
            </div>

            {/* 手动创建表单 */}
            {createMode === 'manual' && (
              <div className="space-y-3">
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="风格名称（必填）"
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200"
                />
                <textarea
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="风格描述词（用于指导 AI 生图的 prompt，如：三维赛璐璐渲染，轮廓线，高饱和度，扁平化阴影...）"
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200 resize-none"
                  rows={4}
                />
                <div className="flex justify-end gap-2">
                  <button
                    onClick={resetCustomForm}
                    className="rounded-lg px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={!editName.trim() || saving}
                    className="rounded-lg bg-indigo-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-600 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    保存到风格库
                  </button>
                </div>
              </div>
            )}

            {/* 图片训练流程 */}
            {createMode === 'image' && <>
            {/* 参考图上传区 */}
            <div className="mb-3">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-gray-600">上传参考图片</label>
                <span className="text-[10px] text-gray-400">{refImages.length}/10 · 支持粘贴/拖拽</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {refImages.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    draggable
                    onDragStart={() => handleDragStart(idx)}
                    onDragOver={(e) => handleDragOver(e, idx)}
                    onDragEnd={handleDragEnd}
                    className={cn(
                      "relative h-14 w-14 rounded-lg overflow-hidden group border cursor-grab active:cursor-grabbing transition-all",
                      dragIdx === idx ? "opacity-40 scale-90" : "",
                      dragOverIdx === idx ? "border-indigo-500 ring-2 ring-indigo-300" : "border-gray-200",
                    )}
                  >
                    <img src={url} alt="" className="h-full w-full object-cover pointer-events-none" />
                    {idx === 0 && (
                      <span className="absolute top-0 left-0 bg-indigo-500 text-white text-[7px] px-1 rounded-br">封面</span>
                    )}
                    <button
                      onClick={() => removeImage(idx)}
                      className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X className="h-3.5 w-3.5 text-white" />
                    </button>
                  </div>
                ))}
                {refImages.length < 10 && !uploading && (
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="h-14 w-14 rounded-lg border-2 border-dashed border-gray-300 flex flex-col items-center justify-center text-gray-400 hover:border-indigo-300 hover:text-indigo-500 transition-colors"
                  >
                    <Upload className="h-4 w-4" />
                    <span className="text-[8px] mt-0.5">添加</span>
                  </button>
                )}
                {uploading && (
                  <div className="h-14 w-14 rounded-lg border-2 border-dashed border-indigo-300 flex items-center justify-center">
                    <Loader2 className="h-4 w-4 text-indigo-500 animate-spin" />
                  </div>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={handleFileChange}
              />
            </div>

            {/* 分析模式切换 */}
            {!analysisResult && refImages.length > 0 && (
              <div className="mb-3 space-y-1">
                <div className="flex items-center gap-1 rounded-lg bg-gray-100 p-0.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setAnalysisMode('mj-describe')}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all min-w-[70px]",
                      analysisMode === 'mj-describe'
                        ? "bg-white text-blue-600 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    <span className="flex items-center justify-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      MJ反推
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalysisMode('gemini-reverse')}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all min-w-[70px]",
                      analysisMode === 'gemini-reverse'
                        ? "bg-white text-emerald-600 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    <span className="flex items-center justify-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      Gemini+汇总
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalysisMode('gemini-direct')}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all min-w-[70px]",
                      analysisMode === 'gemini-direct'
                        ? "bg-white text-teal-600 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    <span className="flex items-center justify-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      Gemini直出
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalysisMode('img2prompt')}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all min-w-[70px]",
                      analysisMode === 'img2prompt'
                        ? "bg-white text-purple-600 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    <span className="flex items-center justify-center gap-1">
                      <Sparkles className="h-3 w-3" />
                      GPT反推
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAnalysisMode('semantic')}
                    className={cn(
                      "flex-1 rounded-md px-2 py-1.5 text-xs font-medium transition-all min-w-[70px]",
                      analysisMode === 'semantic'
                        ? "bg-white text-indigo-600 shadow-sm"
                        : "text-gray-500 hover:text-gray-700"
                    )}
                  >
                    <span className="flex items-center justify-center gap-1">
                      <Palette className="h-3 w-3" />
                      语义分析
                    </span>
                  </button>
                </div>
                <p className="text-[10px] text-gray-400 pl-1">
                  {analysisMode === 'mj-describe' && 'Midjourney Describe 反推 → GPT-5.5汇总（MJ生图最佳搭配）'}
                  {analysisMode === 'gemini-reverse' && 'Gemini反推每张图 → GPT-5.5汇总提炼（推荐，最精准）'}
                  {analysisMode === 'gemini-direct' && 'Gemini直接反推，不经汇总（最快，原始英文prompt）'}
                  {analysisMode === 'img2prompt' && 'GPT-5.4 Vision 直接看图反推（中文输出）'}
                  {analysisMode === 'semantic' && 'GPT-5.4 Vision 语义分析共同特征'}
                </p>
              </div>
            )}

            {/* AI 分析按钮 */}
            {!analysisResult && (
              <button
                onClick={handleAnalyze}
                disabled={refImages.length === 0 || analyzing}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-indigo-500 to-purple-600 px-4 py-2.5 text-sm font-medium text-white hover:from-indigo-600 hover:to-purple-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>
                      {analysisMode === 'mj-describe' && 'MJ Describe 反推 + 汇总...'}
                      {analysisMode === 'gemini-reverse' && 'Gemini 反推 + 智能汇总...'}
                      {analysisMode === 'gemini-direct' && 'Gemini 反推中...'}
                      {analysisMode === 'img2prompt' && 'GPT 正在反推提示词...'}
                      {analysisMode === 'semantic' && 'AI 正在分析视觉风格...'}
                    </span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>
                      {analysisMode === 'mj-describe' && 'MJ 反推分析'}
                      {analysisMode === 'gemini-reverse' && 'Gemini+汇总分析'}
                      {analysisMode === 'gemini-direct' && 'Gemini 直接反推'}
                      {analysisMode === 'img2prompt' && 'GPT 反推分析'}
                      {analysisMode === 'semantic' && 'AI 语义分析'}
                      {` (${refImages.length} 张)`}
                    </span>
                  </>
                )}
              </button>
            )}

            {/* 分析结果 - 可编辑 */}
            {analysisResult && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-green-600 font-medium">
                  <Check className="h-3.5 w-3.5" />
                  <span>分析完成，可编辑后保存</span>
                </div>
                <input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="风格名称"
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200"
                />
                <textarea
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder={analysisMode !== 'semantic' ? '风格提示词描述（可直接用于生图prompt）' : '视觉特征描述'}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-300 focus:ring-1 focus:ring-indigo-200 resize-none"
                  rows={analysisMode !== 'semantic' ? 4 : 3}
                />
                {analysisResult.styleGuide?.referenceKeywords?.length > 0 && (
                  <div className="space-y-1">
                    <span className="text-[10px] text-gray-500 font-medium">
                      {analysisMode !== 'semantic' ? '反推关键词：' : '参考关键词：'}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {(analysisResult.styleGuide.referenceKeywords as string[]).map((kw, i) => (
                        <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-100">
                          {kw}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {analysisResult.styleGuide?.palette?.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-gray-500">色调：</span>
                    {(analysisResult.styleGuide.palette as string[]).slice(0, 5).map((c, i) => (
                      <span key={i} className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">{c}</span>
                    ))}
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => { setAnalysisResult(null); setEditName(""); setEditDesc(""); }}
                    className="rounded-lg px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100"
                  >
                    重新分析
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={!editName.trim() || saving}
                    className="rounded-lg bg-indigo-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-600 disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    保存到风格库
                  </button>
                </div>
              </div>
            )}

            {/* 锚图生成步骤 */}
            {savedStyleId && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs text-green-600 font-medium">
                  <Check className="h-3.5 w-3.5" />
                  <span>风格已保存！可选择生成风格锚图以提升生图一致性</span>
                </div>
                {anchorUrl ? (
                  <div className="space-y-2">
                    <div className="relative h-32 w-32 rounded-lg overflow-hidden border border-indigo-200 mx-auto">
                      <img src={anchorUrl} alt="风格锚图" className="h-full w-full object-cover" />
                    </div>
                    <p className="text-[10px] text-center text-gray-500">锚图已生成并保存，后续生图将以此为风格参考</p>
                    <div className="flex justify-center">
                      <button
                        onClick={resetCustomForm}
                        className="rounded-lg bg-indigo-500 px-4 py-1.5 text-sm font-medium text-white hover:bg-indigo-600"
                      >
                        完成
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleGenerateAnchor}
                      disabled={generatingAnchor}
                      className="flex-1 flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2.5 text-sm font-medium text-white hover:from-emerald-600 hover:to-teal-700 disabled:opacity-50 transition-all"
                    >
                      {generatingAnchor ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>MJ Blend 融合中（约1-3分钟）...</span>
                        </>
                      ) : (
                        <>
                          <Blend className="h-4 w-4" />
                          <span>生成风格锚图</span>
                        </>
                      )}
                    </button>
                    <button
                      onClick={resetCustomForm}
                      disabled={generatingAnchor}
                      className="rounded-lg px-3 py-2.5 text-sm text-gray-500 hover:bg-gray-100 disabled:opacity-50"
                    >
                      跳过
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 取消 */}
            {!analysisResult && !savedStyleId && (
              <div className="mt-3 flex justify-end">
                <button
                  onClick={resetCustomForm}
                  className="rounded-lg px-3 py-1.5 text-sm text-gray-500 hover:bg-gray-100"
                >
                  取消
                </button>
              </div>
            )}
            </>}
          </div>
        )}
      </div>
    </div>
  );
}
