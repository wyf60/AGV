"use client";

import { useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  History,
  X,
  ImageIcon,
  Film,
  Type,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  useCanvasStore,
  generateNodeId,
  type CanvasNodeData,
} from "@/stores/canvasStore";

interface HistoryItem {
  id: string;
  nodeId: string;
  mode: string;
  model: string;
  prompt: string;
  status: string;
  resultUrl: string | null;
  resultText: string | null;
  errorMessage: string | null;
  durationMs: number | null;
  createdAt: string;
}

const MODE_ICONS: Record<string, any> = {
  text2text: Type,
  img2text: Type,
  text2img: ImageIcon,
  img2img: ImageIcon,
  text2video: Film,
  img2video: Film,
};

const MODE_LABELS: Record<string, string> = {
  text2text: "文生文",
  img2text: "图生文",
  text2img: "文生图",
  img2img: "图生图",
  text2video: "文生视频",
  img2video: "图生视频",
};

const STATUS_CONFIG: Record<string, { icon: any; color: string; label: string }> = {
  completed: { icon: CheckCircle2, color: "text-emerald-400", label: "成功" },
  failed: { icon: XCircle, color: "text-red-400", label: "失败" },
  running: { icon: Loader2, color: "text-amber-400", label: "运行中" },
};

interface HistoryPanelProps {
  open: boolean;
  onClose: () => void;
}

export function HistoryPanel({ open, onClose }: HistoryPanelProps) {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const canvasId = useCanvasStore((s) => s.canvasId);
  const addNode = useCanvasStore((s) => s.addNode);

  const loadHistory = useCallback(async () => {
    if (!canvasId) return;
    setLoading(true);
    try {
      const data = await api.getCanvasHistory(canvasId);
      setItems(data);
    } catch (err) {
      console.error("Failed to load history:", err);
    } finally {
      setLoading(false);
    }
  }, [canvasId]);

  useEffect(() => {
    if (open) loadHistory();
  }, [open, loadHistory]);

  const restoreToCanvas = useCallback(
    (item: HistoryItem) => {
      let nodeType: "text" | "image" | "video" = "text";
      let data: CanvasNodeData;

      if (item.mode.includes("img") && item.resultUrl) {
        nodeType = "image";
        data = {
          type: "image",
          label: `历史 ${item.mode}`,
          imageUrl: item.resultUrl,
          source: "generated",
        };
      } else if (item.mode.includes("video") && item.resultUrl) {
        nodeType = "video";
        data = {
          type: "video",
          label: `历史 ${item.mode}`,
          videoUrl: item.resultUrl,
          source: "generated",
        };
      } else {
        data = {
          type: "text",
          label: `历史 ${item.mode}`,
          content: item.resultText || item.prompt,
        };
      }

      const id = generateNodeId(nodeType);
      addNode({
        id,
        type: nodeType,
        position: { x: 200 + Math.random() * 400, y: 200 + Math.random() * 300 },
        data,
      });
    },
    [addNode],
  );

  const formatTime = (dateStr: string) => {
    const d = new Date(dateStr);
    return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  };

  const formatDuration = (ms: number | null) => {
    if (!ms) return "";
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, x: 300 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 300 }}
          transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
          className="absolute top-0 right-0 z-40 h-full w-[340px] border-l border-white/[0.06] bg-[#0e0e18]/95 backdrop-blur-xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06]">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-indigo-400" />
              <span className="text-sm font-medium text-slate-200">生成历史</span>
              <span className="rounded-full bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-500">
                {items.length}
              </span>
            </div>
            <button
              onClick={onClose}
              className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 hover:bg-white/[0.06] hover:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Content */}
          <div className="h-[calc(100%-49px)] overflow-y-auto p-3 space-y-2">
            {loading && (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="h-5 w-5 animate-spin text-indigo-500/50" />
              </div>
            )}

            {!loading && items.length === 0 && (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <History className="h-8 w-8 text-slate-700 mb-3" />
                <p className="text-sm text-slate-600">暂无生成记录</p>
              </div>
            )}

            {items.map((item) => {
              const ModeIcon = MODE_ICONS[item.mode] || Type;
              const statusCfg = STATUS_CONFIG[item.status] || STATUS_CONFIG.running;
              const StatusIcon = statusCfg.icon;
              const hasResult = item.resultUrl || item.resultText;

              return (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-lg border border-white/[0.06] bg-[#141420]/80 p-3 transition-colors hover:bg-[#181828]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-indigo-500/10">
                        <ModeIcon className="h-3 w-3 text-indigo-400" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] font-medium text-slate-300">
                            {MODE_LABELS[item.mode] || item.mode}
                          </span>
                          <StatusIcon
                            className={`h-3 w-3 ${statusCfg.color} ${
                              item.status === "running" ? "animate-spin" : ""
                            }`}
                          />
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-slate-600">
                          <span>{item.model}</span>
                          {item.durationMs && (
                            <>
                              <span>·</span>
                              <span>{formatDuration(item.durationMs)}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] text-slate-600">{formatTime(item.createdAt)}</span>
                      {hasResult && (
                        <button
                          onClick={() => restoreToCanvas(item)}
                          title="恢复到画布"
                          className="flex h-5 w-5 items-center justify-center rounded text-slate-600 hover:bg-indigo-500/10 hover:text-indigo-400"
                        >
                          <RotateCcw className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500 line-clamp-2">
                    {item.prompt}
                  </p>
                  {item.errorMessage && (
                    <p className="mt-1 text-[10px] text-red-400/70 line-clamp-1">
                      {item.errorMessage}
                    </p>
                  )}
                  {item.resultUrl && item.mode.includes("img") && (
                    <div className="mt-2 rounded overflow-hidden aspect-video bg-black/30">
                      <img
                        src={item.resultUrl}
                        alt=""
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
