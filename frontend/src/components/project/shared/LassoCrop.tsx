"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { Undo2, Trash2, X, Check, Loader2, Scissors } from "lucide-react";
import { cn } from "@/lib/utils";

interface Point {
  x: number;
  y: number;
}

interface LassoCropProps {
  imageUrl: string;
  onCrop: (blob: Blob) => void;
  onCancel: () => void;
  cropping?: boolean;
}

export function LassoCrop({ imageUrl, onCrop, onCancel, cropping }: LassoCropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [points, setPoints] = useState<Point[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [closed, setClosed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      setImgLoaded(true);
    };
    img.src = imageUrl;
    return () => { cancelled = true; };
  }, [imageUrl]);

  useEffect(() => {
    if (!imgLoaded || !canvasRef.current || !imgRef.current || !containerRef.current) return;
    const img = imgRef.current;
    const container = containerRef.current;
    const maxW = container.clientWidth - 32;
    const maxH = container.clientHeight - 100;
    const s = Math.min(maxW / img.width, maxH / img.height, 1);
    setScale(s);
    const canvas = canvasRef.current;
    canvas.width = img.width;
    canvas.height = img.height;
    canvas.style.width = `${img.width * s}px`;
    canvas.style.height = `${img.height * s}px`;
    redraw();
  }, [imgLoaded]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    if (points.length === 0) return;

    if (closed) {
      // Dim area outside selection
      ctx.save();
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Redraw image inside selection
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, 0, 0);
      ctx.restore();

      // Draw selection border
      ctx.strokeStyle = "#6366f1";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // Drawing path
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw points
      for (const pt of points) {
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Highlight start point for closing
      if (points.length > 2) {
        ctx.strokeStyle = "#22c55e";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, [points, closed]);

  useEffect(() => { redraw(); }, [redraw]);

  function getCanvasPoint(e: React.MouseEvent): Point {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
    };
  }

  function isNearStart(pt: Point): boolean {
    if (points.length < 3) return false;
    const start = points[0];
    const dist = Math.sqrt((pt.x - start.x) ** 2 + (pt.y - start.y) ** 2);
    return dist < 15 / scale;
  }

  function handleMouseDown(e: React.MouseEvent) {
    if (closed) return;
    const pt = getCanvasPoint(e);

    if (isNearStart(pt)) {
      setClosed(true);
      return;
    }

    if (!drawing) {
      setDrawing(true);
      setPoints([pt]);
    } else {
      setPoints([...points, pt]);
    }
  }

  function handleMouseMove(e: React.MouseEvent) {
    if (!drawing || closed) return;
    const pt = getCanvasPoint(e);
    // Freehand: add points as user drags
    if (e.buttons === 1) {
      const last = points[points.length - 1];
      const dist = Math.sqrt((pt.x - last.x) ** 2 + (pt.y - last.y) ** 2);
      if (dist > 5 / scale) {
        setPoints([...points, pt]);
      }
    }
  }

  function handleDoubleClick() {
    if (points.length > 2 && !closed) {
      setClosed(true);
    }
  }

  function resetSelection() {
    setPoints([]);
    setClosed(false);
    setDrawing(false);
  }

  async function handleCrop() {
    if (!closed || points.length < 3) return;

    try {
      // Fetch image as blob to avoid tainted canvas
      const res = await fetch(imageUrl, { mode: "cors" });
      const fetchedBlob = await res.blob();
      const blobUrl = URL.createObjectURL(fetchedBlob);

      const cleanImg = new Image();
      cleanImg.onload = () => {
        const outCanvas = document.createElement("canvas");
        outCanvas.width = cleanImg.width;
        outCanvas.height = cleanImg.height;
        const ctx = outCanvas.getContext("2d")!;

        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].y);
        }
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(cleanImg, 0, 0);

        const xs = points.map(p => p.x);
        const ys = points.map(p => p.y);
        const minX = Math.max(0, Math.floor(Math.min(...xs)));
        const minY = Math.max(0, Math.floor(Math.min(...ys)));
        const maxX = Math.min(cleanImg.width, Math.ceil(Math.max(...xs)));
        const maxY = Math.min(cleanImg.height, Math.ceil(Math.max(...ys)));
        const w = maxX - minX;
        const h = maxY - minY;

        const trimCanvas = document.createElement("canvas");
        trimCanvas.width = w;
        trimCanvas.height = h;
        const trimCtx = trimCanvas.getContext("2d")!;
        trimCtx.drawImage(outCanvas, minX, minY, w, h, 0, 0, w, h);

        trimCanvas.toBlob((blob) => {
          URL.revokeObjectURL(blobUrl);
          if (blob) onCrop(blob);
        }, "image/png");
      };
      cleanImg.onerror = () => {
        URL.revokeObjectURL(blobUrl);
      };
      cleanImg.src = blobUrl;
    } catch (err) {
      console.error("[LassoCrop] handleCrop failed:", err);
    }
  }

  return (
    <div ref={containerRef} className="fixed inset-0 z-[70] flex flex-col bg-gray-900/95 backdrop-blur-sm">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700 shrink-0">
        <div className="flex items-center gap-2">
          <Scissors className="h-4 w-4 text-indigo-400" />
          <span className="text-sm text-gray-200 font-medium">自由裁剪</span>
          <span className="text-xs text-gray-400 ml-2">
            {closed ? "已选定区域，点击确认裁剪" : points.length === 0 ? "点击/拖拽画出选择区域" : "继续画选区，双击或点击起点闭合"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={resetSelection}
            disabled={points.length === 0}
            className="p-2 rounded-lg text-gray-300 hover:bg-gray-700 disabled:opacity-30"
            title="重新框选"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            onClick={onCancel}
            className="px-4 py-1.5 rounded-lg text-sm text-gray-300 hover:bg-gray-700 transition-colors"
          >
            取消
          </button>
          <button
            onClick={handleCrop}
            disabled={!closed || cropping}
            className="px-4 py-1.5 rounded-lg text-sm bg-indigo-600 text-white hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center gap-1.5"
          >
            {cropping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            确认裁剪
          </button>
        </div>
      </div>

      {/* Canvas area */}
      <div className="flex-1 flex items-center justify-center overflow-auto p-4">
        {!imgLoaded ? (
          <div className="flex flex-col items-center gap-2 text-gray-400">
            <Loader2 className="h-8 w-8 animate-spin" />
            <span className="text-sm">加载图片...</span>
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onDoubleClick={handleDoubleClick}
            className="rounded-lg shadow-2xl cursor-crosshair"
          />
        )}
      </div>

      {/* Hint */}
      <div className="text-center text-xs text-gray-500 pb-2">
        按住鼠标拖拽自由画选区，松开后继续添加锚点，双击或点击起点闭合
      </div>
    </div>
  );
}
