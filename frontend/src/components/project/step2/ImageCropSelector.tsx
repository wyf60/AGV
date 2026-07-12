"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { X, Crop, Sparkles, Loader2 } from "lucide-react";

interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ImageCropSelectorProps {
  imageUrl: string;
  onCrop: (croppedBlob: Blob, region: CropRegion) => void;
  onCancel: () => void;
  loading?: boolean;
}

export function ImageCropSelector({ imageUrl, onCrop, onCancel, loading }: ImageCropSelectorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [dragging, setDragging] = useState(false);
  const [startPos, setStartPos] = useState<{ x: number; y: number } | null>(null);
  const [selection, setSelection] = useState<CropRegion | null>(null);
  const [imgNatural, setImgNatural] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [imgLoaded, setImgLoaded] = useState(false);

  const getRelativePos = useCallback((e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  }, []);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const pos = getRelativePos(e);
    setStartPos(pos);
    setDragging(true);
    setSelection(null);
  }, [getRelativePos]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragging || !startPos) return;
    const pos = getRelativePos(e);
    const x = Math.min(startPos.x, pos.x);
    const y = Math.min(startPos.y, pos.y);
    const width = Math.abs(pos.x - startPos.x);
    const height = Math.abs(pos.y - startPos.y);
    setSelection({ x, y, width, height });
  }, [dragging, startPos, getRelativePos]);

  const handleMouseUp = useCallback(() => {
    setDragging(false);
    if (selection && selection.width < 0.02 && selection.height < 0.02) {
      setSelection(null);
    }
  }, [selection]);

  useEffect(() => {
    const handleGlobalUp = () => setDragging(false);
    window.addEventListener("mouseup", handleGlobalUp);
    return () => window.removeEventListener("mouseup", handleGlobalUp);
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!selection) return;

    // Try to crop using canvas - load a fresh image with crossOrigin for canvas use
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("cors-load-failed"));
        // Add cache-bust to avoid cached non-CORS response
        const sep = imageUrl.includes("?") ? "&" : "?";
        el.src = `${imageUrl}${sep}_cors=1`;
      });

      const canvas = document.createElement("canvas");
      const sx = selection.x * img.naturalWidth;
      const sy = selection.y * img.naturalHeight;
      const sw = selection.width * img.naturalWidth;
      const sh = selection.height * img.naturalHeight;
      canvas.width = Math.max(1, Math.round(sw));
      canvas.height = Math.max(1, Math.round(sh));
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no-ctx");
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob) {
        onCrop(blob, selection);
        return;
      }
    } catch {
      // CORS failed - fallback: use the displayed image directly
    }

    // Fallback: try with the displayed img element (may taint canvas but worth trying)
    if (imgRef.current) {
      try {
        const img = imgRef.current;
        const canvas = document.createElement("canvas");
        const sx = selection.x * img.naturalWidth;
        const sy = selection.y * img.naturalHeight;
        const sw = selection.width * img.naturalWidth;
        const sh = selection.height * img.naturalHeight;
        canvas.width = Math.max(1, Math.round(sw));
        canvas.height = Math.max(1, Math.round(sh));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
          if (blob) {
            onCrop(blob, selection);
            return;
          }
        }
      } catch {
        // tainted canvas - fetch image as blob
      }
    }

    // Last resort: fetch image as blob and crop via createImageBitmap
    try {
      const resp = await fetch(imageUrl);
      const srcBlob = await resp.blob();
      const bmp = await createImageBitmap(srcBlob);
      const sx = Math.round(selection.x * bmp.width);
      const sy = Math.round(selection.y * bmp.height);
      const sw = Math.round(selection.width * bmp.width);
      const sh = Math.round(selection.height * bmp.height);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, sw);
      canvas.height = Math.max(1, sh);
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
        if (blob) onCrop(blob, selection);
      }
      bmp.close();
    } catch {
      // All methods failed - just pass region with a placeholder
      const placeholder = new Blob([], { type: "image/png" });
      onCrop(placeholder, selection);
    }
  }, [selection, imageUrl, onCrop]);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center" onClick={onCancel}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-4xl mx-4 rounded-2xl bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Crop className="h-4 w-4 text-emerald-500" />
            <h4 className="text-sm font-bold text-gray-800">框选区域生成细节</h4>
          </div>
          <button onClick={onCancel} className="text-gray-400 hover:text-gray-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-[11px] text-gray-400 mb-3">在图片上拖拽框选你想放大或生成细节的区域</p>

        {/* Image container with selection overlay */}
        <div
          ref={containerRef}
          className="relative w-full rounded-xl overflow-hidden bg-gray-100 select-none"
          style={{ cursor: "crosshair" }}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
        >
          {!imgLoaded && (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          )}
          <img
            ref={imgRef}
            src={imageUrl}
            alt={imgLoaded ? "" : "加载图片中..."}
            className={`w-full h-auto ${imgLoaded ? "" : "opacity-0 absolute"}`}
            onLoad={(e) => {
              const img = e.currentTarget;
              setImgNatural({ w: img.naturalWidth, h: img.naturalHeight });
              setImgLoaded(true);
            }}
            onError={() => setImgLoaded(true)}
            draggable={false}
          />

          {/* Dark overlay outside selection */}
          {selection && imgLoaded && (
            <>
              <div className="absolute inset-0 bg-black/40 pointer-events-none" />
              <div
                className="absolute border-2 border-emerald-400 bg-transparent pointer-events-none"
                style={{
                  left: `${selection.x * 100}%`,
                  top: `${selection.y * 100}%`,
                  width: `${selection.width * 100}%`,
                  height: `${selection.height * 100}%`,
                  boxShadow: "0 0 0 9999px rgba(0, 0, 0, 0.4)",
                  clipPath: "inset(0)",
                }}
              />
              <div
                className="absolute pointer-events-none"
                style={{
                  left: `${selection.x * 100}%`,
                  top: `${selection.y * 100}%`,
                  width: `${selection.width * 100}%`,
                  height: `${selection.height * 100}%`,
                }}
              >
                <div className="absolute inset-0 border-2 border-dashed border-white/60" />
                {/* Corner handles */}
                <div className="absolute -top-1 -left-1 w-2.5 h-2.5 bg-emerald-400 rounded-sm" />
                <div className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-sm" />
                <div className="absolute -bottom-1 -left-1 w-2.5 h-2.5 bg-emerald-400 rounded-sm" />
                <div className="absolute -bottom-1 -right-1 w-2.5 h-2.5 bg-emerald-400 rounded-sm" />
              </div>
            </>
          )}
        </div>

        {/* Selection info */}
        {selection && (
          <div className="mt-3 flex items-center justify-between">
            <span className="text-[10px] text-gray-500">
              已选区域: {Math.round(selection.width * imgNatural.w)}x{Math.round(selection.height * imgNatural.h)} px
              ({Math.round(selection.x * 100)}%, {Math.round(selection.y * 100)}%)
            </span>
            <button
              onClick={() => setSelection(null)}
              className="text-[10px] text-gray-400 hover:text-red-500"
            >
              清除选择
            </button>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 mt-4 pt-3 border-t border-gray-100">
          <button
            onClick={onCancel}
            className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
          >
            取消
          </button>
          <Button
            size="sm"
            disabled={!selection || loading}
            onClick={handleConfirm}
            className="rounded-lg bg-gradient-to-r from-emerald-500 to-teal-600 text-white text-sm font-medium px-4 py-2"
          >
            {loading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1.5 h-3.5 w-3.5" />}
            确认裁剪
          </Button>
        </div>
      </div>
    </div>
  );
}
