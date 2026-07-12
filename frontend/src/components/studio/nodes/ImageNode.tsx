"use client";

import { memo, useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import { Position, type NodeProps } from "@xyflow/react";
import { MagneticHandle } from "./MagneticHandle";
import { motion } from "framer-motion";
import { ImageIcon, Trash2, Copy, ExternalLink, Loader2, AlertCircle, Upload, Eraser, Wand2, Scissors, PenLine, Sparkles, Crop, ChevronDown, Pencil } from "lucide-react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";
import { uploadFile, isImageFile } from "@/lib/uploadFile";
import { toast } from "@/stores/toastStore";
import { api } from "@/lib/api";
import { AnnotationModal } from "../AnnotationModal";
import { CropModal } from "../CropModal";
import { CutoutModal } from "../CutoutModal";
import { useConnectTilt, tiltStyle } from "./useConnectTilt";
import { useNodeBounce } from "./useNodeBounce";

// Gemini only accepts a fixed set of aspect ratios. Map an arbitrary image
// ratio (w/h) to the closest supported one so redraw/erase keep the original
// shape instead of defaulting to a square.
const GEMINI_RATIOS: [string, number][] = [
  ["1:1", 1], ["16:9", 16 / 9], ["9:16", 9 / 16], ["4:3", 4 / 3], ["3:4", 3 / 4],
  ["3:2", 3 / 2], ["2:3", 2 / 3], ["21:9", 21 / 9], ["4:5", 4 / 5], ["5:4", 5 / 4],
];
function nearestGeminiRatio(ratio: number): string {
  let best = "1:1";
  let bestDist = Infinity;
  for (const [name, val] of GEMINI_RATIOS) {
    const dist = Math.abs(Math.log(ratio / val));
    if (dist < bestDist) { bestDist = dist; best = name; }
  }
  return best;
}

function ImageNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as unknown as CanvasNodeData & { type: "image" };
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const removeNode = useCanvasStore((s) => s.removeNode);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const pushHistory = useCanvasStore((s) => s._pushHistory);
  const addResultNode = useCanvasStore((s) => s.addResultNode);
  const [editingLabel, setEditingLabel] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [imgError, setImgError] = useState(false);
  // Natural width/height ratio of the loaded image, so the card frame can adapt
  // to the image instead of cropping it into a fixed 4:3 box.
  const [imgRatio, setImgRatio] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [tool, setTool] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAnnotate, setShowAnnotate] = useState(false);
  const [annotateMode, setAnnotateMode] = useState<"redraw" | "erase" | "markup">("redraw");
  const [showCrop, setShowCrop] = useState(false);
  const [showCutout, setShowCutout] = useState(false);
  const [scaleOpen, setScaleOpen] = useState(false);
  // The 编辑 dropdown is portaled to <body> so it isn't clipped by the card's
  // overflow-hidden (needed for rounded image corners) or a parent group.
  const editBtnRef = useRef<HTMLButtonElement>(null);
  const [menuPos, setMenuPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number }>({ left: 0, bottom: 0, maxH: 0 });

  const openEditMenu = () => {
    const el = editBtnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const left = Math.min(r.left, window.innerWidth - 176 - 8); // w-44 = 176px
    const above = r.top - 16;
    const below = window.innerHeight - r.bottom - 16;
    // Prefer opening upward (matches the affordance), but flip down if there's
    // not enough room above and below has more space.
    if (above < 240 && below > above) {
      setMenuPos({ left, top: r.bottom + 6, maxH: below });
    } else {
      setMenuPos({ left, bottom: window.innerHeight - r.top + 6, maxH: above });
    }
    setScaleOpen(false);
    setMenuOpen(true);
  };

  const mjTaskId = (nodeData as { mjTaskId?: string }).mjTaskId;

  // Server-side tools (cutout / super-res / reverse / erase…) only accept
  // http(s) URLs. Some nodes hold a base64 `data:` image (e.g. a panorama
  // screenshot). Upload those once to get a real URL and write it back so all
  // tools reuse it.
  const resolveRemoteImageUrl = async (): Promise<string> => {
    const url = nodeData.imageUrl;
    if (!url) throw new Error("无图片");
    if (!url.startsWith("data:")) return url;
    const blob = await (await fetch(url)).blob();
    const type = blob.type || "image/png";
    const ext = type.split("/")[1]?.split("+")[0] || "png";
    const base = (nodeData.label || "image").replace(/\.[^.]+$/, "") || "image";
    const file = new File([blob], `${base}_${Date.now()}.${ext}`, { type });
    const up = await uploadFile(file, "canvas");
    pushHistory();
    updateNodeData(id, { imageUrl: up.url, source: "upload" });
    return up.url;
  };

  // Real super-resolution via the local IOPaint (RealESRGAN) sidecar — faithful,
  // does NOT change content. Falls back to a clear error if the sidecar is off.
  const runSuperRes = async () => {
    if (!nodeData.imageUrl || tool) return;
    setMenuOpen(false);
    setTool("hd");
    const newId = addResultNode(
      id,
      "image",
      { generating: true, genState: "generating", genProgress: 0 } as Partial<CanvasNodeData>,
      "高清",
    );
    try {
      const srcUrl = await resolveRemoteImageUrl();
      const { imageUrl } = await api.canvasSuperRes(srcUrl, 2);
      if (!imageUrl) throw new Error("超分未返回结果");
      updateNodeData(newId, {
        imageUrl,
        source: "generated",
        generating: false,
        genState: "success",
        genError: null,
      } as Partial<CanvasNodeData>);
      toast.success("已高清放大");
    } catch (err: any) {
      updateNodeData(newId, {
        generating: false,
        genState: "failed",
        genError: err?.message || "高清放大失败",
      } as Partial<CanvasNodeData>);
      toast.error(`高清放大失败：${err?.message || ""}`);
    } finally {
      setTool(null);
    }
  };

  // AI re-render "enhance": img2img at a larger size. NOTE: this regenerates and
  // may alter content — distinct from faithful super-resolution above.
  const runHD = async () => {
    if (!nodeData.imageUrl || tool) return;
    setMenuOpen(false);
    setTool("hd");
    const newId = addResultNode(
      id,
      "image",
      { generating: true, genState: "generating", genProgress: 0 } as Partial<CanvasNodeData>,
      "AI增强",
    );
    try {
      const srcUrl = await resolveRemoteImageUrl();
      const result = await api.canvasGenerate({
        mode: "img2img",
        model: "gpt-image",
        prompt: "在不改变画面内容、构图与风格的前提下，提升清晰度、细节与分辨率，自然去噪与锐化",
        referenceImages: [srcUrl],
        params: { size: "2560x1440", quality: "high" },
        nodeId: newId,
        canvasProjectId: useCanvasStore.getState().canvasId || "",
      });
      const url = result.imageUrl || result.resultUrl;
      if (!url) throw new Error("AI 增强未返回结果");
      updateNodeData(newId, {
        imageUrl: url,
        source: "generated",
        generating: false,
        genState: "success",
        genError: null,
      } as Partial<CanvasNodeData>);
      toast.success("已 AI 重绘增强");
    } catch (err: any) {
      updateNodeData(newId, {
        generating: false,
        genState: "failed",
        genError: err?.message || "AI 增强失败",
      } as Partial<CanvasNodeData>);
      toast.error(`AI 增强失败：${err?.message || ""}`);
    } finally {
      setTool(null);
    }
  };

  // Erase via mask + LaMa (IOPaint). Mask is CORS-safe (built from strokes only).
  const applyEraseMask = async (maskDataUrl: string) => {
    const newId = addResultNode(
      id,
      "image",
      { generating: true, genState: "generating", genProgress: 0 } as Partial<CanvasNodeData>,
      "擦除",
    );
    toast.success("开始擦除");
    try {
      const srcUrl = await resolveRemoteImageUrl();
      const { imageUrl } = await api.canvasErase(srcUrl, maskDataUrl);
      if (!imageUrl) throw new Error("擦除未返回结果");
      updateNodeData(newId, {
        imageUrl,
        source: "generated",
        generating: false,
        genState: "success",
        genError: null,
      } as Partial<CanvasNodeData>);
      toast.success("已擦除");
    } catch (err: any) {
      updateNodeData(newId, {
        generating: false,
        genState: "failed",
        genError: err?.message || "擦除失败",
      } as Partial<CanvasNodeData>);
      toast.error(`擦除失败：${err?.message || ""}`);
    }
  };

  // Crop: upload the cropped PNG and connect a new image node.
  const applyCrop = async (blob: Blob) => {
    const file = new File([blob], `crop_${Date.now()}.png`, { type: "image/png" });
    const up = await uploadFile(file, "canvas");
    addResultNode(id, "image", { imageUrl: up.url, source: "upload" } as Partial<CanvasNodeData>, "裁剪");
    toast.success("已裁剪");
  };

  const openAnnotate = (m: "redraw" | "erase" | "markup") => {
    setAnnotateMode(m);
    setShowAnnotate(true);
    setMenuOpen(false);
  };

  // One-click background removal (no clicking required) via the local IOPaint
  // RemoveBG plugin → transparent PNG into a new connected node.
  const runRemoveBg = async () => {
    if (!nodeData.imageUrl || tool) return;
    setMenuOpen(false);
    setTool("removebg");
    const newId = addResultNode(
      id,
      "image",
      { generating: true, genState: "generating", genProgress: 0 } as Partial<CanvasNodeData>,
      "去背景",
    );
    try {
      const srcUrl = await resolveRemoteImageUrl();
      const { imageUrl } = await api.canvasRemoveBg(srcUrl);
      if (!imageUrl) throw new Error("去背景未返回结果");
      updateNodeData(newId, {
        imageUrl,
        source: "generated",
        generating: false,
        genState: "success",
        genError: null,
      } as Partial<CanvasNodeData>);
      toast.success("已去除背景");
    } catch (err: any) {
      updateNodeData(newId, {
        generating: false,
        genState: "failed",
        genError: err?.message || "去背景失败",
      } as Partial<CanvasNodeData>);
      toast.error(`去背景失败：${err?.message || ""}`);
    } finally {
      setTool(null);
    }
  };

  // Markup (annotate only): flatten the image + marks into a NEW node WITHOUT
  // calling any AI. The marked image can then be wired (with other images) into
  // a generation node and composed via natural language.
  const applyMarkup = async (blob: Blob, instruction: string) => {
    const file = new File([blob], `markup_${Date.now()}.png`, { type: "image/png" });
    const up = await uploadFile(file, "canvas");
    addResultNode(
      id,
      "image",
      { imageUrl: up.url, source: "upload", ...(instruction ? { prompt: instruction } : {}) } as Partial<CanvasNodeData>,
      "标注",
    );
    toast.success("已生成标注图");
  };

  // Apply annotation: upload the flattened PNG, then run an img2img redraw into
  // a new connected node. Throws on upload failure (the modal surfaces it).
  const applyAnnotation = async (blob: Blob, instruction: string) => {
    const erase = annotateMode === "erase";
    const file = new File([blob], `annotation_${Date.now()}.png`, { type: "image/png" });
    const up = await uploadFile(file, "canvas");
    // Keep the redraw output the same shape as the source. The flattened blob is
    // at the original image dimensions, so derive the aspect ratio from it (fall
    // back to the node's measured ratio) and map to Gemini's closest option.
    let aspectRatio: string | undefined;
    try {
      const bmp = await createImageBitmap(blob);
      aspectRatio = nearestGeminiRatio(bmp.width / bmp.height);
      bmp.close?.();
    } catch {
      aspectRatio = imgRatio ? nearestGeminiRatio(imgRatio) : undefined;
    }
    const newId = addResultNode(
      id,
      "image",
      { generating: true, genState: "generating", genProgress: 0 } as Partial<CanvasNodeData>,
      erase ? "擦除" : "重绘",
    );
    toast.success(erase ? "开始擦除" : "标注已应用，开始重绘");
    const defaultPrompt = erase
      ? "擦除涂抹标记处的物体，用周围背景自然填补，其余区域保持不变"
      : "根据标注修改图片对应区域，其余区域保持不变";
    // Fire-and-forget generation; the node shows its own status.
    (async () => {
      try {
        const result = await api.canvasGenerate({
          mode: "img2img",
          model: "gemini-3-pro",
          prompt: instruction ? `${instruction}` : defaultPrompt,
          referenceImages: [up.url],
          nodeId: newId,
          canvasProjectId: useCanvasStore.getState().canvasId || "",
          ...(aspectRatio ? { params: { aspectRatio } } : {}),
        });
        const url = result.imageUrl || result.resultUrl;
        if (!url) throw new Error("重绘未返回结果");
        updateNodeData(newId, {
          imageUrl: url,
          source: "generated",
          generating: false,
          genState: "success",
          genError: null,
        } as Partial<CanvasNodeData>);
      } catch (err: any) {
        updateNodeData(newId, {
          generating: false,
          genState: "failed",
          genError: err?.message || "重绘失败",
        } as Partial<CanvasNodeData>);
        toast.error(`重绘失败：${err?.message || ""}`);
      }
    })();
  };

  const runReverse = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!nodeData.imageUrl || tool) return;
    setTool("reverse");
    try {
      const srcUrl = await resolveRemoteImageUrl();
      const { prompts } = await api.canvasReversePrompt(srcUrl, "gemini");
      addResultNode(id, "text", { content: prompts[0] || "" }, "反推提示词");
      toast.success("已生成反推提示词");
    } catch (err: any) {
      toast.error(`反推失败：${err?.message || ""}`);
    } finally {
      setTool(null);
    }
  };

  // Open the interactive cutout modal (click the subject → SAM segments it).
  const runCutout = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!nodeData.imageUrl || tool) return;
    setMenuOpen(false);
    setShowCutout(true);
  };

  // Apply the picked points: resolve a remote URL, segment, connect a new node.
  const applyCutout = async (clicks: [number, number, number][]) => {
    const srcUrl = await resolveRemoteImageUrl();
    const { imageUrl } = await api.canvasCutout(srcUrl, clicks);
    if (!imageUrl) throw new Error("抠图未返回结果");
    addResultNode(id, "image", { imageUrl, source: "generated" }, "抠图");
    toast.success("已完成抠图");
  };

  const runUpscale = async (e: React.MouseEvent, gridIndex: number) => {
    e.stopPropagation();
    if (!mjTaskId || tool) return;
    setTool(`u${gridIndex}`);
    try {
      const { imageUrl } = await api.canvasUpscale(mjTaskId, gridIndex);
      addResultNode(id, "image", { imageUrl, source: "generated" }, `放大 U${gridIndex}`);
      toast.success(`已放大 U${gridIndex}`);
    } catch (err: any) {
      toast.error(`放大失败：${err?.message || ""}`);
    } finally {
      setTool(null);
    }
  };
  const labelRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Whole-card 3D tilt + drop highlight while dragging a connection (shared hook).
  const { connectHover, tilt, cardRef } = useConnectTilt<HTMLDivElement>();
  const bounce = useNodeBounce(id);

  const pickFile = (e: React.MouseEvent) => {
    e.stopPropagation();
    fileRef.current?.click();
  };

  const onFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!isImageFile(f)) {
      toast.error("请选择图片文件");
      return;
    }
    setUploading(true);
    try {
      const r = await uploadFile(f, "canvas");
      pushHistory();
      updateNodeData(id, {
        imageUrl: r.url,
        source: "upload",
        label: !nodeData.label || nodeData.label === "图片" ? f.name : nodeData.label,
        generating: false,
        genState: undefined,
        genError: null,
      });
      toast.success("已上传图片");
    } catch (err: any) {
      toast.error(`上传失败：${err?.message || ""}`);
    } finally {
      setUploading(false);
    }
  };

  const clearContent = (e: React.MouseEvent) => {
    e.stopPropagation();
    pushHistory();
    updateNodeData(id, { imageUrl: null, source: null });
  };

  useEffect(() => {
    if (editingLabel && labelRef.current) {
      labelRef.current.focus();
      labelRef.current.select();
    }
  }, [editingLabel]);

  useEffect(() => {
    setImgLoaded(false);
    setImgError(false);
    setImgRatio(null);
  }, [nodeData.imageUrl]);

  const isGenerating = nodeData.generating === true;
  const isFailed = nodeData.genState === "failed";
  const hasImage = !!nodeData.imageUrl;

  return (
    <motion.div
      initial={bounce.initial}
      animate={bounce.controls}
      className={`group relative ${isGenerating ? "node-generating" : ""}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <MagneticHandle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !rounded-full !border-2 !border-cyan-100/35 !bg-[#070a0e]"
      />

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={onFilePicked}
      />

      <div
        ref={cardRef}
        className={`
          studio-obsidian-node w-[280px] rounded-xl overflow-hidden
          ${connectHover
            ? "!border-cyan-100/55 shadow-xl shadow-cyan-500/10"
            : selected
              ? "!border-cyan-100/38 shadow-lg shadow-cyan-500/10"
              : "hover:!border-white/[0.13]"}
        `}
        style={tiltStyle(connectHover, tilt)}
      >
        {/* Connection drop hint overlay */}
        {connectHover && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-black/45 ring-2 ring-inset ring-cyan-100/35">
            <span className="rounded-full border border-cyan-100/20 bg-cyan-100/12 px-3 py-1 text-[11px] font-medium text-cyan-50/85 shadow-lg backdrop-blur-xl">
              {hasImage ? "松开连接到此图" : "松开连接到此卡"}
            </span>
          </div>
        )}
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-200/[0.09]">
              <ImageIcon className="h-3 w-3 text-emerald-200/72" />
            </div>
            {editingLabel ? (
              <input
                ref={labelRef}
                defaultValue={nodeData.label || "图片"}
                onBlur={(e) => {
                  setEditingLabel(false);
                  updateNodeData(id, { label: e.target.value || "图片" });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className="h-5 min-w-0 flex-1 rounded bg-transparent px-1 text-xs text-slate-300 outline-none ring-1 ring-cyan-100/24"
              />
            ) : (
              <span
                className="text-xs font-medium text-slate-400 cursor-text truncate"
                onDoubleClick={() => setEditingLabel(true)}
              >
                {nodeData.label || "图片"}
              </span>
            )}
            {nodeData.source === "generated" && (
              <span className="rounded bg-cyan-100/10 px-1.5 py-0.5 text-[9px] font-medium text-cyan-100/70">
                AI
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5">
            {hasImage && (
              <motion.a
                initial={false}
                animate={{ opacity: hovered ? 1 : 0 }}
                href={nodeData.imageUrl!}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-400"
              >
                <ExternalLink className="h-3 w-3" />
              </motion.a>
            )}
            {hasImage && (
              <motion.button
                initial={false}
                animate={{ opacity: hovered ? 1 : 0 }}
                onClick={clearContent}
                className="nodrag flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-300"
                title="清空内容"
              >
                <Eraser className="h-3 w-3" />
              </motion.button>
            )}
            <motion.button
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              onClick={(e) => { e.stopPropagation(); duplicateNode(id); }}
              className="nodrag flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-300"
              title="复制节点"
            >
              <Copy className="h-3 w-3" />
            </motion.button>
            <motion.button
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              onClick={(e) => { e.stopPropagation(); removeNode(id); }}
              className="nodrag flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-red-500/15 hover:text-red-400"
              title="删除节点"
            >
              <Trash2 className="h-3 w-3" />
            </motion.button>
          </div>
        </div>

        {/* Image area — frame adapts to the image's aspect ratio (clamped to a
            sane range) so the whole image shows without cropping. */}
        <div
          className="relative bg-black/20"
          style={
            hasImage && imgRatio
              ? { aspectRatio: Math.min(Math.max(imgRatio, 0.5), 2.2) }
              : { aspectRatio: "4 / 3" }
          }
        >
          {hasImage ? (
            <>
              {!imgLoaded && !imgError && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="h-full w-full animate-pulse bg-gradient-to-br from-white/[0.03] to-white/[0.06]" />
                </div>
              )}
              {imgError ? (
                <div className="flex h-full items-center justify-center text-xs text-red-400/60">
                  图片加载失败
                </div>
              ) : (
                <img
                  src={nodeData.imageUrl!}
                  alt={nodeData.label || "图片"}
                  className={`h-full w-full object-contain transition-opacity duration-300 ${
                    imgLoaded ? "opacity-100" : "opacity-0"
                  }`}
                  onLoad={(e) => {
                    const el = e.currentTarget;
                    if (el.naturalWidth && el.naturalHeight) {
                      setImgRatio(el.naturalWidth / el.naturalHeight);
                    }
                    setImgLoaded(true);
                  }}
                  onError={() => setImgError(true)}
                  draggable={false}
                />
              )}
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 text-slate-600">
              <ImageIcon className="h-8 w-8 opacity-30" />
              <span className="text-[11px]">选中后使用生成面板</span>
              <button
                onClick={pickFile}
                disabled={uploading}
                className="nodrag flex items-center gap-1.5 rounded-lg border border-emerald-200/18 bg-emerald-200/[0.07] px-2.5 py-1 text-[11px] text-emerald-100/74 transition-colors hover:bg-emerald-200/[0.11] disabled:opacity-60"
              >
                {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                {uploading ? "上传中…" : "上传本地图片"}
              </button>
            </div>
          )}

          {/* Replace affordance on hover (when an image is present) */}
          {hasImage && !isGenerating && (
            <motion.button
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              onClick={pickFile}
              disabled={uploading}
              className="nodrag absolute bottom-2 right-2 flex items-center gap-1 rounded-md border border-white/15 bg-black/55 px-2 py-1 text-[10px] text-slate-200 backdrop-blur-sm transition-colors hover:bg-black/75"
              title="替换为本地图片"
            >
              {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
              替换
            </motion.button>
          )}

          {/* Generating overlay */}
          {isGenerating && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/55 backdrop-blur-sm">
              <Loader2 className="h-6 w-6 animate-spin text-cyan-100/72" />
              <span className="text-[11px] text-cyan-100/72">生成中...</span>
            </div>
          )}

          {/* Failed overlay */}
          {!isGenerating && isFailed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-rose-950/34 px-3 text-center backdrop-blur-sm">
              <AlertCircle className="h-6 w-6 text-rose-100/70" />
              <span className="text-[11px] font-medium text-rose-100/74">生成失败</span>
              {nodeData.genError && (
                <span className="line-clamp-2 text-[10px] text-rose-100/52">{nodeData.genError}</span>
              )}
              <span className="text-[10px] text-slate-400 mt-0.5">选中节点后可重新生成</span>
            </div>
          )}
        </div>

        {/* Image edit tools — competitor-style「编辑▾」dropdown */}
        {hasImage && !isGenerating && !isFailed && (
          <motion.div
            initial={false}
            animate={{ opacity: hovered || menuOpen ? 1 : 0 }}
            className="nodrag relative flex items-center gap-1 border-t border-white/[0.06] px-2 py-1.5"
          >
            <button
              ref={editBtnRef}
              onClick={(e) => { e.stopPropagation(); menuOpen ? setMenuOpen(false) : openEditMenu(); }}
              disabled={!!tool}
              className="flex items-center gap-1 rounded-md bg-white/[0.05] px-2 py-1 text-[10px] font-medium text-slate-200 transition-colors hover:bg-white/[0.1] disabled:opacity-50"
            >
              {tool ? <Loader2 className="h-3 w-3 animate-spin text-cyan-100/68" /> : <Pencil className="h-3 w-3 text-cyan-100/68" />}
              {tool ? "处理中…" : "编辑"}
              <ChevronDown className={`h-2.5 w-2.5 text-slate-500 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
            </button>

            {mjTaskId && (
              <div className="ml-auto flex items-center gap-0.5" title="放大 Midjourney 四宫格子图">
                {[1, 2, 3, 4].map((i) => (
                  <button
                    key={i}
                    onClick={(e) => runUpscale(e, i)}
                    disabled={!!tool}
                    className="flex h-6 w-6 items-center justify-center rounded-md bg-amber-500/10 text-[10px] font-semibold text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
                  >
                    {tool === `u${i}` ? <Loader2 className="h-3 w-3 animate-spin" /> : `U${i}`}
                  </button>
                ))}
              </div>
            )}

            {menuOpen && createPortal(
              <>
                <div
                  className="fixed inset-0 z-[200]"
                  onClick={(e) => { e.stopPropagation(); setMenuOpen(false); }}
                  onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenuOpen(false); }}
                />
                <div
                  className="studio-obsidian-menu fixed z-[201] w-44 overflow-y-auto rounded-xl p-1"
                  style={{ left: menuPos.left, top: menuPos.top, bottom: menuPos.bottom, maxHeight: menuPos.maxH }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Upscale: one entry with two strategies (faithful vs AI-enhanced). */}
                  <button
                    onClick={(e) => { e.stopPropagation(); setScaleOpen((v) => !v); }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 transition-colors hover:bg-white/[0.06]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-cyan-100/68" />
                    高清放大
                    <ChevronDown className={`ml-auto h-2.5 w-2.5 text-slate-500 transition-transform ${scaleOpen ? "rotate-180" : ""}`} />
                  </button>
                  {scaleOpen && (
                    <div className="ml-3 border-l border-white/[0.08] pl-1">
                      <EditItem icon={<Sparkles className="h-3.5 w-3.5 text-cyan-100/68" />} label="忠实放大（不改画面）" onClick={runSuperRes} />
                      <EditItem icon={<Wand2 className="h-3.5 w-3.5 text-fuchsia-400" />} label="AI 增强放大（会改画面）" onClick={runHD} />
                    </div>
                  )}
                  <EditItem icon={<PenLine className="h-3.5 w-3.5 text-amber-400" />} label="重绘（标注）" onClick={() => openAnnotate("redraw")} />
                  <EditItem icon={<PenLine className="h-3.5 w-3.5 text-sky-400" />} label="标注（不重绘）" onClick={() => openAnnotate("markup")} />
                  <EditItem icon={<Eraser className="h-3.5 w-3.5 text-rose-400" />} label="擦除（涂抹）" onClick={() => openAnnotate("erase")} />
                  <div className="my-1 h-px bg-white/[0.06]" />
                  <EditItem icon={<Scissors className="h-3.5 w-3.5 text-emerald-400" />} label="一键去背景" onClick={() => { setMenuOpen(false); runRemoveBg(); }} />
                  <EditItem icon={<Scissors className="h-3.5 w-3.5 text-emerald-400" />} label="抠图（涂抹部件）" onClick={(e) => { setMenuOpen(false); runCutout(e); }} />
                  <EditItem icon={<Crop className="h-3.5 w-3.5 text-cyan-400" />} label="裁剪" onClick={() => { setShowCrop(true); setMenuOpen(false); }} />
                  <div className="my-1 h-px bg-white/[0.06]" />
                  <EditItem icon={<Wand2 className="h-3.5 w-3.5 text-violet-400" />} label="反推提示词" onClick={(e) => { setMenuOpen(false); runReverse(e); }} />
                </div>
              </>,
              document.body,
            )}
          </motion.div>
        )}

        {isGenerating && <div className="h-0.5 w-full shimmer-bar" />}
      </div>

      <MagneticHandle
        type="source"
        position={Position.Right}
        className="!h-3 !w-3 !rounded-full !border-2 !border-cyan-100/35 !bg-[#070a0e]"
      />

      {showAnnotate && hasImage && (
        <AnnotationModal
          imageUrl={nodeData.imageUrl!}
          mode={annotateMode}
          onApply={annotateMode === "markup" ? applyMarkup : applyAnnotation}
          onApplyMask={annotateMode === "erase" ? applyEraseMask : undefined}
          onClose={() => setShowAnnotate(false)}
        />
      )}

      {showCrop && hasImage && (
        <CropModal
          imageUrl={nodeData.imageUrl!}
          onApply={applyCrop}
          onClose={() => setShowCrop(false)}
        />
      )}

      {showCutout && hasImage && (
        <CutoutModal
          imageUrl={nodeData.imageUrl!}
          onApply={applyCutout}
          onClose={() => setShowCutout(false)}
        />
      )}
    </motion.div>
  );
}

function EditItem({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(e); }}
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 transition-colors hover:bg-white/[0.06]"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export const ImageNode = memo(ImageNodeInner);
