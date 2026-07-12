"use client";

import { memo, useState, useRef, useEffect, useCallback } from "react";
import { Position, type NodeProps } from "@xyflow/react";
import { MagneticHandle } from "./MagneticHandle";
import { motion } from "framer-motion";
import { Type, Trash2, Copy, Loader2, AlertCircle } from "lucide-react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";
import { useConnectTilt, tiltStyle } from "./useConnectTilt";
import { useNodeBounce } from "./useNodeBounce";

function TextNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as unknown as CanvasNodeData & { type: "text" };
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const removeNode = useCanvasStore((s) => s.removeNode);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const { connectHover, tilt, cardRef } = useConnectTilt<HTMLDivElement>();
  const bounce = useNodeBounce(id);
  const [editingContent, setEditingContent] = useState(false);
  const [editingLabel, setEditingLabel] = useState(false);
  const [hovered, setHovered] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingContent && textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.setSelectionRange(
        textareaRef.current.value.length,
        textareaRef.current.value.length,
      );
    }
  }, [editingContent]);

  useEffect(() => {
    if (editingLabel && labelRef.current) {
      labelRef.current.focus();
      labelRef.current.select();
    }
  }, [editingLabel]);

  const isGenerating = nodeData.generating === true;
  const isFailed = nodeData.genState === "failed";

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

      <div
        ref={cardRef}
        className={`
          studio-obsidian-node relative min-w-[220px] max-w-[360px] rounded-xl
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
              松开连接到此卡
            </span>
          </div>
        )}
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-cyan-100/10">
              <Type className="h-3 w-3 text-cyan-100/72" />
            </div>
            {editingLabel ? (
              <input
                ref={labelRef}
                defaultValue={nodeData.label || "文本"}
                onBlur={(e) => {
                  setEditingLabel(false);
                  updateNodeData(id, { label: e.target.value || "文本" });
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
                {nodeData.label || "文本"}
              </span>
            )}
          </div>

          {/* Copy + delete — visible on hover */}
          <div className="flex items-center gap-0.5">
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

        {/* Content */}
        <div className="px-3 py-2.5">
          {editingContent ? (
            <textarea
              ref={textareaRef}
              defaultValue={nodeData.content || ""}
              onBlur={(e) => {
                setEditingContent(false);
                updateNodeData(id, { content: e.target.value });
              }}
              rows={4}
              className="w-full resize-none rounded-lg bg-white/[0.035] px-2.5 py-2 text-xs text-slate-200 outline-none ring-1 ring-cyan-100/16 placeholder:text-slate-600"
              placeholder="输入文本内容..."
            />
          ) : (
            <div
              onDoubleClick={() => setEditingContent(true)}
              className="min-h-[48px] cursor-text rounded-lg px-2.5 py-2 text-xs text-slate-300 leading-relaxed hover:bg-white/[0.03] transition-colors"
            >
              {nodeData.content || (
                <span className="text-slate-600 italic">双击编辑文本...</span>
              )}
            </div>
          )}
        </div>

        {/* Generating status */}
        {isGenerating && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 border-t border-white/[0.06] text-[11px] text-cyan-100/78">
            <Loader2 className="h-3 w-3 animate-spin" />
            <span>生成中...</span>
          </div>
        )}

        {/* Failed status */}
        {!isGenerating && isFailed && (
          <div className="flex items-start gap-1.5 px-3 py-1.5 border-t border-red-500/15 text-[11px] text-red-300">
            <AlertCircle className="h-3 w-3 shrink-0 mt-px" />
            <div className="min-w-0">
              <div className="font-medium">生成失败</div>
              {nodeData.genError && <div className="text-red-300/70 line-clamp-2">{nodeData.genError}</div>}
            </div>
          </div>
        )}

        {/* Shimmer bar for generating */}
        {isGenerating && <div className="h-0.5 w-full shimmer-bar" />}
      </div>

      <MagneticHandle
        type="source"
        position={Position.Right}
        className="!h-3 !w-3 !rounded-full !border-2 !border-cyan-100/35 !bg-[#070a0e]"
      />
    </motion.div>
  );
}

export const TextNode = memo(TextNodeInner);
