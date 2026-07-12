"use client";

import { useRef, useState, useEffect, useCallback } from "react";
import { Pencil, Circle, ArrowRight, Type, Eraser, Undo2, Redo2, Trash2, X, Check, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

type Tool = "pen" | "circle" | "arrow" | "text" | "eraser";

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  tool: Tool;
  color: string;
  lineWidth: number;
  points: Point[];
  text?: string;
}

interface ImageAnnotatorProps {
  imageUrl: string;
  onSubmit: (blob: Blob, editDescription: string) => void;
  onCancel: () => void;
  exporting?: boolean;
  initialDescription?: string;
}

const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#ffffff"];
const LINE_WIDTHS = [3, 6, 10];

export function ImageAnnotator({ imageUrl, onSubmit, onCancel, exporting, initialDescription = "" }: ImageAnnotatorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState("#ef4444");
  const [lineWidth, setLineWidth] = useState(6);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [redoStack, setRedoStack] = useState<Stroke[]>([]);
  const [drawing, setDrawing] = useState(false);
  const [currentStroke, setCurrentStroke] = useState<Stroke | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [textInput, setTextInput] = useState<{ x: number; y: number; value: string } | null>(null);
  const [scale, setScale] = useState(1);
  const [step, setStep] = useState<"annotate" | "describe">("annotate");
  const [editDescription, setEditDescription] = useState(initialDescription);

  useEffect(() => {
    let cancelled = false;
    // Load without crossOrigin for instant display (uses browser cache)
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
    const maxH = container.clientHeight - 120;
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

    for (const stroke of [...strokes, ...(currentStroke ? [currentStroke] : [])]) {
      drawStroke(ctx, stroke);
    }
  }, [strokes, currentStroke]);

  useEffect(() => { redraw(); }, [redraw]);

  function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (stroke.tool === "pen") {
      if (stroke.points.length < 2) { ctx.restore(); return; }
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.stroke();
    } else if (stroke.tool === "eraser") {
      if (stroke.points.length < 2) { ctx.restore(); return; }
      ctx.globalCompositeOperation = "destination-out";
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
      }
      ctx.lineWidth = stroke.lineWidth * 3;
      ctx.stroke();
      ctx.globalCompositeOperation = "source-over";
      // Redraw image underneath erased area would be complex;
      // for simplicity eraser just removes annotation strokes via undo
    } else if (stroke.tool === "circle") {
      if (stroke.points.length < 2) { ctx.restore(); return; }
      const p0 = stroke.points[0];
      const p1 = stroke.points[stroke.points.length - 1];
      const cx = (p0.x + p1.x) / 2;
      const cy = (p0.y + p1.y) / 2;
      const rx = Math.abs(p1.x - p0.x) / 2;
      const ry = Math.abs(p1.y - p0.y) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (stroke.tool === "arrow") {
      if (stroke.points.length < 2) { ctx.restore(); return; }
      const p0 = stroke.points[0];
      const p1 = stroke.points[stroke.points.length - 1];
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const headLen = stroke.lineWidth * 4;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p1.x - headLen * Math.cos(angle - Math.PI / 6), p1.y - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(p1.x - headLen * Math.cos(angle + Math.PI / 6), p1.y - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
    } else if (stroke.tool === "text" && stroke.text) {
      const fontSize = Math.max(24, stroke.lineWidth * 5);
      ctx.font = `bold ${fontSize}px sans-serif`;
      ctx.fillText(stroke.text, stroke.points[0].x, stroke.points[0].y);
    }
    ctx.restore();
  }

  function getCanvasPoint(e: React.MouseEvent): Point {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / scale,
      y: (e.clientY - rect.top) / scale,
    };
  }

  function handleMouseDown(e: React.MouseEvent) {
    if (tool === "text") {
      const pt = getCanvasPoint(e);
      setTextInput({ x: pt.x, y: pt.y, value: "" });
      return;
    }
    setDrawing(true);
    const pt = getCanvasPoint(e);
    setCurrentStroke({ tool, color, lineWidth, points: [pt] });
    setRedoStack([]);
  }

  function handleMouseMove(e: React.MouseEvent) {
    if (!drawing || !currentStroke) return;
    const pt = getCanvasPoint(e);
    if (tool === "pen" || tool === "eraser") {
      setCurrentStroke({ ...currentStroke, points: [...currentStroke.points, pt] });
    } else {
      setCurrentStroke({ ...currentStroke, points: [currentStroke.points[0], pt] });
    }
  }

  function handleMouseUp() {
    if (!drawing || !currentStroke) return;
    setDrawing(false);
    if (currentStroke.points.length >= 2) {
      setStrokes([...strokes, currentStroke]);
    }
    setCurrentStroke(null);
  }

  function handleTextConfirm() {
    if (!textInput || !textInput.value.trim()) {
      setTextInput(null);
      return;
    }
    const newStroke: Stroke = {
      tool: "text",
      color,
      lineWidth,
      points: [{ x: textInput.x, y: textInput.y }],
      text: textInput.value,
    };
    setStrokes([...strokes, newStroke]);
    setRedoStack([]);
    setTextInput(null);
  }

  function undo() {
    if (strokes.length === 0) return;
    const last = strokes[strokes.length - 1];
    setStrokes(strokes.slice(0, -1));
    setRedoStack([...redoStack, last]);
  }

  function redo() {
    if (redoStack.length === 0) return;
    const last = redoStack[redoStack.length - 1];
    setRedoStack(redoStack.slice(0, -1));
    setStrokes([...strokes, last]);
  }

  function clearAll() {
    setStrokes([]);
    setRedoStack([]);
  }

  function handleNextStep() {
    setStep("describe");
  }

  async function handleSubmit() {
    const img = imgRef.current;
    if (!img) return;

    try {
      const res = await fetch(imageUrl, { mode: "cors" });
      const fetchedBlob = await res.blob();
      const blobUrl = URL.createObjectURL(fetchedBlob);
      const cleanImg = new Image();
      cleanImg.onload = () => {
        const exportCanvas = document.createElement("canvas");
        exportCanvas.width = cleanImg.width;
        exportCanvas.height = cleanImg.height;
        const ctx = exportCanvas.getContext("2d")!;
        ctx.drawImage(cleanImg, 0, 0);
        for (const stroke of strokes) {
          drawStroke(ctx, stroke);
        }
        exportCanvas.toBlob((b) => {
          URL.revokeObjectURL(blobUrl);
          if (b) onSubmit(b, editDescription);
        }, "image/png");
      };
      cleanImg.onerror = () => {
        URL.revokeObjectURL(blobUrl);
        exportAnnotationsOnly();
      };
      cleanImg.src = blobUrl;
    } catch {
      exportAnnotationsOnly();
    }
  }

  function exportAnnotationsOnly() {
    const img = imgRef.current;
    if (!img) return;
    const exportCanvas = document.createElement("canvas");
    exportCanvas.width = img.naturalWidth || img.width;
    exportCanvas.height = img.naturalHeight || img.height;
    const ctx = exportCanvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    for (const stroke of strokes) {
      drawStroke(ctx, stroke);
    }
    exportCanvas.toBlob((b) => {
      if (b) onSubmit(b, editDescription);
    }, "image/png");
  }

  const tools: { id: Tool; icon: React.ReactNode; label: string }[] = [
    { id: "pen", icon: <Pencil className="h-4 w-4" />, label: "画笔" },
    { id: "circle", icon: <Circle className="h-4 w-4" />, label: "圆圈" },
    { id: "arrow", icon: <ArrowRight className="h-4 w-4" />, label: "箭头" },
    { id: "text", icon: <Type className="h-4 w-4" />, label: "文字" },
    { id: "eraser", icon: <Eraser className="h-4 w-4" />, label: "橡皮擦" },
  ];

  return (
    <div ref={containerRef} className="fixed inset-0 z-[70] flex flex-col bg-gray-900/95 backdrop-blur-sm">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700 shrink-0">
        <div className="flex items-center gap-1">
          {tools.map((t) => (
            <button
              key={t.id}
              onClick={() => setTool(t.id)}
              className={cn(
                "p-2 rounded-lg transition-colors",
                tool === t.id ? "bg-indigo-600 text-white" : "text-gray-300 hover:bg-gray-700"
              )}
              title={t.label}
            >
              {t.icon}
            </button>
          ))}

          <div className="w-px h-6 bg-gray-600 mx-2" />

          {COLORS.map((c) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              className={cn(
                "h-6 w-6 rounded-full border-2 transition-all",
                color === c ? "border-white scale-110" : "border-transparent hover:border-gray-400"
              )}
              style={{ backgroundColor: c }}
            />
          ))}

          <div className="w-px h-6 bg-gray-600 mx-2" />

          {LINE_WIDTHS.map((lw) => (
            <button
              key={lw}
              onClick={() => setLineWidth(lw)}
              className={cn(
                "p-2 rounded-lg transition-colors",
                lineWidth === lw ? "bg-gray-600 text-white" : "text-gray-400 hover:bg-gray-700"
              )}
              title={`粗细 ${lw}`}
            >
              <div className="w-5 flex items-center justify-center">
                <div className="rounded-full bg-current" style={{ width: lw * 2, height: lw * 2 }} />
              </div>
            </button>
          ))}

          <div className="w-px h-6 bg-gray-600 mx-2" />

          <button onClick={undo} disabled={strokes.length === 0} className="p-2 rounded-lg text-gray-300 hover:bg-gray-700 disabled:opacity-30" title="撤销">
            <Undo2 className="h-4 w-4" />
          </button>
          <button onClick={redo} disabled={redoStack.length === 0} className="p-2 rounded-lg text-gray-300 hover:bg-gray-700 disabled:opacity-30" title="重做">
            <Redo2 className="h-4 w-4" />
          </button>
          <button onClick={clearAll} disabled={strokes.length === 0} className="p-2 rounded-lg text-gray-300 hover:bg-gray-700 disabled:opacity-30" title="清除">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={onCancel}
            className="px-4 py-1.5 rounded-lg text-sm text-gray-300 hover:bg-gray-700 transition-colors"
          >
            取消
          </button>
          {step === "annotate" ? (
            <button
              onClick={handleNextStep}
              disabled={strokes.length === 0}
              className="px-4 py-1.5 rounded-lg text-sm bg-indigo-600 text-white hover:bg-indigo-700 transition-colors disabled:opacity-50 flex items-center gap-1.5"
            >
              <Check className="h-3.5 w-3.5" />
              下一步：填写修改描述
            </button>
          ) : (
            <button
              onClick={() => setStep("annotate")}
              className="px-4 py-1.5 rounded-lg text-sm text-gray-300 hover:bg-gray-700 transition-colors"
            >
              返回标注
            </button>
          )}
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
          <div className="relative">
            <canvas
              ref={canvasRef}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              className={cn(
                "rounded-lg shadow-2xl",
                tool === "text" ? "cursor-text" : tool === "eraser" ? "cursor-cell" : "cursor-crosshair"
              )}
            />
            {textInput && (
              <input
                autoFocus
                value={textInput.value}
                onChange={(e) => setTextInput({ ...textInput, value: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter") handleTextConfirm(); if (e.key === "Escape") setTextInput(null); }}
                onBlur={handleTextConfirm}
                className="absolute bg-transparent border-b-2 border-red-500 text-white text-lg font-bold outline-none min-w-[100px]"
                style={{
                  left: textInput.x * scale,
                  top: textInput.y * scale - 24,
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* Description panel (step 2) */}
      {step === "describe" && (
        <div className="shrink-0 border-t border-gray-700 bg-gray-800 px-6 py-4">
          <label className="block text-sm font-medium text-gray-200 mb-2">修改描述（告诉 AI 需要怎么改）</label>
          <textarea
            autoFocus
            value={editDescription}
            onChange={(e) => setEditDescription(e.target.value)}
            placeholder="例如：头部的帽子改为金色皇冠，面部表情改为微笑..."
            className="w-full h-20 rounded-lg bg-gray-900 border border-gray-600 text-gray-200 text-sm px-3 py-2 resize-none focus:outline-none focus:border-indigo-500 placeholder:text-gray-500"
          />
          <div className="flex items-center justify-between mt-3">
            <span className="text-xs text-gray-500">AI 将基于你的标注和描述重新生成图片</span>
            <button
              onClick={handleSubmit}
              disabled={exporting || !editDescription.trim()}
              className="px-5 py-2 rounded-lg text-sm bg-gradient-to-r from-indigo-500 to-purple-600 text-white font-medium hover:from-indigo-600 hover:to-purple-700 transition-all disabled:opacity-50 flex items-center gap-2"
            >
              {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
              提交修改
            </button>
          </div>
        </div>
      )}

      {/* Hint (step 1) */}
      {step === "annotate" && (
        <div className="text-center text-xs text-gray-500 pb-2">
          在图片上标注需要修改的区域，然后点击"下一步"填写修改描述
        </div>
      )}
    </div>
  );
}
