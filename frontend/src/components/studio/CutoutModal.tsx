"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X, Scissors, Loader2, RotateCcw, Undo2, ZoomIn, ZoomOut, Maximize } from "lucide-react";
import { api } from "@/lib/api";

interface Pt {
  x: number; // 0..1 relative to the natural image
  y: number;
}
interface Stroke {
  positive: boolean; // true = keep, false = exclude
  pts: Pt[];
}

interface CutoutModalProps {
  imageUrl: string;
  /** Receives SAM clicks as [xPx, yPx, isPositive] in ORIGINAL image pixels. */
  onApply: (clicks: [number, number, number][]) => Promise<void> | void;
  onClose: () => void;
}

interface View {
  s: number; // scale (1..8)
  tx: number;
  ty: number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const MIN_SCALE = 1;
const MAX_SCALE = 8;
const SAMPLE_DIST = 0.045; // min spacing (image fraction) between sampled SAM points
const MAX_POINTS = 24; // cap so SAM stays fast

// Sample sparse SAM points along the painted strokes.
function sampleClicks(strokes: Stroke[], w: number, h: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (const s of strokes) {
    let last: Pt | null = null;
    for (let i = 0; i < s.pts.length; i++) {
      const p = s.pts[i];
      const isLast = i === s.pts.length - 1;
      if (!last || isLast || Math.hypot(p.x - last.x, p.y - last.y) >= SAMPLE_DIST) {
        out.push([Math.round(p.x * w), Math.round(p.y * h), s.positive ? 1 : 0]);
        last = p;
      }
    }
  }
  if (out.length <= MAX_POINTS) return out;
  // Evenly thin to the cap, always keeping the first point.
  const step = out.length / MAX_POINTS;
  const thinned: [number, number, number][] = [];
  for (let i = 0; i < MAX_POINTS; i++) thinned.push(out[Math.floor(i * step)]);
  return thinned;
}

/**
 * Paint-to-cutout: the user scribbles over the part to keep (right-drag to
 * exclude); we sample points along the strokes and feed them to SAM (IOPaint
 * InteractiveSeg) to segment that object into a transparent PNG. Supports
 * wheel-zoom and pan (middle-drag or Space+drag) for fine work.
 */
export function CutoutModal({ imageUrl, onApply, onClose }: CutoutModalProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [overlayUrl, setOverlayUrl] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const natural = useRef({ w: 0, h: 0 });
  const previewSeq = useRef(0);

  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [live, setLive] = useState<Stroke | null>(null);
  const drawRef = useRef<Stroke | null>(null);

  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const viewRef = useRef(view);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null);
  const spaceRef = useRef(false);

  const setViewBoth = (next: View) => {
    viewRef.current = next;
    setView(next);
  };

  const clampPan = (tx: number, ty: number, s: number) => ({
    tx: clamp(tx, dims.w * (1 - s), 0),
    ty: clamp(ty, dims.h * (1 - s), 0),
  });

  const zoomAt = (factor: number, px: number, py: number) => {
    const v = viewRef.current;
    const ns = clamp(v.s * factor, MIN_SCALE, MAX_SCALE);
    if (ns === v.s) return;
    let tx = px - ((px - v.tx) / v.s) * ns;
    let ty = py - ((py - v.ty) / v.s) * ns;
    if (ns === MIN_SCALE) { tx = 0; ty = 0; }
    const c = clampPan(tx, ty, ns);
    setViewBoth({ s: ns, tx: c.tx, ty: c.ty });
  };

  const screenToRel = (clientX: number, clientY: number): Pt => {
    const r = wrapRef.current!.getBoundingClientRect();
    const v = viewRef.current;
    const cx = (clientX - r.left - v.tx) / v.s;
    const cy = (clientY - r.top - v.ty) / v.s;
    return { x: clamp(cx / dims.w, 0, 1), y: clamp(cy / dims.h, 0, 1) };
  };

  const allClicks = useMemo(() => sampleClicks(strokes, natural.current.w, natural.current.h), [strokes]);

  // Live SAM preview after strokes settle.
  useEffect(() => {
    if (!ready) return;
    if (strokes.length === 0) {
      setOverlayUrl(null);
      setPreviewing(false);
      return;
    }
    const seq = ++previewSeq.current;
    setPreviewing(true);
    const t = setTimeout(async () => {
      try {
        const { maskUrl } = await api.canvasCutoutPreview(imageUrl, allClicks);
        if (seq === previewSeq.current) setOverlayUrl(maskUrl);
      } catch {
        // best-effort
      } finally {
        if (seq === previewSeq.current) setPreviewing(false);
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strokes, ready, imageUrl]);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      natural.current = { w: img.naturalWidth, h: img.naturalHeight };
      const maxW = Math.min(window.innerWidth - 120, 980);
      const maxH = window.innerHeight - 220;
      const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
      setDims({ w: Math.round(img.naturalWidth * scale), h: Math.round(img.naturalHeight * scale) });
      setReady(true);
    };
    img.onerror = () => setError("图片加载失败，无法抠图");
    img.src = imageUrl;
  }, [imageUrl]);

  // Track Space for pan-while-drawing.
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.code === "Space") { spaceRef.current = true; e.preventDefault(); } };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") spaceRef.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  // Native non-passive wheel for zoom.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !ready) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, dims.w, dims.h]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (!ready || applying) return;
    const isPan = e.button === 1 || (e.button === 0 && spaceRef.current);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (isPan) {
      panRef.current = { x: e.clientX, y: e.clientY, tx: viewRef.current.tx, ty: viewRef.current.ty };
      setPanning(true);
      return;
    }
    if (e.button !== 0 && e.button !== 2) return;
    const stroke: Stroke = { positive: e.button === 0, pts: [screenToRel(e.clientX, e.clientY)] };
    drawRef.current = stroke;
    setLive(stroke);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (panRef.current) {
      const dx = e.clientX - panRef.current.x;
      const dy = e.clientY - panRef.current.y;
      const c = clampPan(panRef.current.tx + dx, panRef.current.ty + dy, viewRef.current.s);
      setViewBoth({ s: viewRef.current.s, tx: c.tx, ty: c.ty });
      return;
    }
    if (drawRef.current) {
      drawRef.current.pts.push(screenToRel(e.clientX, e.clientY));
      setLive({ positive: drawRef.current.positive, pts: [...drawRef.current.pts] });
    }
  };

  const onPointerUp = () => {
    if (panRef.current) { panRef.current = null; setPanning(false); return; }
    const s = drawRef.current;
    drawRef.current = null;
    setLive(null);
    if (s && s.pts.length > 0) setStrokes((prev) => [...prev, s]);
  };

  const apply = async () => {
    if (applying || !ready) return;
    if (allClicks.length === 0) {
      setError("请先在要抠出的主体上涂抹（至少一笔）");
      return;
    }
    setApplying(true);
    setError(null);
    try {
      await onApply(allClicks);
      onClose();
    } catch (err: any) {
      setError(err?.message || "抠图失败");
      setApplying(false);
    }
  };

  const zoomPct = Math.round(view.s * 100);
  const renderStrokes = live ? [...strokes, live] : strokes;

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
    >
      <motion.div
        initial={{ scale: 0.95 }}
        animate={{ scale: 1 }}
        onClick={(e) => e.stopPropagation()}
        className="rounded-2xl border border-white/[0.08] bg-[#141420] p-4 shadow-2xl"
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-slate-200">
            <Scissors className="h-4 w-4 text-emerald-400" /> 智能抠图
          </h3>
          <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white/[0.08]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          ref={wrapRef}
          className="relative select-none overflow-hidden rounded-xl border border-white/[0.08] bg-black/30"
          style={{ width: dims.w || 480, height: dims.h || 360, cursor: panning ? "grabbing" : "crosshair", touchAction: "none" }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); }}
        >
          {!ready && !error && (
            <div className="flex h-full w-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-400" />
            </div>
          )}
          {ready && (
            <div
              className="absolute left-0 top-0"
              style={{
                width: dims.w,
                height: dims.h,
                transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`,
                transformOrigin: "0 0",
              }}
            >
              <img src={imageUrl} alt="" className="pointer-events-none block h-full w-full object-contain" draggable={false} />
              {overlayUrl && (
                <img
                  src={overlayUrl}
                  alt=""
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain"
                  draggable={false}
                />
              )}
              <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${dims.w} ${dims.h}`}>
                {renderStrokes.map((s, i) => (
                  <polyline
                    key={i}
                    points={s.pts.map((p) => `${p.x * dims.w},${p.y * dims.h}`).join(" ")}
                    fill="none"
                    stroke={s.positive ? "#34d399" : "#fb7185"}
                    strokeWidth={6 / view.s}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.85}
                  />
                ))}
              </svg>
            </div>
          )}

          {previewing && (
            <div className="pointer-events-none absolute right-2 top-2 flex items-center gap-1 rounded-md bg-black/55 px-2 py-1 text-[10px] text-emerald-300">
              <Loader2 className="h-3 w-3 animate-spin" /> 识别中…
            </div>
          )}

          {ready && (
            <div className="absolute bottom-2 left-2 flex items-center gap-1 rounded-lg bg-black/55 p-1 backdrop-blur-sm">
              <button onClick={() => zoomAt(1 / 1.4, dims.w / 2, dims.h / 2)} className="flex h-6 w-6 items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.12]" title="缩小">
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[38px] text-center text-[10px] tabular-nums text-slate-400">{zoomPct}%</span>
              <button onClick={() => zoomAt(1.4, dims.w / 2, dims.h / 2)} className="flex h-6 w-6 items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.12]" title="放大">
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => setViewBoth({ s: 1, tx: 0, ty: 0 })} disabled={view.s === 1} className="flex h-6 w-6 items-center justify-center rounded-md text-slate-300 hover:bg-white/[0.12] disabled:opacity-40" title="适应窗口">
                <Maximize className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <p className="mt-2 text-[11px] text-slate-500">
          在要<span className="text-emerald-400">保留</span>的部件上涂抹，右键涂抹要<span className="text-rose-400">排除</span>的区域。<span className="text-emerald-400">绿色高亮区</span>即为将抠出的范围 · 滚轮缩放，中键 / 空格+拖拽平移
        </p>
        {error && <div className="mt-2 rounded-lg bg-red-500/10 border border-red-500/20 px-2.5 py-1.5 text-[11px] text-red-300">{error}</div>}

        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            onClick={() => setStrokes((prev) => prev.slice(0, -1))}
            disabled={strokes.length === 0 || applying}
            className="flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.08] disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" /> 撤销
          </button>
          <button
            onClick={() => setStrokes([])}
            disabled={strokes.length === 0 || applying}
            className="flex items-center gap-1.5 rounded-lg bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.08] disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> 清空
          </button>
          <button
            onClick={apply}
            disabled={applying || !ready || strokes.length === 0}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-1.5 text-xs font-medium text-white shadow-lg shadow-emerald-500/20 disabled:opacity-40"
          >
            {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
            {applying ? "抠图中…" : "确定抠图"}
          </button>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
