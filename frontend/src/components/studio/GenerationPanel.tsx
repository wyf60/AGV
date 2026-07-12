"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useReactFlow } from "@xyflow/react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkles,
  ChevronDown,
  ChevronUp,
  ImageIcon,
  Film,
  Type,
  Loader2,
  Settings2,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import {
  useCanvasStore,
  generateNodeId,
  type CanvasNodeData,
  type CanvasNodeType,
} from "@/stores/canvasStore";
import type { Node } from "@xyflow/react";
import { api } from "@/lib/api";

type GenerationMode =
  | "text2text"
  | "img2text"
  | "text2img"
  | "img2img"
  | "text2video"
  | "img2video";

interface UpstreamContext {
  texts: string[];
  images: string[];
}

const MODE_LABELS: Record<GenerationMode, { label: string; icon: any; desc: string }> = {
  text2text: { label: "文生文", icon: Type, desc: "AI 生成或润色文本" },
  img2text: { label: "图生文", icon: Type, desc: "根据图片生成文本描述" },
  text2img: { label: "文生图", icon: ImageIcon, desc: "根据文字生成图片" },
  img2img: { label: "图生图", icon: ImageIcon, desc: "基于参考图进行变换" },
  text2video: { label: "文生视频", icon: Film, desc: "根据文字生成视频" },
  img2video: { label: "图生视频", icon: Film, desc: "基于图片生成视频" },
};

const IMAGE_MODELS = [
  { id: "gpt-image", label: "GPT Image" },
  { id: "gemini-3-pro", label: "Gemini 3 Pro" },
  { id: "gemini-flash", label: "Gemini 3.1 Flash" },
];

const VIDEO_MODELS = [
  { id: "seedance-2.0", label: "Seedance 2.0" },
  { id: "seedance-2.0-fast", label: "Seedance Fast" },
];

const TEXT_MODELS = [
  { id: "claude-opus-4-7", label: "Claude Opus" },
  { id: "deepseek-v4-flash", label: "DeepSeek Flash" },
  { id: "gpt-5.5", label: "GPT 5.5" },
];

const BATCH_OPTIONS = [1, 2, 3, 4];

function getUpstreamContext(
  nodes: Node<CanvasNodeData>[],
  edges: { source: string; target: string }[],
  nodeId: string,
): UpstreamContext {
  const upstreamEdges = edges.filter((e) => e.target === nodeId);
  const texts: string[] = [];
  const images: string[] = [];

  for (const edge of upstreamEdges) {
    const sourceNode = nodes.find((n) => n.id === edge.source);
    if (!sourceNode) continue;
    const data = sourceNode.data as CanvasNodeData;
    if (data.type === "text" && data.content) {
      texts.push(data.content);
    } else if (data.type === "image" && data.imageUrl) {
      images.push(data.imageUrl);
    }
  }

  return { texts, images };
}

function detectMode(
  nodeType: CanvasNodeType,
  upstream: UpstreamContext,
): GenerationMode {
  if (nodeType === "text") {
    return upstream.images.length > 0 ? "img2text" : "text2text";
  }
  if (nodeType === "image") {
    return upstream.images.length > 0 ? "img2img" : "text2img";
  }
  return upstream.images.length > 0 ? "img2video" : "text2video";
}

type GenStatus = "idle" | "generating" | "polling" | "success" | "error";

export function GenerationPanel() {
  const {
    selectedNodeId,
    nodes,
    edges,
    addNode,
    updateNodeData,
  } = useCanvasStore();
  const { getViewport } = useReactFlow();

  const [prompt, setPrompt] = useState("");
  const [expanded, setExpanded] = useState(true);
  const [genStatus, setGenStatus] = useState<GenStatus>("idle");
  const [genError, setGenError] = useState<string | null>(null);
  const [genProgress, setGenProgress] = useState(0);
  const [batchCount, setBatchCount] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [selectedModel, setSelectedModel] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId],
  );

  const nodeData = selectedNode?.data as CanvasNodeData | undefined;
  const nodeType = nodeData?.type;

  const upstream = useMemo(
    () =>
      selectedNodeId
        ? getUpstreamContext(nodes, edges, selectedNodeId)
        : { texts: [], images: [] },
    [nodes, edges, selectedNodeId],
  );

  const mode = useMemo(
    () => (nodeType ? detectMode(nodeType, upstream) : null),
    [nodeType, upstream],
  );

  const modelOptions = useMemo(() => {
    if (!mode) return [];
    if (mode === "text2text" || mode === "img2text") return TEXT_MODELS;
    if (mode === "text2img" || mode === "img2img") return IMAGE_MODELS;
    return VIDEO_MODELS;
  }, [mode]);

  useEffect(() => {
    if (modelOptions.length > 0 && !modelOptions.find((m) => m.id === selectedModel)) {
      setSelectedModel(modelOptions[0].id);
    }
  }, [modelOptions, selectedModel]);

  // Reset status on node change
  useEffect(() => {
    setGenStatus("idle");
    setGenError(null);
    setGenProgress(0);
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, [selectedNodeId]);

  // Cleanup poll on unmount
  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const modeInfo = mode ? MODE_LABELS[mode] : null;

  const startPollTask = useCallback(
    (taskId: string, targetNodeId: string) => {
      setGenStatus("polling");
      setGenProgress(0);

      pollRef.current = setInterval(async () => {
        try {
          const poll = await api.canvasPollTask(taskId);

          if (poll.progress) {
            setGenProgress(poll.progress);
          }

          if (poll.status === "succeeded" && poll.videoUrl) {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
            updateNodeData(targetNodeId, {
              videoUrl: poll.videoUrl,
              source: "generated",
            });
            setGenStatus("success");
            setTimeout(() => setGenStatus("idle"), 3000);
          } else if (poll.status === "failed") {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
            setGenStatus("error");
            setGenError(poll.error || "视频生成失败");
          }
        } catch (err: any) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          setGenStatus("error");
          setGenError(err.message || "轮询失败");
        }
      }, 5000);
    },
    [updateNodeData],
  );

  const handleGenerate = useCallback(async () => {
    if (!selectedNodeId || !mode || genStatus === "generating" || genStatus === "polling") return;
    setGenStatus("generating");
    setGenError(null);
    setGenProgress(0);

    try {
      const contextTexts = upstream.texts.join("\n");
      const fullPrompt = contextTexts ? `${contextTexts}\n\n${prompt}` : prompt;

      const result = await api.canvasGenerate({
        mode,
        model: selectedModel,
        prompt: fullPrompt,
        referenceImages: upstream.images,
        batchCount,
        nodeId: selectedNodeId,
        canvasProjectId: useCanvasStore.getState().canvasId || "",
      });

      const isVideo = mode === "text2video" || mode === "img2video";

      if (batchCount === 1) {
        if (mode === "text2text" || mode === "img2text") {
          updateNodeData(selectedNodeId, { content: result.text || result.resultText || "" });
          setGenStatus("success");
          setTimeout(() => setGenStatus("idle"), 3000);
        } else if (mode === "text2img" || mode === "img2img") {
          updateNodeData(selectedNodeId, {
            imageUrl: result.imageUrl || result.resultUrl,
            source: "generated",
          });
          setGenStatus("success");
          setTimeout(() => setGenStatus("idle"), 3000);
        } else if (isVideo && result.taskId) {
          startPollTask(result.taskId, selectedNodeId);
        } else if (isVideo && result.videoUrl) {
          updateNodeData(selectedNodeId, { videoUrl: result.videoUrl, source: "generated" });
          setGenStatus("success");
          setTimeout(() => setGenStatus("idle"), 3000);
        }
      } else if (result.results && Array.isArray(result.results)) {
        const baseNode = selectedNode!;
        result.results.forEach((r: any, i: number) => {
          if (i === 0) {
            if (nodeType === "text") {
              updateNodeData(selectedNodeId, { content: r.text || r.resultText || "" });
            } else if (nodeType === "image") {
              updateNodeData(selectedNodeId, { imageUrl: r.imageUrl || r.resultUrl, source: "generated" });
            } else if (r.taskId) {
              startPollTask(r.taskId, selectedNodeId);
            }
          } else {
            const newId = generateNodeId(nodeType!);
            let newData: CanvasNodeData;
            if (nodeType === "text") {
              newData = { type: "text", label: `文本 ${i + 1}`, content: r.text || r.resultText || "" };
            } else if (nodeType === "image") {
              newData = { type: "image", label: `图片 ${i + 1}`, imageUrl: r.imageUrl || r.resultUrl, source: "generated" };
            } else {
              newData = { type: "video", label: `视频 ${i + 1}`, videoUrl: r.videoUrl || "", source: "generated" };
            }
            addNode({
              id: newId,
              type: nodeType!,
              position: { x: baseNode.position.x + i * 300, y: baseNode.position.y + 20 },
              data: newData,
            });
          }
        });
        if (nodeType !== "video") {
          setGenStatus("success");
          setTimeout(() => setGenStatus("idle"), 3000);
        }
      }
    } catch (err: any) {
      console.error("Generation failed:", err);
      setGenStatus("error");
      setGenError(err.message || "生成失败");
    }
  }, [
    selectedNodeId, mode, genStatus, prompt, selectedModel, upstream,
    batchCount, updateNodeData, addNode, selectedNode, nodeType, startPollTask,
  ]);

  if (!selectedNodeId || !nodeData || !mode || !modeInfo) return null;

  const ModeIcon = modeInfo.icon;
  const isGenerating = genStatus === "generating" || genStatus === "polling";

  return (
    <AnimatePresence>
      <motion.div
        key={selectedNodeId}
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 16, scale: 0.96 }}
        transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
        className="absolute bottom-5 left-1/2 z-50 -translate-x-1/2 w-[580px] max-w-[calc(100vw-140px)]"
      >
        <div className="rounded-2xl border border-white/[0.08] bg-[#141420]/95 shadow-2xl shadow-black/50 backdrop-blur-xl">
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.06]">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500/20 to-violet-500/20">
                <ModeIcon className="h-3.5 w-3.5 text-indigo-400" />
              </div>
              <div>
                <span className="text-xs font-semibold text-slate-200">{modeInfo.label}</span>
                <span className="ml-2 text-[10px] text-slate-500">{modeInfo.desc}</span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {/* Status indicator */}
              {genStatus === "success" && (
                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} className="mr-1">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                </motion.div>
              )}
              {genStatus === "error" && (
                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} className="mr-1">
                  <AlertCircle className="h-4 w-4 text-red-400" />
                </motion.div>
              )}
              <button
                onClick={() => setShowSettings(!showSettings)}
                className={`rounded-lg p-1.5 transition-colors ${
                  showSettings ? "bg-indigo-500/15 text-indigo-400" : "text-slate-500 hover:bg-white/[0.06] hover:text-slate-300"
                }`}
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <button
                onClick={() => setExpanded(!expanded)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-white/[0.06] hover:text-slate-300"
              >
                {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {expanded && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25 }}
                className="overflow-hidden"
              >
                {/* Settings */}
                <AnimatePresence>
                  {showSettings && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: "auto", opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden border-b border-white/[0.04]"
                    >
                      <div className="px-4 py-3 space-y-3">
                        <div>
                          <label className="text-[10px] font-medium uppercase tracking-wider text-slate-500 mb-2 block">
                            模型
                          </label>
                          <div className="flex flex-wrap gap-1.5">
                            {modelOptions.map((model) => (
                              <button
                                key={model.id}
                                onClick={() => setSelectedModel(model.id)}
                                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                                  selectedModel === model.id
                                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/30 shadow-sm shadow-indigo-500/10"
                                    : "bg-white/[0.04] text-slate-400 hover:bg-white/[0.08] hover:text-slate-300"
                                }`}
                              >
                                {model.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <label className="text-[10px] font-medium uppercase tracking-wider text-slate-500 mb-2 block">
                            批量生成
                          </label>
                          <div className="flex gap-1.5">
                            {BATCH_OPTIONS.map((n) => (
                              <button
                                key={n}
                                onClick={() => setBatchCount(n)}
                                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all ${
                                  batchCount === n
                                    ? "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-500/30"
                                    : "bg-white/[0.04] text-slate-400 hover:bg-white/[0.08]"
                                }`}
                              >
                                {n}x
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Upstream context */}
                {(upstream.texts.length > 0 || upstream.images.length > 0) && (
                  <div className="px-4 py-2 border-b border-white/[0.04]">
                    <span className="text-[10px] font-medium uppercase tracking-wider text-slate-600">上游输入</span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {upstream.texts.map((t, i) => (
                        <span key={`t-${i}`} className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 px-2 py-0.5 text-[10px] text-blue-300">
                          <Type className="h-2.5 w-2.5" />
                          {t.slice(0, 40)}{t.length > 40 && "..."}
                        </span>
                      ))}
                      {upstream.images.map((_, i) => (
                        <span key={`i-${i}`} className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                          <ImageIcon className="h-2.5 w-2.5" />
                          参考图 {i + 1}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Error display */}
                {genError && (
                  <div className="mx-4 mt-2 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-1.5 text-xs text-red-300">
                    {genError}
                  </div>
                )}

                {/* Video polling progress */}
                {genStatus === "polling" && (
                  <div className="mx-4 mt-2">
                    <div className="flex items-center gap-2 text-xs text-indigo-300">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>视频生成中 {genProgress > 0 ? `${genProgress}%` : "..."}</span>
                    </div>
                    <div className="mt-1.5 h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                      <motion.div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                        initial={{ width: "5%" }}
                        animate={{ width: `${Math.max(genProgress, 5)}%` }}
                        transition={{ duration: 0.5 }}
                      />
                    </div>
                  </div>
                )}

                {/* Prompt input */}
                <div className="px-4 py-3">
                  <div className="flex items-end gap-2">
                    <textarea
                      ref={textareaRef}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder={
                        mode === "text2img" || mode === "img2img"
                          ? "描述你想要的图片..."
                          : mode === "text2video" || mode === "img2video"
                          ? "描述你想要的视频..."
                          : "输入提示词或指令..."
                      }
                      rows={2}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                          e.preventDefault();
                          handleGenerate();
                        }
                      }}
                      className="
                        flex-1 resize-none rounded-xl border-0 bg-white/[0.04] px-3.5 py-2.5
                        text-sm text-slate-200 placeholder:text-slate-600
                        focus:bg-white/[0.07] focus:outline-none focus:ring-1 focus:ring-indigo-500/30
                        transition-colors
                      "
                    />
                    <button
                      onClick={handleGenerate}
                      disabled={isGenerating || (!prompt.trim() && upstream.texts.length === 0 && upstream.images.length === 0)}
                      className="
                        flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-xl
                        bg-gradient-to-br from-indigo-600 to-violet-600
                        text-white shadow-lg shadow-indigo-500/25
                        transition-all duration-200
                        hover:from-indigo-500 hover:to-violet-500 hover:shadow-indigo-500/40 hover:scale-105
                        disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100
                        active:scale-95
                      "
                    >
                      {isGenerating ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-[10px] text-slate-600">
                    <span>Ctrl+Enter 生成</span>
                    <span className="text-slate-500">
                      {selectedModel && modelOptions.find((m) => m.id === selectedModel)?.label}
                    </span>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
