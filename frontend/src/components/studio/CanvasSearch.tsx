"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useReactFlow } from "@xyflow/react";
import { motion } from "framer-motion";
import { Search, X, ChevronUp, ChevronDown } from "lucide-react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";

export function CanvasSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [matchIndex, setMatchIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const nodes = useCanvasStore((s) => s.nodes);
  const setSelectedNodeId = useCanvasStore((s) => s.setSelectedNodeId);
  const { setCenter, getZoom } = useReactFlow();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault();
        setOpen(true);
        setTimeout(() => inputRef.current?.focus(), 50);
      }
      if (e.key === "Escape" && open) {
        setOpen(false);
        setQuery("");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open]);

  const matches = useMemo(() => {
    if (!query.trim()) return [];
    const q = query.toLowerCase();
    return nodes.filter((n) => {
      const d = n.data as CanvasNodeData;
      if (d.label?.toLowerCase().includes(q)) return true;
      if (d.type === "text" && d.content?.toLowerCase().includes(q)) return true;
      if (d.prompt?.toLowerCase().includes(q)) return true;
      return false;
    });
  }, [query, nodes]);

  const goToMatch = useCallback(
    (index: number) => {
      if (matches.length === 0) return;
      const safeIdx =
        ((index % matches.length) + matches.length) % matches.length;
      setMatchIndex(safeIdx);
      const node = matches[safeIdx];
      setSelectedNodeId(node.id);
      setCenter(node.position.x + 140, node.position.y + 100, {
        zoom: Math.max(getZoom(), 0.8),
        duration: 400,
      });
    },
    [matches, setSelectedNodeId, setCenter, getZoom],
  );

  useEffect(() => {
    if (matches.length > 0) goToMatch(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  if (!open) return null;

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="studio-obsidian-menu absolute top-3 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl px-3 py-2"
    >
      <Search className="h-4 w-4 text-slate-500" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter")
            goToMatch(e.shiftKey ? matchIndex - 1 : matchIndex + 1);
          if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
          }
        }}
        placeholder="搜索节点..."
        className="w-48 bg-transparent text-sm text-slate-200 outline-none placeholder:text-slate-600"
        autoFocus
      />
      {query && (
        <span className="text-[11px] text-slate-500 whitespace-nowrap">
          {matches.length > 0
            ? `${matchIndex + 1}/${matches.length}`
            : "无结果"}
        </span>
      )}
      {matches.length > 1 && (
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => goToMatch(matchIndex - 1)}
            className="flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-white/[0.06]"
          >
            <ChevronUp className="h-3 w-3" />
          </button>
          <button
            onClick={() => goToMatch(matchIndex + 1)}
            className="flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-white/[0.06]"
          >
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>
      )}
      <button
        onClick={() => {
          setOpen(false);
          setQuery("");
        }}
        className="flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-white/[0.06]"
      >
        <X className="h-3 w-3" />
      </button>
    </motion.div>
  );
}
