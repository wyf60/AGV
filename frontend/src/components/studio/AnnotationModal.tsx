"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, Eraser, Undo2, Loader2, Sparkles } from "lucide-react";

const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ffffff"];
const BRUSH_SIZES = [3, 6, 12];
// Edge softness: 0 = hard, 1 = very feathered. Feathered edges give erase/redraw
// a smoother transition (the mask alpha fades out instead of a hard cut).
const HARDNESS = [
  { label: "硬", v: 0 },
  { label: "中", v: 0.5 },
  { label: "软", v: 1 },
];

interface Stroke {
  color: string;
  /** Brush width as a fraction of canvas width (resolution-independent). */
  sizeFrac: number;
  /** Edge softness 0..1 (0 = hard, 1 = feathered). */
  soft: number;
  /** Points normalized to 0..1 of the canvas. */
  points: { x: number; y: number }[];
}

interface AnnotationModalProps {
  imageUrl: string;
  /** Called with the flattened (image + annotations) PNG blob and the instruction. */
  onApply: (blob: Blob, instruction: string) => Promise<void> | void;
  onClose: () => void;
  /**
   * "redraw" = inpaint a region; "erase" = remove the marked object;
   * "markup"  = only flatten the marks onto the image (no AI regeneration).
   */
  mode?: "redraw" | "erase" | "markup";
  /**
   * Erase mode only: called with a binary mask (white strokes on black, native
   * resolution) as base64 data URL. The mask is built WITHOUT reading the source
   * image, so it is never blocked by canvas CORS taint.
   */
  onApplyMask?: (maskDataUrl: string) => Promise<void> | void;
}

/**
 * Lightweight freehand annotation surface. Users draw marks over an image and
 * write an instruction; on apply we flatten marks onto the image at native
 * resolution and hand the PNG back for an image-to-image redraw.
 */
export function AnnotationModal({ imageUrl, onApply, onClose, mode = "redraw", onApplyMask }: AnnotationModalProps) {
  const isErase = mode === "erase";
  const isMarkup = mode === "markup";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [color, setColor] = useState(isErase ? "#ef4444" : COLORS[0]);
  const [brush, setBrush] = useState(isErase ? BRUSH_SIZES[2] : BRUSH_SIZES[1]);
  const [soft, setSoft] = useState(isErase ? 0.5 : 0);
  const [instruction, setInstruction] = useState("");
  const [ready, setReady] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cur = useRef<Stroke | null>(null);

  // Load the image (with CORS so we can export the canvas).
  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      setReady(true);
    };
    img.onerror = () => setError("图片加载失败，无法标注");
    img.src = imageUrl;
  }, [imageUrl]);

  // Redraw the display canvas whenever strokes change.
  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const s of strokes) drawStroke(ctx, s, canvas.width, canvas.height);
    if (cur.current) drawStroke(ctx, cur.current, canvas.width, canvas.height);
  }, [strokes]);

  // Size the canvas to the image once loaded, fitting within the viewport.
  useEffect(() => {
    if (!ready) return;
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const maxW = Math.min(window.innerWidth - 360, 900);
    const maxH = window.innerHeight - 160;
    const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    redraw();
  }, [ready, redraw]);

  useEffect(() => {
    redraw();
  }, [strokes, redraw]);

  const toCanvasPoint = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!ready) return;
    const canvas = canvasRef.current;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setDrawing(true);
    cur.current = {
      color,
      sizeFrac: canvas ? brush / canvas.width : 0.01,
      soft,
      points: [toCanvasPoint(e)],
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drawing || !cur.current) return;
    cur.current.points.push(toCanvasPoint(e));
    redraw();
  };

  const onPointerUp = () => {
    // Capture the stroke before clearing the ref: setStrokes' updater runs
    // lazily on the next render, by which point cur.current would be null and
    // we'd push null into strokes (then drawStroke crashes reading .points).
    const finished = cur.current;
    cur.current = null;
    setDrawing(false);
    if (finished && finished.points.length > 0) {
      setStrokes((prev) => [...prev, finished]);
    }
  };

  const undo = () => setStrokes((prev) => prev.slice(0, -1));
  const clear = () => setStrokes([]);

  // Build a binary mask (white strokes on black) at native resolution.
  // Does NOT draw the source image, so the canvas is never CORS-tainted.
  const buildMaskDataUrl = (): string => {
    const img = imgRef.current!;
    const out = document.createElement("canvas");
    out.width = img.naturalWidth;
    out.height = img.naturalHeight;
    const ctx = out.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, out.width, out.height);
    for (const s of strokes) {
      drawStroke(ctx, { ...s, color: "#ffffff" }, out.width, out.height, 1, true);
    }
    return out.toDataURL("image/png");
  };

  const apply = async () => {
    const img = imgRef.current;
    if (!img || applying) return;
    setApplying(true);
    setError(null);
    try {
      // Erase via mask + LaMa: no need to read source pixels (CORS-safe).
      if (isErase && onApplyMask) {
        if (strokes.length === 0) throw new Error("请先涂抹要擦除的区域");
        await onApplyMask(buildMaskDataUrl());
        onClose();
        return;
      }
      // Redraw: flatten image + strokes for image-to-image.
      const out = document.createElement("canvas");
      out.width = img.naturalWidth;
      out.height = img.naturalHeight;
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("无法创建画布");
      ctx.drawImage(img, 0, 0);
      for (const s of strokes) drawStroke(ctx, s, out.width, out.height);
      const blob = await new Promise<Blob | null>((res) => out.toBlob(res, "image/png"));
      if (!blob) throw new Error("导出标注图失败（图片可能跨域受限）");
      await onApply(blob, instruction.trim());
      onClose();
    } catch (err: any) {
      setError(err?.message || "应用标注失败");
      setApplying(false);
    }
  };

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95 }}
        animate={{ scale: 1 }}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] gap-4 rounded-2xl border border-white/[0.08] bg-[#141420] p-4 shadow-2xl"
      >
        {/* Canvas */}
        <div className="flex flex-col items-center justify-center">
          <div className="relative rounded-xl overflow-hidden border border-white/[0.08] bg-black/30">
            {!ready && !error && (
              <div className="flex h-[400px] w-[500px] items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
              </div>
            )}
            <canvas
              ref={canvasRef}
              className={`block touch-none ${ready ? "cursor-crosshair" : "hidden"}`}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
            />
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            {isErase
              ? "在图上涂抹要擦除的物体/区域，AI 会用背景填补"
              : isMarkup
                ? "在图上画出标记（位置/箭头/圈选），将生成一张带标记的新图，可连接其他图后用自然语言合成"
                : "在图上圈画需要修改的区域，并在右侧描述想要的改动"}
          </p>
        </div>

        {/* Controls */}
        <div className="flex w-[280px] flex-col">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-medium text-slate-200">{isErase ? "涂抹擦除" : isMarkup ? "标注" : "标注重绘"}</h3>
            <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white/[0.08]">
              <X className="h-4 w-4" />
            </button>
          </div>

          <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-slate-500">画笔颜色</label>
          <div className="mb-3 flex gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                style={{ background: c }}
                className={`h-6 w-6 rounded-full border transition-transform ${color === c ? "scale-110 border-white" : "border-white/20"}`}
              />
            ))}
          </div>

          <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-slate-500">画笔粗细</label>
          <div className="mb-3 flex gap-1.5">
            {BRUSH_SIZES.map((s) => (
              <button
                key={s}
                onClick={() => setBrush(s)}
                className={`flex h-8 flex-1 items-center justify-center rounded-lg text-xs transition-colors ${brush === s ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/30" : "bg-white/[0.04] text-slate-400 hover:bg-white/[0.08]"}`}
              >
                <span style={{ width: s, height: s }} className="rounded-full" >
                  <span className="block rounded-full bg-current" style={{ width: s, height: s }} />
                </span>
              </button>
            ))}
          </div>

          <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-slate-500">画笔硬度</label>
          <div className="mb-3 flex gap-1.5">
            {HARDNESS.map((h) => (
              <button
                key={h.label}
                onClick={() => setSoft(h.v)}
                className={`flex h-8 flex-1 items-center justify-center rounded-lg text-xs transition-colors ${soft === h.v ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/30" : "bg-white/[0.04] text-slate-400 hover:bg-white/[0.08]"}`}
              >
                {h.label}
              </button>
            ))}
          </div>

          <div className="mb-3 flex gap-1.5">
            <button onClick={undo} disabled={strokes.length === 0} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/[0.04] py-1.5 text-xs text-slate-300 hover:bg-white/[0.08] disabled:opacity-40">
              <Undo2 className="h-3.5 w-3.5" /> 撤销
            </button>
            <button onClick={clear} disabled={strokes.length === 0} className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/[0.04] py-1.5 text-xs text-slate-300 hover:bg-white/[0.08] disabled:opacity-40">
              <Eraser className="h-3.5 w-3.5" /> 清空
            </button>
          </div>

          <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-slate-500">
            {isErase ? "补充说明（可选）" : isMarkup ? "备注（可选）" : "修改说明"}
          </label>
          <textarea
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={
              isErase
                ? "例如：擦除涂抹处的物体，用周围背景自然填补"
                : isMarkup
                  ? "可选：给这张标注图加个备注（会带到新节点，便于后续合成时参考）"
                  : "例如：把圈出的区域改成红色，去掉背景里的人..."
            }
            className="mb-3 h-28 resize-none rounded-xl border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500/30"
          />

          {error && (
            <div className="mb-2 rounded-lg bg-red-500/10 border border-red-500/20 px-2.5 py-1.5 text-[11px] text-red-300">{error}</div>
          )}

          <button
            onClick={apply}
            disabled={applying || !ready || (isMarkup ? strokes.length === 0 : !instruction.trim() && strokes.length === 0)}
            className="mt-auto flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-500/20 transition-all hover:shadow-indigo-500/30 disabled:opacity-40"
          >
            {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {applying ? "处理中…" : isErase ? "应用擦除" : isMarkup ? "生成标注图" : "应用标注并重绘"}
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  W: number,
  H: number,
  widthScale = 1,
  opaque = false,
) {
  if (!stroke || stroke.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  // For masks, dilate the stroke slightly so LaMa has margin around the object.
  const lw = Math.max(1, stroke.sizeFrac * W * widthScale * (opaque ? 1.4 : 1));
  ctx.lineWidth = lw;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Feathered edge: blur the stroke so it fades out instead of a hard cut.
  const blur = (stroke.soft ?? 0) * lw * 0.6;
  if (blur >= 0.5) ctx.filter = `blur(${blur}px)`;
  ctx.globalAlpha = opaque ? 1 : 0.9;
  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x * W, stroke.points[0].y * H);
  for (let i = 1; i < stroke.points.length; i++) {
    ctx.lineTo(stroke.points[i].x * W, stroke.points[i].y * H);
  }
  ctx.stroke();
  ctx.restore();
}
