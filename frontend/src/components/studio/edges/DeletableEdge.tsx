"use client";

import { useRef, useState, useCallback, useEffect } from "react";
import {
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  type EdgeProps,
} from "@xyflow/react";
import { Scissors } from "lucide-react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";

const DWELL_MS = 1000; // hover this long before the scissors appears (liblib-style)
const HIDE_MS = 220; // grace period so moving cursor onto the button doesn't hide it

/**
 * Edge with a "cut" affordance: hover the line for ~1s and a scissors button
 * appears at the cursor. Click it to disconnect. (Matches liblib.tv behaviour.)
 */
export function DeletableEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  source,
  target,
}: EdgeProps) {
  const { screenToFlowPosition } = useReactFlow();
  const selectedNodeId = useCanvasStore((s) => s.selectedNodeId);
  const nodes = useCanvasStore((s) => s.nodes);
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const sourceId = String(source || "");
  const targetId = String(target || "");
  const isNodeRelated = !!selectedNodeId && (selectedNodeId === sourceId || selectedNodeId === targetId);
  const targetNode = nodes.find((node) => node.id === targetId);
  const isFailed = (targetNode?.data as CanvasNodeData | undefined)?.genState === "failed";
  const isActive = selected || isNodeRelated;
  const tone = isFailed ? "failed" : "normal";

  const [cutPos, setCutPos] = useState<{ x: number; y: number } | null>(null);
  const lastPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const dwellTimer = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (dwellTimer.current != null) { clearTimeout(dwellTimer.current); dwellTimer.current = null; }
    if (hideTimer.current != null) { clearTimeout(hideTimer.current); hideTimer.current = null; }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  const onPathMove = useCallback(
    (e: React.MouseEvent) => {
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      lastPos.current = p;
      if (hideTimer.current != null) { clearTimeout(hideTimer.current); hideTimer.current = null; }
      if (cutPos) return; // already shown — keep it fixed at the dwell point
      if (dwellTimer.current == null) {
        dwellTimer.current = window.setTimeout(() => {
          setCutPos({ ...lastPos.current });
          dwellTimer.current = null;
        }, DWELL_MS);
      }
    },
    [screenToFlowPosition, cutPos],
  );

  const scheduleHide = useCallback(() => {
    if (dwellTimer.current != null) { clearTimeout(dwellTimer.current); dwellTimer.current = null; }
    if (hideTimer.current != null) clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => {
      setCutPos(null);
      hideTimer.current = null;
    }, HIDE_MS);
  }, []);

  const keepVisible = useCallback(() => {
    if (hideTimer.current != null) { clearTimeout(hideTimer.current); hideTimer.current = null; }
  }, []);

  const cut = useCallback(() => {
    clearTimers();
    setCutPos(null);
    const s = useCanvasStore.getState();
    if (!s.edges.some((ed) => ed.id === id)) return;
    s._pushHistory();
    useCanvasStore.setState({
      edges: s.edges.filter((ed) => ed.id !== id),
      isDirty: true,
      saveStatus: "unsaved",
    });
  }, [id, clearTimers]);

  return (
    <>
      <path
        id={id}
        d={edgePath}
        fill="none"
        markerEnd={markerEnd}
        className={`agv-flow-edge-base ${isFailed ? "agv-flow-edge-base-failed" : ""}`}
      />
      {isActive && (
        <>
          <path
            d={edgePath}
            fill="none"
            className={`agv-flow-edge-glow agv-flow-edge-glow-${tone}`}
            aria-hidden="true"
          />
          <path
            d={edgePath}
            fill="none"
            className={`agv-flow-edge-sheen agv-flow-edge-sheen-${tone}`}
            aria-hidden="true"
          />
        </>
      )}
      {/* Invisible wide hit area so the thin line is easy to hover */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={22}
        style={{ cursor: "pointer", pointerEvents: "stroke" }}
        onMouseMove={onPathMove}
        onMouseLeave={scheduleHide}
      />
      {(cutPos || selected) && (
        <EdgeLabelRenderer>
          <button
            className="nodrag nopan flex h-7 w-7 items-center justify-center rounded-full border border-rose-400/40 bg-[#1c1020]/95 text-rose-300 shadow-lg shadow-black/40 backdrop-blur-md transition-colors hover:bg-rose-500/30 hover:text-rose-200"
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${(cutPos ? cutPos.x : (sourceX + targetX) / 2)}px, ${(cutPos ? cutPos.y : (sourceY + targetY) / 2)}px)`,
              pointerEvents: "all",
            }}
            title="断开连线"
            onMouseEnter={keepVisible}
            onMouseLeave={scheduleHide}
            onClick={(e) => { e.stopPropagation(); cut(); }}
          >
            <Scissors className="h-3.5 w-3.5" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
