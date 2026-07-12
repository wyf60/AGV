"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkles,
  Settings,
  History,
  X,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { useCanvasStore, type StudioTab } from "@/stores/canvasStore";
import { GenerateTab } from "./panel/GenerateTab";
import { PropertiesTab } from "./panel/PropertiesTab";
import { HistoryTab } from "./panel/HistoryTab";

const TABS: { id: StudioTab; label: string; icon: typeof Sparkles }[] = [
  { id: "generate", label: "生成", icon: Sparkles },
  { id: "properties", label: "属性", icon: Settings },
  { id: "history", label: "历史", icon: History },
];

export function StudioPanel() {
  const open = useCanvasStore((s) => s.studioPanelOpen);
  const activeTab = useCanvasStore((s) => s.activeStudioTab);
  const togglePanel = useCanvasStore((s) => s.toggleStudioPanel);
  const setTab = useCanvasStore((s) => s.setActiveStudioTab);
  const selectedNodes = useCanvasStore((s) => s.selectedNodeIds);
  const [collapsed, setCollapsed] = useState(false);

  const hasSelection = selectedNodes.length > 0;
  const showPanel = open && hasSelection;

  return (
    <>
      {/* Bottom floating panel */}
      <AnimatePresence>
        {showPanel && (
          <motion.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 flex flex-col rounded-2xl border border-white/[0.08] bg-[#0e0e18]/95 backdrop-blur-2xl shadow-2xl shadow-black/50"
            style={{ width: "min(680px, calc(100vw - 120px))" }}
          >
            {/* Tab bar */}
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/[0.06]">
              <div className="flex items-center gap-0.5">
                {TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => { setTab(tab.id); setCollapsed(false); }}
                      className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                        isActive
                          ? "bg-indigo-500/15 text-indigo-300"
                          : "text-slate-500 hover:bg-white/[0.04] hover:text-slate-300"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setCollapsed(!collapsed)}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-slate-300"
                  title={collapsed ? "展开" : "收起"}
                >
                  {collapsed ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                <button
                  onClick={togglePanel}
                  className="flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-slate-300"
                  title="关闭面板"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Tab content */}
            <AnimatePresence>
              {!collapsed && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  <div className="max-h-[320px] overflow-y-auto">
                    {activeTab === "generate" && <GenerateTab />}
                    {activeTab === "properties" && <PropertiesTab />}
                    {activeTab === "history" && <HistoryTab />}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating hint when no selection but panel is open */}
      {open && !hasSelection && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 rounded-xl border border-white/[0.06] bg-[#0e0e18]/80 backdrop-blur-xl px-5 py-3 text-center">
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Sparkles className="h-4 w-4 text-indigo-500/50" />
            选择一个节点开始创作
          </div>
        </div>
      )}
    </>
  );
}
