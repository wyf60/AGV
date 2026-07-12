"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./studio.css";

import { useCanvasStore } from "@/stores/canvasStore";
import { StudioCanvas } from "@/components/studio/StudioCanvas";
import { LeftPanel } from "@/components/studio/LeftPanel";
import { Toolbar } from "@/components/studio/Toolbar";
import { api } from "@/lib/api";
import { Loader2, AlertTriangle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function StudioPage() {
  const params = useParams();
  const router = useRouter();
  const canvasId = params.id as string;
  const [loading, setLoading] = useState(true);
  const [projectName, setProjectName] = useState("未命名画布");
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const setCanvasData = useCanvasStore((s) => s.setCanvasData);
  const isDirty = useCanvasStore((s) => s.isDirty);
  const setSaveStatus = useCanvasStore((s) => s.setSaveStatus);
  const markSaved = useCanvasStore((s) => s.markSaved);

  const latestRef = useRef({
    nodes: useCanvasStore.getState().nodes,
    edges: useCanvasStore.getState().edges,
    viewport: useCanvasStore.getState().viewport,
    version: useCanvasStore.getState().version,
  });

  useEffect(() => {
    const unsub = useCanvasStore.subscribe((state) => {
      latestRef.current = {
        nodes: state.nodes,
        edges: state.edges,
        viewport: state.viewport,
        version: state.version,
      };
    });
    return unsub;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await api.getCanvasProject(canvasId);
        if (cancelled) return;
        setCanvasData({
          canvasId: data.id,
          nodes: data.nodes || [],
          edges: data.edges || [],
          viewport: data.viewport || { x: 0, y: 0, zoom: 1 },
          version: data.version || 1,
        });
        setProjectName(data.name || "未命名画布");
        setLoading(false);
      } catch (err: unknown) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "加载画布失败");
        setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [canvasId, setCanvasData]);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef(false);

  useEffect(() => {
    if (!isDirty || loading) return;

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

    saveTimerRef.current = setTimeout(async () => {
      if (isSavingRef.current) return;
      isSavingRef.current = true;
      const snap = latestRef.current;

      try {
        setSaveStatus("saving");
        const result = await api.saveCanvas(canvasId, {
          nodes: snap.nodes,
          edges: snap.edges,
          viewport: snap.viewport,
          version: snap.version,
        });
        markSaved(result.version);
        setSaveError(null);
      } catch (err: unknown) {
        setSaveStatus("error");
        setSaveError(err instanceof Error ? err.message : "保存失败");
        setTimeout(() => setSaveError(null), 5000);
      } finally {
        isSavingRef.current = false;
      }
    }, 2000);

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [isDirty, loading, canvasId, setSaveStatus, markSaved]);

  const handleRename = useCallback(
    async (name: string) => {
      setProjectName(name);
      try { await api.updateCanvasProject(canvasId, { name }); } catch {}
    },
    [canvasId],
  );

  if (loading) {
    return (
      <div className="agv-cinematic-page flex h-screen w-screen items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center gap-4"
        >
          <div className="relative">
            <div className="h-12 w-12 rounded-full border-2 border-cyan-100/20" />
            <Loader2 className="absolute inset-0 h-12 w-12 animate-spin text-cyan-100" />
          </div>
          <span className="text-sm text-slate-500">加载画布中...</span>
        </motion.div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="agv-cinematic-page flex h-screen w-screen items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center gap-4 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/10">
            <AlertTriangle className="h-7 w-7 text-red-400" />
          </div>
          <p className="text-red-400">{error}</p>
          <button
            onClick={() => router.push("/creative")}
            className="rounded-full border border-cyan-100/30 bg-cyan-100/18 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-cyan-100/25"
          >
            返回创意空间
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <div className="agv-cinematic-page fixed inset-0 text-slate-200">
        {/* Toolbar - always visible */}
        <Toolbar projectName={projectName} onRename={handleRename} />
        {/* Left panel - always visible */}
        <LeftPanel />

        {/* Canvas fills remaining space */}
        <div className="absolute bottom-0 left-0 right-0 top-11">
          <StudioCanvas />
        </div>

        {/* Save error toast */}
        <AnimatePresence>
          {saveError && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-2 text-xs text-red-300 backdrop-blur-sm"
            >
              {saveError}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </ReactFlowProvider>
  );
}
