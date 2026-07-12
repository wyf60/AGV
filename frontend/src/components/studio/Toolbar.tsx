"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useReactFlow } from "@xyflow/react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Cloud,
  CloudOff,
  Loader2,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Scan,
} from "lucide-react";
import { useCanvasStore } from "@/stores/canvasStore";

interface ToolbarProps {
  projectName: string;
  onRename: (name: string) => void;
}

export function Toolbar({ projectName, onRename }: ToolbarProps) {
  const router = useRouter();
  const { zoomIn, zoomOut, fitView, getZoom } = useReactFlow();
  const saveStatus = useCanvasStore((s) => s.saveStatus);
  const canUndo = useCanvasStore((s) => s.canUndo);
  const canRedo = useCanvasStore((s) => s.canRedo);
  const undo = useCanvasStore((s) => s.undo);
  const redo = useCanvasStore((s) => s.redo);
  const [editing, setEditing] = useState(false);
  const [nameValue, setNameValue] = useState(projectName);
  const [zoom, setZoom] = useState(100);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNameValue(projectName);
  }, [projectName]);

  useEffect(() => {
    const interval = setInterval(() => {
      try { setZoom(Math.round(getZoom() * 100)); } catch {}
    }, 500);
    return () => clearInterval(interval);
  }, [getZoom]);

  const handleNameSubmit = () => {
    setEditing(false);
    if (nameValue.trim() && nameValue !== projectName) {
      onRename(nameValue.trim());
    } else {
      setNameValue(projectName);
    }
  };

  return (
    <div className="fixed left-0 right-0 top-0 z-30 flex h-11 items-center justify-between border-b border-white/10 bg-black/35 px-3 shadow-[0_10px_34px_rgba(0,0,0,0.22)] backdrop-blur-2xl">
      {/* Left: back + name */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          onClick={() => router.push("/creative")}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-white/45 transition-colors hover:bg-white/[0.08] hover:text-white"
          title="返回列表"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>

        <div className="h-4 w-px bg-white/10" />

        {editing ? (
          <input
            ref={inputRef}
            value={nameValue}
            onChange={(e) => setNameValue(e.target.value)}
            onBlur={handleNameSubmit}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleNameSubmit();
              if (e.key === "Escape") { setEditing(false); setNameValue(projectName); }
            }}
            className="h-7 min-w-[120px] max-w-[240px] rounded-md border border-cyan-100/25 bg-white/[0.07] px-2 text-sm text-white outline-none focus:ring-1 focus:ring-cyan-100/30"
            autoFocus
          />
        ) : (
          <button
            onClick={() => setEditing(true)}
            className="flex max-w-[240px] items-center gap-1.5 truncate rounded-md px-2 py-1 text-sm font-medium text-white/72 transition-colors hover:bg-white/[0.08] hover:text-white"
            title="点击重命名"
          >
            {projectName}
          </button>
        )}

        {/* Save status */}
        <div className="flex items-center gap-1 text-[10px]">
          {saveStatus === "saving" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-1 text-slate-500">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>保存中</span>
            </motion.div>
          )}
          {saveStatus === "saved" && (
            <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="flex items-center gap-1 text-emerald-500/70">
              <Cloud className="h-3 w-3" />
              <span>已保存</span>
            </motion.div>
          )}
          {saveStatus === "error" && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-1 text-red-400/70">
              <CloudOff className="h-3 w-3" />
              <span>保存失败</span>
            </motion.div>
          )}
        </div>
      </div>

      {/* Center: undo/redo + zoom controls */}
      <div className="flex items-center gap-1.5">
        <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.055] p-0.5 backdrop-blur-xl">
          <button
            onClick={undo}
            disabled={!canUndo}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/42 transition-colors hover:bg-white/[0.1] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            title="撤销 (Ctrl+Z)"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={redo}
            disabled={!canRedo}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/42 transition-colors hover:bg-white/[0.1] hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            title="重做 (Ctrl+Shift+Z)"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex items-center gap-0.5 rounded-full border border-white/10 bg-white/[0.055] p-0.5 backdrop-blur-xl">
          <button
            onClick={() => zoomOut({ duration: 200 })}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/42 transition-colors hover:bg-white/[0.1] hover:text-white"
            title="缩小"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[42px] text-center text-[11px] font-medium tabular-nums text-white/52">
            {zoom}%
          </span>
          <button
            onClick={() => zoomIn({ duration: 200 })}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/42 transition-colors hover:bg-white/[0.1] hover:text-white"
            title="放大"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <div className="mx-0.5 h-4 w-px bg-white/10" />
          <button
            onClick={() => fitView({ duration: 400 })}
            className="flex h-7 w-7 items-center justify-center rounded-full text-white/42 transition-colors hover:bg-white/[0.1] hover:text-white"
            title="适配视图 (F)"
          >
            <Scan className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Right: shortcuts hint */}
      <div className="flex items-center gap-2 text-[10px] text-white/28">
        <span>Del 删除</span>
        <span>F 适配</span>
        <span>双击创建</span>
      </div>
    </div>
  );
}
