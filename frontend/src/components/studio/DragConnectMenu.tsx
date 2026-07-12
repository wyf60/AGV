"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import {
  Type,
  ImageIcon,
  Film,
  Scissors,
  Layers,
  AudioLines,
  FileText,
  Link2,
} from "lucide-react";

export type ConnectNodeType = "text" | "image" | "video";

interface DragConnectMenuProps {
  x: number;
  y: number;
  onPick: (type: ConnectNodeType) => void;
  onClose: () => void;
}

interface ItemDef {
  type: ConnectNodeType | null;
  icon: React.ReactNode;
  label: string;
  badge?: string;
  disabled?: boolean;
}

const ICON = "h-4 w-4";

const ITEMS: ItemDef[] = [
  { type: "text", icon: <Type className={`${ICON} text-cyan-100/78`} />, label: "文本" },
  { type: "image", icon: <ImageIcon className={`${ICON} text-emerald-400`} />, label: "图片" },
  { type: "video", icon: <Film className={`${ICON} text-amber-400`} />, label: "视频" },
  { type: null, icon: <Scissors className={`${ICON} text-slate-500`} />, label: "视频合成", badge: "Beta", disabled: true },
  { type: null, icon: <Layers className={`${ICON} text-cyan-400`} />, label: "导演台", badge: "NEW", disabled: true },
  { type: null, icon: <AudioLines className={`${ICON} text-slate-500`} />, label: "音频", disabled: true },
  { type: null, icon: <FileText className={`${ICON} text-slate-500`} />, label: "脚本", disabled: true },
  { type: null, icon: <Link2 className={`${ICON} text-slate-500`} />, label: "参考节点", disabled: true },
];

function clamp(x: number, y: number, w = 230, h = 380) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1920;
  const vh = typeof window !== "undefined" ? window.innerHeight : 1080;
  return { x: Math.min(x, vw - w - 8), y: Math.min(y, vh - h - 8) };
}

export function DragConnectMenu({ x, y, onPick, onClose }: DragConnectMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as HTMLElement)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // Defer so the mouseup that ended the connection doesn't immediately close us.
    const t = setTimeout(() => {
      document.addEventListener("mousedown", onDown);
      document.addEventListener("keydown", onKey);
    }, 0);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const pos = clamp(x, y);

  return createPortal(
    <motion.div
      ref={ref}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.12, ease: "easeOut" }}
      className="studio-obsidian-menu fixed z-[9999] min-w-[210px] rounded-xl p-1.5"
      style={{ left: pos.x, top: pos.y }}
    >
      <div className="px-2.5 py-1.5 text-[11px] font-medium text-slate-500">引用该节点生成</div>
      {ITEMS.map((item, idx) => (
        <button
          key={`${item.label}-${idx}`}
          disabled={item.disabled}
          onClick={() => {
            if (item.disabled || !item.type) return;
            onPick(item.type);
            onClose();
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition-colors ${
            item.disabled
              ? "cursor-not-allowed text-slate-600"
              : "text-slate-200 hover:bg-white/[0.06]"
          }`}
        >
          {item.icon}
          <span className="flex-1 text-left">{item.label}</span>
          {item.badge && (
            <span
              className={`rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                item.badge === "NEW"
                  ? "bg-cyan-500/15 text-cyan-300"
                  : "bg-white/[0.06] text-slate-500"
              }`}
            >
              {item.badge}
            </span>
          )}
        </button>
      ))}
    </motion.div>,
    document.body,
  );
}
