"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import {
  connectSocket,
  subscribeToProject,
  unsubscribeFromProject,
  type PipelineProgressEvent,
  type NotificationEvent,
} from "@/lib/socket";
import { useAuth } from "@/contexts/AuthContext";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

interface PipelineStage {
  id: string;
  label: string;
  status: "done" | "running" | "pending" | "failed";
  detail?: string;
}

const PIPELINE_STAGE_LABELS: Record<string, string> = {
  bible: "编剧老赵·起草创作圣经",
  outline: "编剧老赵·规划全剧大纲",
  script: "剧本生成/解析",
  structurize: "剧本结构化分析",
  characters: "角色提取与分析",
  scenes: "场景提取",
  props: "道具提取",
  voice: "音色自动匹配",
  "char-images": "角色形象生成",
  "scene-images": "场景图生成",
  "prop-images": "道具图生成",
  storyboard: "分镜智能拆解",
  "shot-images": "分镜画面生成",
  "video-gen": "视频片段生成",
  compose: "自动剪辑合成",
};

const SCRIPT_STAGES = ["bible", "outline", "script", "structurize", "characters", "scenes", "props"];

const STAGE_ORDER = Object.keys(PIPELINE_STAGE_LABELS);

const REFRESH_TRIGGER_STAGES = new Set([
  "script",
  "structurize",
  "characters",
  "scenes",
  "props",
  "voice",
  "char-images",
  "scene-images",
  "prop-images",
  "storyboard",
]);

export function usePipelineProgress(projectId: string | null, onStageComplete?: (stage: string) => void) {
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  const [activeProjectId, setActiveProjectId] = useState<string | null>(projectId);
  const [visibleStageIds, setVisibleStageIds] = useState<string[]>(SCRIPT_STAGES);
  const [stages, setStages] = useState<PipelineStage[]>(() =>
    SCRIPT_STAGES.map((id) => ({
      id,
      label: PIPELINE_STAGE_LABELS[id],
      status: "pending" as const,
    }))
  );
  const [isComplete, setIsComplete] = useState(false);
  const [notifications, setNotifications] = useState<NotificationEvent[]>([]);
  const [currentStageStartTime, setCurrentStageStartTime] = useState<number>(0);
  const onStageCompleteRef = useRef(onStageComplete);
  onStageCompleteRef.current = onStageComplete;

  // Debounced invalidation: accumulate invalidation requests, fire once
  const invalidateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingInvalidateRef = useRef(false);

  const debouncedInvalidate = useCallback((pId: string) => {
    pendingInvalidateRef.current = true;
    if (invalidateTimerRef.current) return; // timer already running
    invalidateTimerRef.current = setTimeout(() => {
      invalidateTimerRef.current = null;
      if (pendingInvalidateRef.current) {
        pendingInvalidateRef.current = false;
        queryClient.invalidateQueries({ queryKey: ["project", pId] });
      }
    }, 800);
  }, [queryClient]);

  useEffect(() => {
    setActiveProjectId(projectId);
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !isAuthenticated) return;
    api.getPipelineProgress(projectId).then((data: any) => {
      if (data?.stages && Array.isArray(data.stages)) {
        const activeIds = data.stages
          .filter((s: any) => s.status === 'running' || s.status === 'done' || s.status === 'failed')
          .map((s: any) => s.id);
        const hasAdvancedStages = activeIds.some((id: string) => !SCRIPT_STAGES.includes(id));
        const newVisibleIds = hasAdvancedStages ? STAGE_ORDER : SCRIPT_STAGES;
        setVisibleStageIds(newVisibleIds);

        setStages(
          newVisibleIds.map((id) => {
            const remote = data.stages.find((rs: any) => rs.id === id);
            return {
              id,
              label: PIPELINE_STAGE_LABELS[id],
              status: remote?.status || 'pending',
              detail: remote?.detail,
            };
          })
        );
        const relevantStages = data.stages.filter((s: any) => newVisibleIds.includes(s.id));
        const allDone = relevantStages.length > 0 && relevantStages.every((s: any) => s.status === 'done');
        if (allDone) setIsComplete(true);
      }
    }).catch(() => {});
  }, [projectId, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;

    let sock: ReturnType<typeof connectSocket> | null = null;
    try {
      sock = connectSocket();
    } catch {
      return;
    }

    if (activeProjectId) {
      subscribeToProject(activeProjectId);
    }

    const progressHandler = (data: PipelineProgressEvent) => {
      if (!projectId && !activeProjectId) {
        setActiveProjectId(data.projectId);
      }
      if (projectId && data.projectId !== projectId) return;
      if (!projectId && activeProjectId && data.projectId !== activeProjectId) {
        setActiveProjectId(data.projectId);
        setVisibleStageIds(SCRIPT_STAGES);
        setStages(SCRIPT_STAGES.map((id) => ({
          id,
          label: PIPELINE_STAGE_LABELS[id],
          status: "pending" as const,
        })));
        setIsComplete(false);
      }

      if (data.status === "running") {
        setCurrentStageStartTime(Date.now());
      }

      setVisibleStageIds((prev) => {
        if (!prev.includes(data.stage) && STAGE_ORDER.includes(data.stage)) {
          const newIds = STAGE_ORDER;
          setStages(newIds.map((id) => ({
            id,
            label: PIPELINE_STAGE_LABELS[id],
            status: "pending" as const,
          })));
          return newIds;
        }
        return prev;
      });

      setStages((prev) => {
        if (!prev.find((s) => s.id === data.stage)) return prev;
        return prev.map((s) =>
          s.id === data.stage
            ? { ...s, status: data.status, detail: data.detail }
            : s
        );
      });

      if (data.status === "done" && REFRESH_TRIGGER_STAGES.has(data.stage)) {
        // Use debounced invalidation instead of direct refresh
        const targetId = projectId || data.projectId;
        if (targetId) {
          debouncedInvalidate(targetId);
        }
        onStageCompleteRef.current?.(data.stage);
      }
    };

    const notifHandler = (data: NotificationEvent) => {
      setNotifications((prev) => [...prev, data]);
    };

    const completeHandler = (data: { projectId: string }) => {
      if (!projectId || data.projectId === projectId) {
        setIsComplete(true);
        // Final invalidation on complete
        const targetId = projectId || data.projectId;
        if (targetId) {
          queryClient.invalidateQueries({ queryKey: ["project", targetId] });
          queryClient.invalidateQueries({ queryKey: ["projects"] });
        }
        onStageCompleteRef.current?.("complete");
      }
    };

    const scriptUpdatedHandler = (data: { projectId: string }) => {
      const targetId = projectId || data.projectId;
      if (targetId) {
        queryClient.invalidateQueries({ queryKey: ["project", targetId] });
      }
    };

    sock.on('pipeline:progress', progressHandler);
    sock.on('notification', notifHandler);
    sock.on('pipeline:complete', completeHandler);
    sock.on('script:updated', scriptUpdatedHandler);

    return () => {
      sock?.off('pipeline:progress', progressHandler);
      sock?.off('notification', notifHandler);
      sock?.off('pipeline:complete', completeHandler);
      sock?.off('script:updated', scriptUpdatedHandler);
      if (activeProjectId) {
        unsubscribeFromProject(activeProjectId);
      }
      if (invalidateTimerRef.current) {
        clearTimeout(invalidateTimerRef.current);
      }
    };
  }, [isAuthenticated, projectId, activeProjectId, queryClient, debouncedInvalidate]);

  const doneCount = stages.filter((s) => s.status === "done").length;
  const progress = Math.round((doneCount / stages.length) * 100);
  const currentStage = stages.find((s) => s.status === "running");
  const currentStageElapsed = currentStage ? Date.now() - currentStageStartTime : 0;

  return {
    stages,
    progress,
    doneCount,
    totalStages: stages.length,
    isComplete,
    currentStageElapsed,
    notifications,
    clearNotifications: () => setNotifications([]),
    pipelineProgress: currentStage
      ? { stage: currentStage.id, status: currentStage.status }
      : isComplete
        ? { stage: "done", status: "done" as const }
        : null,
  };
}

export function useSocket(projectId: string | null, onStageComplete?: (stage: string) => void) {
  return usePipelineProgress(projectId, onStageComplete);
}
