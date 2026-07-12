"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, Crop as CropIcon, Loader2, RotateCcw } from "lucide-react";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface CropModalProps {
  imageUrl: string;
  /** Receives the cropped PNG blob. */
  onApply: (blob: Blob) => Promise<void> | void;
  onClose: () => void;
}

/**
 * Pure front-end crop: drag a rectangle over the image, then export that region
 * at native resolution as a PNG. No API call.
 */
export function CropModal({ imageUrl, onApply, onClose }: CropModalProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  // Selection rect, normalized 0..1 relative to the displayed image.
  const [rect, setRect] = useState<Rect | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      imgRef.current = img;
      const maxW = Math.min(window.innerWidth - 120, 880);
      const maxH = window.innerHeight - 200;
      const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
      setDims({ w: Math.round(img.naturalWidth * scale), h: Math.round(img.naturalHeight * scale) });
      setReady(true);
    };
    img.onerror = () => setError("图片加载失败，无法裁剪");
    img.src = imageUrl;
  }, [imageUrl]);

  const toNorm = (e: React.PointerEvent) => {
    const el = wrapRef.current!;
    const r = el.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  };

  const onDown = (e: React.PointerEvent) => {
    if (!ready) return;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const p = toNorm(e);
    dragStart.current = p;
    setRect({ x: p.x, y: p.y, w: 0, h: 0 });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!dragStart.current) return;
    const p = toNorm(e);
    const s = dragStart.current;
    setRect({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y) });
  };
  const onUp = () => {
    dragStart.current = null;
    if (rect && (rect.w < 0.02 || rect.h < 0.02)) setRect(null);
  };

  const apply = async () => {
    const img = imgRef.current;
    if (!img || applying) return;
    setApplying(true);
    setError(null);
    try {
      const r = rect || { x: 0, y: 0, w: 1, h: 1 };
      const sx = Math.round(r.x * img.naturalWidth);
      const sy = Math.round(r.y * img.naturalHeight);
      const sw = Math.max(1, Math.round(r.w * img.naturalWidth));
      const sh = Math.max(1, Math.round(r.h * img.naturalHeight));
      const out = document.createElement("canvas");
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("无法创建画布");
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      const blob = await new Promise<Blob | null>((res) => out.toBlob(res, "image/png"));
      if (!blob) throw new Error("导出裁剪图失败（图片可能跨域受限）");
      await onApply(blob);
      onClose();
    } catch (err: any) {
      setError(err?.message || "裁剪失败");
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
        className="rounded-2xl border border-white/[0.08] bg-[#141420] p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-slate-200">
            <CropIcon className="h-4 w-4 text-amber-400" /> 裁剪
          </h3>
          <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white/[0.08]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          ref={wrapRef}
          className="relative select-none overflow-hidden rounded-xl border border-white/[0.08] bg-black/30"
          style={{ width: dims.w || 480, height: dims.h || 360 }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={onUp}
        >
          {!ready && !error && (
            <div className="flex h-full w-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            </div>
          )}
          {ready && (
            <>
              <img src={imageUrl} alt="" className="pointer-events-none h-full w-full object-contain" draggable={false} />
              {/* Dim everything, then punch a clear hole for the selection */}
              {rect && (
                <>
                  <div className="pointer-events-none absolute inset-0 bg-black/55" />
                  <div
                    className="pointer-events-none absolute border-2 border-amber-400 bg-transparent"
                    style={{
                      left: `${rect.x * 100}%`,
                      top: `${rect.y * 100}%`,
                      width: `${rect.w * 100}%`,
                      height: `${rect.h * 100}%`,
                      boxShadow: "0 0 0 9999px rgba(0,0,0,0.0)",
                    }}
                  >
                    <div className="absolute inset-0 ring-1 ring-white/40" />
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <p className="mt-2 text-[11px] text-slate-500">在图上拖出裁剪框（不框选则按整图）</p>
        {error && <div className="mt-2 rounded-lg bg-red-500/10 border border-red-500/20 px-2.5 py-1.5 text-[11px] text-red-300">{error}</div>}

        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            onClick={() => setRect(null)}
            disabled={!rect}
            className="flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.08] disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> 重置
          </button>
          <button
            onClick={apply}
            disabled={applying || !ready}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-1.5 text-xs font-medium text-white shadow-lg shadow-indigo-500/20 disabled:opacity-40"
          >
            {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CropIcon className="h-3.5 w-3.5" />}
            {applying ? "处理中…" : "应用裁剪"}
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
