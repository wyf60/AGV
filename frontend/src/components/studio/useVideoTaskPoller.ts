"use client";

import { useEffect } from "react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";
import { api } from "@/lib/api";

/**
 * Global poller for async video generation tasks.
 *
 * Instead of polling inside the generation panel (which stops when the user
 * switches nodes), this scans ALL nodes for pending video tasks
 * (`genState === 'generating'` + a persisted `genTaskId`) and updates them
 * regardless of which node is selected. It also resumes tasks after a reload,
 * since `genTaskId` is persisted on the node.
 */
export function useVideoTaskPoller(intervalMs = 5000) {
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);

  useEffect(() => {
    let stopped = false;
    const inflight = new Set<string>();

    const tick = async () => {
      const nodes = useCanvasStore.getState().nodes;
      const pending = nodes.filter((n) => {
        const d = n.data as CanvasNodeData;
        return d.type === "video" && d.genState === "generating" && !!d.genTaskId;
      });

      await Promise.all(
        pending.map(async (n) => {
          const d = n.data as CanvasNodeData;
          const taskId = d.genTaskId as string;
          if (inflight.has(taskId)) return;
          inflight.add(taskId);
          try {
            const poll = await api.canvasPollTask(taskId);
            if (stopped) return;
            if (typeof poll.progress === "number" && poll.progress > 0) {
              updateNodeData(n.id, { genProgress: poll.progress } as Partial<CanvasNodeData>);
            }
            if (poll.status === "succeeded" && poll.videoUrl) {
              updateNodeData(n.id, {
                videoUrl: poll.videoUrl,
                source: "generated",
                generating: false,
                genState: "success",
                genError: null,
                genTaskId: undefined,
                genProgress: 100,
              } as Partial<CanvasNodeData>);
            } else if (poll.status === "failed") {
              updateNodeData(n.id, {
                generating: false,
                genState: "failed",
                genError: poll.error || "视频生成失败（模型调用未成功）",
                genTaskId: undefined,
              } as Partial<CanvasNodeData>);
            }
          } catch {
            // Network hiccup: leave as generating and retry on next tick.
          } finally {
            inflight.delete(taskId);
          }
        }),
      );
    };

    const id = setInterval(tick, intervalMs);
    tick();
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [updateNodeData, intervalMs]);
}
