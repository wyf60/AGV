"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  AlignStartVertical,
  AlignEndVertical,
  AlignCenterVertical,
  AlignStartHorizontal,
  AlignEndHorizontal,
  AlignCenterHorizontal,
  GalleryHorizontal,
  GalleryVertical,
  LayoutGrid,
  GitBranch,
  Trash2,
  Copy,
  Group,
  ChevronDown,
  Layers,
  Loader2,
} from "lucide-react";
import { useState, useRef, useEffect, useMemo } from "react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";
import { treeLayout, gridLayout } from "@/lib/canvas-utils";
import { api } from "@/lib/api";
import { toast } from "@/stores/toastStore";

export function BatchToolbar() {
  const selectedNodeIds = useCanvasStore((s) => s.selectedNodeIds);
  const alignSelected = useCanvasStore((s) => s.alignSelected);
  const distributeSelected = useCanvasStore((s) => s.distributeSelected);
  const duplicateSelected = useCanvasStore((s) => s.duplicateSelected);
  const groupSelectedNodes = useCanvasStore((s) => s.groupSelectedNodes);
  const nodes = useCanvasStore((s) => s.nodes);
  const addResultNode = useCanvasStore((s) => s.addResultNode);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [blending, setBlending] = useState(false);
  const layoutRef = useRef<HTMLDivElement>(null);

  const count = selectedNodeIds.length;
  const show = count >= 2;

  // Collect selected image nodes (with a URL) for Midjourney blend (2-5).
  const blendImages = useMemo(() => {
    const out: { id: string; url: string }[] = [];
    for (const id of selectedNodeIds) {
      const n = nodes.find((nd) => nd.id === id);
      if (!n) continue;
      const d = n.data as CanvasNodeData;
      if (d.type === "image" && d.imageUrl) out.push({ id, url: d.imageUrl });
    }
    return out;
  }, [selectedNodeIds, nodes]);

  const canBlend = blendImages.length >= 2 && blendImages.length <= 5;

  const handleBlend = async () => {
    if (!canBlend || blending) return;
    setBlending(true);
    try {
      const r = await api.canvasBlend(blendImages.map((b) => b.url));
      const url = r.imageUrl || r.resultUrl;
      if (!url) throw new Error("融合未返回结果");
      addResultNode(
        blendImages[0].id,
        "image",
        { imageUrl: url, source: "generated", ...(r.mjTaskId ? { mjTaskId: r.mjTaskId } : {}) } as Partial<CanvasNodeData>,
        "融合图",
      );
      toast.success("已完成多图融合");
    } catch (err: any) {
      toast.error(`融合失败：${err?.message || ""}`);
    } finally {
      setBlending(false);
    }
  };

  useEffect(() => {
    if (!layoutOpen) return;
    const handler = (e: MouseEvent) => {
      if (layoutRef.current && !layoutRef.current.contains(e.target as Node)) setLayoutOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [layoutOpen]);

  if (!show) return null;

  const handleAutoLayout = (type: "tree" | "grid") => {
    const store = useCanvasStore.getState();
    store._pushHistory();
    let updated;
    if (type === "tree") {
      updated = treeLayout(store.nodes as any, store.edges, {
        direction: "horizontal",
      });
    } else {
      updated = gridLayout(store.nodes as any);
    }
    useCanvasStore.setState({
      nodes: updated as any,
      isDirty: true,
      saveStatus: "unsaved",
    });
  };

  const handleBatchDelete = () => {
    const store = useCanvasStore.getState();
    store._pushHistory();
    const ids = new Set(store.selectedNodeIds);
    useCanvasStore.setState({
      nodes: store.nodes.filter((n) => !ids.has(n.id)),
      edges: store.edges.filter(
        (e) => !ids.has(e.source) && !ids.has(e.target),
      ),
      selectedNodeIds: [],
      selectedNodeId: null,
      isDirty: true,
      saveStatus: "unsaved",
    });
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: -10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        className="studio-obsidian-menu absolute top-3 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl px-2 py-1.5"
      >
        <span className="text-[10px] text-slate-500 mr-1">
          已选 {count} 项
        </span>

        <div className="h-4 w-px bg-white/[0.08]" />

        <div className="flex items-center gap-0.5 ml-1" title="对齐">
          <Btn
            icon={AlignStartVertical}
            tip="左对齐"
            onClick={() => alignSelected("left")}
          />
          <Btn
            icon={AlignCenterVertical}
            tip="水平居中"
            onClick={() => alignSelected("center-h")}
          />
          <Btn
            icon={AlignEndVertical}
            tip="右对齐"
            onClick={() => alignSelected("right")}
          />
          <Btn
            icon={AlignStartHorizontal}
            tip="顶对齐"
            onClick={() => alignSelected("top")}
          />
          <Btn
            icon={AlignCenterHorizontal}
            tip="垂直居中"
            onClick={() => alignSelected("center-v")}
          />
          <Btn
            icon={AlignEndHorizontal}
            tip="底对齐"
            onClick={() => alignSelected("bottom")}
          />
        </div>

        {count >= 3 && (
          <>
            <div className="h-4 w-px bg-white/[0.08]" />
            <div className="flex items-center gap-0.5">
              <Btn
                icon={GalleryHorizontal}
                tip="水平等距"
                onClick={() => distributeSelected("horizontal")}
              />
              <Btn
                icon={GalleryVertical}
                tip="垂直等距"
                onClick={() => distributeSelected("vertical")}
              />
            </div>
          </>
        )}

        <div className="h-4 w-px bg-white/[0.08]" />

        {/* Layout dropdown */}
        <div className="relative" ref={layoutRef}>
          <button
            onClick={() => setLayoutOpen(!layoutOpen)}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-200"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            排列
            <ChevronDown className={`h-3 w-3 transition-transform ${layoutOpen ? "rotate-180" : ""}`} />
          </button>
          {layoutOpen && (
            <div className="studio-obsidian-menu absolute top-full left-0 z-50 mt-1 w-32 rounded-xl p-1">
              <DropdownItem icon={LayoutGrid} label="宫格排列" onClick={() => { handleAutoLayout("grid"); setLayoutOpen(false); }} />
              <DropdownItem icon={GalleryHorizontal} label="水平排列" onClick={() => { distributeSelected("horizontal"); setLayoutOpen(false); }} />
              <DropdownItem icon={GalleryVertical} label="垂直排列" onClick={() => { distributeSelected("vertical"); setLayoutOpen(false); }} />
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-white/[0.08]" />

        <div className="flex items-center gap-0.5">
          <Btn icon={Copy} tip="创建副本" onClick={duplicateSelected} />
          <Btn
            icon={Trash2}
            tip="删除"
            onClick={handleBatchDelete}
            className="text-red-400 hover:bg-red-500/15"
          />
        </div>

        <div className="h-4 w-px bg-white/[0.08]" />

        {/* Group button */}
        <button
          onClick={groupSelectedNodes}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-cyan-100/[0.075] hover:text-cyan-100/78"
        >
          <Group className="h-3.5 w-3.5" />
          打组
        </button>

        {/* Blend (Midjourney multi-image fusion) */}
        {canBlend && (
          <>
            <div className="h-4 w-px bg-white/[0.08]" />
            <button
              onClick={handleBlend}
              disabled={blending}
              title="将 2-5 张图片融合为一张（Midjourney Blend）"
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-amber-300 transition-colors hover:bg-amber-500/15 disabled:opacity-50"
            >
              {blending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
              融合
            </button>
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function Btn({
  icon: Icon,
  tip,
  onClick,
  className = "",
}: {
  icon: any;
  tip: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      title={tip}
      className={`flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-slate-200 ${className}`}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

function DropdownItem({ icon: Icon, label, onClick }: { icon: any; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-200"
    >
      <Icon className="h-3.5 w-3.5" />
      {label}
    </button>
  );
}
