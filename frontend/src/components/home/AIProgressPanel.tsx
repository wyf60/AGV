"use client";

import { useState, useEffect, useRef } from "react";
import { Sparkles, ChevronUp, ChevronDown, Check, Loader2, Clock, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePipelineProgress } from "@/hooks/useSocket";
import { useAuth } from "@/contexts/AuthContext";

const STEP_STAGE_IDS: Record<number, string[]> = {
  1: ["bible", "outline", "script", "structurize", "characters", "scenes", "props"],
  2: ["voice", "char-images", "scene-images", "prop-images"],
  3: ["storyboard", "shot-images"],
  4: ["video-gen", "compose"],
};

interface AIProgressPanelProps {
  projectId?: string | null;
  currentStep?: number;
}

export function AIProgressPanel({ projectId: externalProjectId, currentStep }: AIProgressPanelProps = {}) {
  const { isAuthenticated } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const dragging = useRef(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const panelRef = useRef<HTMLDivElement>(null);

  const { stages, progress, isComplete, currentStageElapsed } = usePipelineProgress(externalProjectId ?? null);

  const isRunning = stages.some((s) => s.status === "running");
  const hasDone = stages.some((s) => s.status === "done");

  const onDragStart = (e: React.MouseEvent) => {
    if (!panelRef.current) return;
    dragging.current = true;
    const rect = panelRef.current.getBoundingClientRect();
    dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const onMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      setDragPos({ x: ev.clientX - dragOffset.current.x, y: ev.clientY - dragOffset.current.y });
    };
    const onUp = () => {
      dragging.current = false;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  // 如果指定了 currentStep，只显示与当前步骤相关的阶段有活动时
  if (currentStep && !isRunning) {
    const relevantIds = STEP_STAGE_IDS[currentStep] || [];
    const hasRelevantActivity = stages.some(
      (s) => relevantIds.includes(s.id) && (s.status === "running" || s.status === "done")
    );
    if (!hasRelevantActivity) {
      return null;
    }
  }

  if (!isAuthenticated || dismissed || (!isRunning && !hasDone)) {
    return null;
  }

  const currentStage = stages.find((s) => s.status === "running");

  const panelStyle: React.CSSProperties = dragPos
    ? { left: dragPos.x, top: dragPos.y }
    : { right: 16, bottom: 64 };

  return (
    <div ref={panelRef} className="fixed z-30 w-56" style={panelStyle}>
      <div className="rounded-2xl border border-gray-200 bg-white shadow-xl overflow-hidden">
        {/* Header - drag handle */}
        <div
          onMouseDown={onDragStart}
          className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-indigo-50 to-purple-50 cursor-grab active:cursor-grabbing select-none"
        >
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-2 flex-1"
          >
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <span className="text-sm font-medium text-gray-800">
              {isComplete ? "AI 生成完成" : "AI 自动生成中"}
            </span>
          </button>
          <div className="flex items-center gap-2">
            <span className="text-xs text-indigo-600 font-medium">{progress}%</span>
            {isComplete && (
              <button
                onClick={() => setDismissed(true)}
                className="p-0.5 rounded hover:bg-gray-200/50"
              >
                <X className="h-3.5 w-3.5 text-gray-400" />
              </button>
            )}
            <button onClick={() => setExpanded(!expanded)}>
              {expanded ? (
                <ChevronDown className="h-4 w-4 text-gray-400" />
              ) : (
                <ChevronUp className="h-4 w-4 text-gray-400" />
              )}
            </button>
          </div>
        </div>

        {/* Progress bar */}
        <div className="h-1.5 bg-gray-100">
          <div
            className={cn(
              "h-full transition-all duration-500",
              isComplete
                ? "bg-green-500"
                : "bg-gradient-to-r from-indigo-500 to-purple-500"
            )}
            style={{ width: `${progress}%` }}
          />
        </div>

        {/* Running stage summary */}
        {currentStage && !isComplete && (
          <div className="px-4 py-2 border-b border-gray-100 bg-indigo-50/30">
            <div className="flex items-center justify-between">
              <span className="text-xs text-indigo-700 font-medium">
                {currentStage.label}
              </span>
              <ElapsedTimer startMs={currentStageElapsed} isRunning={!!currentStage} />
            </div>
            {currentStage.detail && (
              <p className="text-[10px] text-indigo-500 mt-0.5">{currentStage.detail}</p>
            )}
          </div>
        )}

        {/* Steps */}
        {expanded && (
          <div className="px-4 py-3 max-h-64 overflow-y-auto space-y-2">
            {stages.map((step) => (
              <div key={step.id} className="flex items-center gap-3">
                <div className="shrink-0">
                  {step.status === "done" && (
                    <div className="h-5 w-5 rounded-full bg-green-500 flex items-center justify-center">
                      <Check className="h-3 w-3 text-white" />
                    </div>
                  )}
                  {step.status === "running" && (
                    <Loader2 className="h-5 w-5 text-indigo-500 animate-spin" />
                  )}
                  {step.status === "failed" && (
                    <div className="h-5 w-5 rounded-full bg-red-500 flex items-center justify-center">
                      <X className="h-3 w-3 text-white" />
                    </div>
                  )}
                  {step.status === "pending" && (
                    <div className="h-5 w-5 rounded-full border-2 border-gray-200 flex items-center justify-center">
                      <Clock className="h-3 w-3 text-gray-300" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className={cn(
                    "text-xs",
                    step.status === "done" ? "text-gray-500" :
                    step.status === "running" ? "text-indigo-700 font-medium" :
                    step.status === "failed" ? "text-red-600 font-medium" :
                    "text-gray-400"
                  )}>
                    {step.label}
                  </p>
                  {step.detail && (
                    <p className="text-[10px] text-gray-400 truncate">{step.detail}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ElapsedTimer({ startMs, isRunning }: { startMs: number; isRunning: boolean }) {
  const [elapsed, setElapsed] = useState(startMs);
  const startRef = useRef(Date.now() - startMs);

  useEffect(() => {
    if (!isRunning) return;
    startRef.current = Date.now() - startMs;
    const interval = setInterval(() => {
      setElapsed(Date.now() - startRef.current);
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning, startMs]);

  const seconds = Math.floor(elapsed / 1000);
  if (seconds < 1) return null;

  return (
    <span className="text-[10px] text-gray-400 tabular-nums">
      {seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`}
    </span>
  );
}
