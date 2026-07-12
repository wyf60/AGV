"use client";

import { useMemo } from "react";
import { motion } from "framer-motion";
import {
  Type,
  ImageIcon,
  Film,
  Link2,
  Box,
  Hash,
  Settings,
  Trash2,
  Copy,
} from "lucide-react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";

const TYPE_CONFIG: Record<string, { icon: any; label: string; color: string }> = {
  text: { icon: Type, label: "文本节点", color: "text-blue-400" },
  image: { icon: ImageIcon, label: "图片节点", color: "text-emerald-400" },
  video: { icon: Film, label: "视频节点", color: "text-amber-400" },
};

export function PropertiesTab() {
  const selectedNodeId = useCanvasStore((s) => s.selectedNodeId);
  const nodes = useCanvasStore((s) => s.nodes);
  const edges = useCanvasStore((s) => s.edges);
  const removeNode = useCanvasStore((s) => s.removeNode);
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId],
  );

  const nodeData = selectedNode?.data as CanvasNodeData | undefined;

  const connections = useMemo(() => {
    if (!selectedNodeId) return { incoming: [], outgoing: [] };
    const incoming = edges
      .filter((e) => e.target === selectedNodeId)
      .map((e) => {
        const src = nodes.find((n) => n.id === e.source);
        return { id: e.source, label: (src?.data as any)?.label || e.source, type: (src?.data as any)?.type };
      });
    const outgoing = edges
      .filter((e) => e.source === selectedNodeId)
      .map((e) => {
        const tgt = nodes.find((n) => n.id === e.target);
        return { id: e.target, label: (tgt?.data as any)?.label || e.target, type: (tgt?.data as any)?.type };
      });
    return { incoming, outgoing };
  }, [selectedNodeId, edges, nodes]);

  if (!selectedNode || !nodeData) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.04] mb-4">
          <Settings className="h-7 w-7 text-slate-600" />
        </div>
        <p className="text-sm font-medium text-slate-400">选择节点查看属性</p>
      </div>
    );
  }

  const config = TYPE_CONFIG[nodeData.type] || TYPE_CONFIG.text;
  const Icon = config.icon;

  return (
    <div className="h-full overflow-y-auto">
      {/* Node header */}
      <div className="px-4 py-3 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5">
          <div className={`flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.06] ${config.color}`}>
            <Icon className="h-4 w-4" />
          </div>
          <div className="flex-1 min-w-0">
            <input
              value={nodeData.label}
              onChange={(e) => updateNodeData(selectedNodeId!, { label: e.target.value } as Partial<CanvasNodeData>)}
              className="w-full bg-transparent text-sm font-medium text-slate-200 outline-none focus:ring-0 placeholder:text-slate-600"
              placeholder="节点名称"
            />
            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-600">
              <Hash className="h-2.5 w-2.5" />
              <span className="font-mono">{selectedNodeId?.slice(0, 16)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Info section */}
      <div className="px-4 py-3 space-y-3 border-b border-white/[0.06]">
        <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600">信息</div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">类型</span>
            <span className="text-slate-300">{config.label}</span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500">位置</span>
            <span className="text-slate-300 font-mono text-[10px]">
              {Math.round(selectedNode.position.x)}, {Math.round(selectedNode.position.y)}
            </span>
          </div>
          {nodeData.type === "text" && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">字数</span>
              <span className="text-slate-300">{nodeData.content?.length || 0}</span>
            </div>
          )}
          {nodeData.type === "image" && nodeData.source && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">来源</span>
              <span className="text-slate-300">
                {nodeData.source === "generated" ? "AI 生成" : nodeData.source === "upload" ? "上传" : "素材库"}
              </span>
            </div>
          )}
          {nodeData.type === "video" && nodeData.source && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">来源</span>
              <span className="text-slate-300">
                {nodeData.source === "generated" ? "AI 生成" : "上传"}
              </span>
            </div>
          )}
          {nodeData.lastModel && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">上次模型</span>
              <span className="text-slate-300">{nodeData.lastModel}</span>
            </div>
          )}
        </div>
      </div>

      {/* Connections */}
      {(connections.incoming.length > 0 || connections.outgoing.length > 0) && (
        <div className="px-4 py-3 space-y-2 border-b border-white/[0.06]">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600">连接</div>

          {connections.incoming.length > 0 && (
            <div>
              <span className="text-[10px] text-slate-500 mb-1 block">
                输入 ({connections.incoming.length})
              </span>
              {connections.incoming.map((c) => (
                <div key={c.id} className="flex items-center gap-1.5 py-1 text-xs text-slate-400">
                  <Link2 className="h-3 w-3 text-indigo-400/60" />
                  <span className="truncate">{c.label}</span>
                </div>
              ))}
            </div>
          )}
          {connections.outgoing.length > 0 && (
            <div>
              <span className="text-[10px] text-slate-500 mb-1 block">
                输出 ({connections.outgoing.length})
              </span>
              {connections.outgoing.map((c) => (
                <div key={c.id} className="flex items-center gap-1.5 py-1 text-xs text-slate-400">
                  <Link2 className="h-3 w-3 text-violet-400/60" />
                  <span className="truncate">{c.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Preview */}
      {nodeData.type === "image" && nodeData.imageUrl && (
        <div className="px-4 py-3 border-b border-white/[0.06]">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 mb-2">预览</div>
          <div className="rounded-lg overflow-hidden border border-white/[0.06] bg-black/20">
            <img src={nodeData.imageUrl} alt="" className="w-full object-contain max-h-48" />
          </div>
        </div>
      )}

      {nodeData.type === "video" && nodeData.videoUrl && (
        <div className="px-4 py-3 border-b border-white/[0.06]">
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 mb-2">预览</div>
          <div className="rounded-lg overflow-hidden border border-white/[0.06] bg-black/20">
            <video src={nodeData.videoUrl} controls className="w-full max-h-48" />
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="px-4 py-3">
        <div className="text-[10px] font-medium uppercase tracking-wider text-slate-600 mb-2">操作</div>
        <div className="flex gap-2">
          <button
            onClick={() => {
              if (selectedNodeId) removeNode(selectedNodeId);
            }}
            className="flex items-center gap-1.5 rounded-lg bg-red-500/10 px-3 py-1.5 text-xs text-red-400 transition-colors hover:bg-red-500/20"
          >
            <Trash2 className="h-3 w-3" />
            删除
          </button>
        </div>
      </div>
    </div>
  );
}
