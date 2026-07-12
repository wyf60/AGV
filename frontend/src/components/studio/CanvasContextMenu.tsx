"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Type,
  ImageIcon,
  Film,
  Scan,
  Grid3X3,
  Sparkles,
  Copy,
  Trash2,
  Link2,
  Lock,
  Group,
  Ungroup,
  Network,
  Workflow,
  Columns3,
  LayoutGrid,
} from "lucide-react";

export interface ContextMenuPosition {
  x: number;
  y: number;
  nodeId?: string;
  /** Which menu variant to show. Defaults to 'pane' / 'node'. */
  kind?: "pane" | "node" | "group" | "selection";
}

interface MenuItemDef {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  action: string;
}

interface CanvasContextMenuProps {
  position: ContextMenuPosition;
  onClose: () => void;
  onAction: (action: string, position: ContextMenuPosition) => void;
}

const ICON_CLASS = "h-4 w-4 text-slate-400";

const paneMenuItems: (MenuItemDef | "separator")[] = [
  { icon: <Type className={ICON_CLASS} />, label: "新建文本节点", shortcut: "T", action: "add-text" },
  { icon: <ImageIcon className={ICON_CLASS} />, label: "新建图片节点", shortcut: "I", action: "add-image" },
  { icon: <Film className={ICON_CLASS} />, label: "新建视频节点", shortcut: "V", action: "add-video" },
  "separator",
  { icon: <Scan className={ICON_CLASS} />, label: "适配视图", shortcut: "F", action: "fit-view" },
  { icon: <Grid3X3 className={ICON_CLASS} />, label: "切换网格", action: "toggle-grid" },
];

const nodeMenuItems: (MenuItemDef | "separator")[] = [
  { icon: <Sparkles className={ICON_CLASS} />, label: "生成", shortcut: "G", action: "generate" },
  "separator",
  { icon: <Copy className={ICON_CLASS} />, label: "复制节点", shortcut: "Ctrl+D", action: "duplicate" },
  { icon: <Group className={ICON_CLASS} />, label: "打组", shortcut: "Ctrl+G", action: "group" },
  { icon: <Trash2 className={ICON_CLASS} />, label: "删除节点", shortcut: "Del", action: "delete" },
  "separator",
  { icon: <Lock className={ICON_CLASS} />, label: "锁定/解锁", shortcut: "Ctrl+L", action: "toggle-lock" },
  { icon: <Link2 className={ICON_CLASS} />, label: "断开所有连线", action: "disconnect" },
];

// Right-click on a box-selection of multiple nodes.
const selectionMenuItems: (MenuItemDef | "separator")[] = [
  { icon: <Group className={ICON_CLASS} />, label: "打组", shortcut: "Ctrl+G", action: "group" },
  "separator",
  { icon: <Trash2 className={ICON_CLASS} />, label: "删除所选", shortcut: "Del", action: "delete-selection" },
];

// Right-click on an existing group node.
const groupMenuItems: (MenuItemDef | "separator")[] = [
  { icon: <Network className={ICON_CLASS} />, label: "树状排列", action: "arrange-tree" },
  { icon: <Workflow className={ICON_CLASS} />, label: "横向流动", action: "arrange-flow" },
  { icon: <Columns3 className={ICON_CLASS} />, label: "父列排列", action: "arrange-columns" },
  { icon: <LayoutGrid className={ICON_CLASS} />, label: "网格排列", action: "arrange-grid" },
  "separator",
  { icon: <Ungroup className={ICON_CLASS} />, label: "解散分组", action: "ungroup" },
  { icon: <Trash2 className={ICON_CLASS} />, label: "删除分组及内容", action: "delete" },
];

function clampPosition(x: number, y: number, menuW = 220, menuH = 260) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1920;
  const vh = typeof window !== "undefined" ? window.innerHeight : 1080;
  return {
    x: Math.min(x, vw - menuW - 8),
    y: Math.min(y, vh - menuH - 8),
  };
}

export function CanvasContextMenu({ position, onClose, onAction }: CanvasContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose],
  );

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as HTMLElement)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, handleKeyDown]);

  const items =
    position.kind === "selection"
      ? selectionMenuItems
      : position.kind === "group"
        ? groupMenuItems
        : position.nodeId
          ? nodeMenuItems
          : paneMenuItems;
  const clamped = clampPosition(position.x, position.y);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      <motion.div
        ref={menuRef}
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.12, ease: "easeOut" }}
        className="studio-obsidian-menu fixed z-[9999] min-w-[200px] rounded-xl p-1"
        style={{ left: clamped.x, top: clamped.y }}
      >
        {items.map((item, idx) => {
          if (item === "separator") {
            return <div key={`sep-${idx}`} className="my-1 h-px bg-white/[0.06]" />;
          }
          return (
            <button
              key={item.action}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-slate-200 transition-colors hover:bg-white/[0.06]"
              onClick={() => {
                onAction(item.action, position);
                onClose();
              }}
            >
              {item.icon}
              <span className="flex-1 text-left">{item.label}</span>
              {item.shortcut && (
                <span className="ml-4 text-xs text-slate-600">{item.shortcut}</span>
              )}
            </button>
          );
        })}
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}
