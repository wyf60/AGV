"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useReactFlow } from "@xyflow/react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Sparkles,
  ImageIcon,
  Film,
  Type,
  Loader2,
  ChevronDown,
  X,
  Maximize2,
  CheckCircle2,
  AlertCircle,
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

const FALLBACK_IMAGE_MODELS = [
  { id: "gpt-image", label: "GPT Image" },
  { id: "gemini-3-pro", label: "Gemini 3 Pro" },
  { id: "gemini-flash", label: "Gemini 3.1 Flash" },
];

const FALLBACK_VIDEO_MODELS = [
  { id: "seedance-2.0", label: "Seedance 2.0" },
  { id: "seedance-2.0-fast", label: "Seedance Fast" },
];

const FALLBACK_TEXT_MODELS = [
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
    if (data.type === "text" && data.content) texts.push(data.content);
    else if (data.type === "image" && data.imageUrl) images.push(data.imageUrl);
  }
  return { texts, images };
}

function detectMode(nodeType: CanvasNodeType, upstream: UpstreamContext): GenerationMode {
  if (nodeType === "text") return upstream.images.length > 0 ? "img2text" : "text2text";
  if (nodeType === "image") return upstream.images.length > 0 ? "img2img" : "text2img";
  return upstream.images.length > 0 ? "img2video" : "text2video";
}

type GenStatus = "idle" | "generating" | "polling" | "success" | "error";

const PROMPT_MIN_ROWS = 5;
const PROMPT_SCROLL_ROWS = 15;

export function GenerateTab() {
  const { selectedNodeId, nodes, edges, addNode, updateNodeData } = useCanvasStore();
  const { getViewport } = useReactFlow();

  const [genStatus, setGenStatus] = useState<GenStatus>("idle");
  const [genError, setGenError] = useState<string | null>(null);
  const [genProgress, setGenProgress] = useState(0);
  const [batchCount, setBatchCount] = useState(1);
  const [showOverlay, setShowOverlay] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const overlayTextareaRef = useRef<HTMLTextAreaElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Dynamic model loading from DB
  const [IMAGE_MODELS, setImageModels] = useState(FALLBACK_IMAGE_MODELS);
  const [VIDEO_MODELS, setVideoModels] = useState(FALLBACK_VIDEO_MODELS);
  const [TEXT_MODELS, setTextModels] = useState(FALLBACK_TEXT_MODELS);

  useEffect(() => {
    api.getActiveModels().then((models) => {
      if (!models || models.length === 0) return;
      const img = models.filter((m: any) => m.type === "image").map((m: any) => ({ id: m.id, label: m.label }));
      const vid = models.filter((m: any) => m.type === "video").map((m: any) => ({ id: m.id, label: m.label }));
      const txt = models.filter((m: any) => m.type === "text").map((m: any) => ({ id: m.id, label: m.label }));
      if (img.length > 0) setImageModels(img);
      if (vid.length > 0) setVideoModels(vid);
      if (txt.length > 0) setTextModels(txt);
    }).catch(() => {});
  }, []);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId],
  );

  const nodeData = selectedNode?.data as CanvasNodeData | undefined;
  const nodeType = nodeData?.type;

  const [prompt, setPrompt] = useState(nodeData?.prompt || "");
  const [selectedModel, setSelectedModel] = useState(nodeData?.lastModel || "");

  // Sync prompt/model from node creative memory when selection changes
  useEffect(() => {
    if (nodeData) {
      setPrompt(nodeData.prompt || "");
      setSelectedModel(nodeData.lastModel || "");
    } else {
      setPrompt("");
      setSelectedModel("");
    }
  }, [selectedNodeId]); // eslint-disable-line react-hooks/exhaustive-deps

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

  useEffect(() => {
    setGenStatus("idle");
    setGenError(null);
    setGenProgress(0);
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, [selectedNodeId]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // Save creative memory to node whenever prompt/model changes
  const saveMemory = useCallback(() => {
    if (!selectedNodeId) return;
    updateNodeData(selectedNodeId, {
      prompt,
      lastModel: selectedModel,
    } as Partial<CanvasNodeData>);
  }, [selectedNodeId, prompt, selectedModel, updateNodeData]);

  // Auto-grow textarea
  const adjustTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    const lineHeight = 22;
    const minH = PROMPT_MIN_ROWS * lineHeight;
    const maxH = PROMPT_SCROLL_ROWS * lineHeight;
    const scrollH = el.scrollHeight;
    if (scrollH <= maxH) {
      el.style.height = `${Math.max(minH, scrollH)}px`;
      el.style.overflowY = "hidden";
    } else {
      el.style.height = `${maxH}px`;
      el.style.overflowY = "auto";
    }
  }, []);

  useEffect(() => {
    adjustTextarea(textareaRef.current);
  }, [prompt, adjustTextarea]);

  const modeInfo = mode ? MODE_LABELS[mode] : null;

  const startPollTask = useCallback(
    (taskId: string, targetNodeId: string) => {
      setGenStatus("polling");
      setGenProgress(0);
      pollRef.current = setInterval(async () => {
        try {
          const poll = await api.canvasPollTask(taskId);
          if (poll.progress) setGenProgress(poll.progress);
          if (poll.status === "succeeded" && poll.videoUrl) {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
            updateNodeData(targetNodeId, { videoUrl: poll.videoUrl, source: "generated" });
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

    saveMemory();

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
          updateNodeData(selectedNodeId, { imageUrl: result.imageUrl || result.resultUrl, source: "generated" });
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
    batchCount, updateNodeData, addNode, selectedNode, nodeType, startPollTask, saveMemory,
  ]);

  const isGenerating = genStatus === "generating" || genStatus === "polling";
  const currentModelLabel = modelOptions.find((m) => m.id === selectedModel)?.label || "选择模型";

  // No node selected — empty state
  if (!selectedNodeId || !nodeData || !mode || !modeInfo) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500/10 mb-4">
          <Sparkles className="h-7 w-7 text-indigo-500/50" />
        </div>
        <p className="text-sm font-medium text-slate-400">选择一个节点开始创作</p>
        <p className="mt-1 text-xs text-slate-600">
          点击画布上的文本、图片或视频节点
        </p>
      </div>
    );
  }

  const ModeIcon = modeInfo.icon;

  return (
    <div className="flex h-full flex-col">
      {/* Mode header */}
      <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-white/[0.04]">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500/20 to-violet-500/20">
          <ModeIcon className="h-3.5 w-3.5 text-indigo-400" />
        </div>
        <div className="flex-1 min-w-0">
          <span className="text-xs font-semibold text-slate-200">{modeInfo.label}</span>
          <span className="ml-2 text-[10px] text-slate-500">{modeInfo.desc}</span>
        </div>
        {genStatus === "success" && (
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </motion.div>
        )}
        {genStatus === "error" && (
          <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }}>
            <AlertCircle className="h-4 w-4 text-red-400" />
          </motion.div>
        )}
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {/* Upstream context */}
        {(upstream.texts.length > 0 || upstream.images.length > 0) && (
          <div className="px-4 py-2.5 border-b border-white/[0.04]">
            <span className="text-[10px] font-medium uppercase tracking-wider text-slate-600">
              上游输入
            </span>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {upstream.texts.map((t, i) => (
                <span
                  key={`t-${i}`}
                  className="inline-flex items-center gap-1 rounded-md bg-blue-500/10 px-2 py-0.5 text-[10px] text-blue-300"
                >
                  <Type className="h-2.5 w-2.5" />
                  {t.slice(0, 30)}{t.length > 30 && "..."}
                </span>
              ))}
              {upstream.images.map((url, i) => (
                <div key={`i-${i}`} className="relative group">
                  <div className="h-10 w-10 rounded-md overflow-hidden border border-white/[0.08] bg-black/30">
                    <img src={url} alt="" className="h-full w-full object-cover" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Error display */}
        <AnimatePresence>
          {genError && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="mx-4 mt-2 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-300 flex items-start gap-2">
                <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                <span className="flex-1">{genError}</span>
                <button onClick={() => setGenError(null)} className="shrink-0 text-red-400/60 hover:text-red-300">
                  <X className="h-3 w-3" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Video polling progress */}
        {genStatus === "polling" && (
          <div className="mx-4 mt-3">
            <div className="flex items-center gap-2 text-xs text-indigo-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              <span>视频生成中 {genProgress > 0 ? `${genProgress}%` : "..."}</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500"
                initial={{ width: "5%" }}
                animate={{ width: `${Math.max(genProgress, 5)}%` }}
                transition={{ duration: 0.5 }}
              />
            </div>
          </div>
        )}

        {/* Prompt input area */}
        <div className="px-4 py-3">
          <div className="relative">
            <textarea
              ref={textareaRef}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onBlur={saveMemory}
              placeholder={
                mode === "text2img" || mode === "img2img"
                  ? "描述你想要的图片..."
                  : mode === "text2video" || mode === "img2video"
                  ? "描述你想要的视频..."
                  : "输入提示词或指令..."
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  handleGenerate();
                }
              }}
              className="w-full resize-none rounded-xl border-0 bg-white/[0.04] px-3.5 py-3 text-sm leading-[22px] text-slate-200 placeholder:text-slate-600 focus:bg-white/[0.07] focus:outline-none focus:ring-1 focus:ring-indigo-500/30 transition-colors"
              style={{ minHeight: `${PROMPT_MIN_ROWS * 22}px` }}
            />
            {/* Expand button for long prompts */}
            <button
              onClick={() => setShowOverlay(true)}
              className="absolute right-2 bottom-2 flex h-6 w-6 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-300"
              title="全屏编辑"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom toolbar — model/params/batch + generate button */}
      <div className="shrink-0 border-t border-white/[0.06] px-3 py-2.5">
        <div className="flex items-center gap-1.5 mb-2.5">
          {/* Model selector chip */}
          <div className="relative">
            <button
              onClick={() => setModelOpen(!modelOpen)}
              className="flex items-center gap-1 rounded-lg bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/[0.08]"
            >
              <span className="truncate max-w-[100px]">{currentModelLabel}</span>
              <ChevronDown className={`h-3 w-3 text-slate-500 transition-transform ${modelOpen ? "rotate-180" : ""}`} />
            </button>
            <AnimatePresence>
              {modelOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="absolute bottom-full left-0 mb-1 z-50 w-48 rounded-lg border border-white/[0.08] bg-[#1c1c2e] p-1 shadow-xl"
                >
                  {modelOptions.map((model) => (
                    <button
                      key={model.id}
                      onClick={() => { setSelectedModel(model.id); setModelOpen(false); }}
                      className={`flex w-full items-center rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                        selectedModel === model.id
                          ? "bg-indigo-500/15 text-indigo-300"
                          : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200"
                      }`}
                    >
                      {model.label}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Batch selector chip */}
          <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
            {BATCH_OPTIONS.map((n) => (
              <button
                key={n}
                onClick={() => setBatchCount(n)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-all ${
                  batchCount === n
                    ? "bg-indigo-500/20 text-indigo-300"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {n}x
              </button>
            ))}
          </div>
        </div>

        {/* Generate button */}
        <button
          onClick={handleGenerate}
          disabled={isGenerating || (!prompt.trim() && upstream.texts.length === 0 && upstream.images.length === 0)}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-2.5 text-sm font-medium text-white shadow-lg shadow-indigo-500/20 transition-all duration-200 hover:from-indigo-500 hover:to-violet-500 hover:shadow-indigo-500/30 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
        >
          {isGenerating ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{genStatus === "polling" ? "生成中..." : "处理中..."}</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              <span>生成</span>
            </>
          )}
        </button>
        <div className="mt-1.5 text-center text-[10px] text-slate-600">
          Ctrl+Enter 快捷生成
        </div>
      </div>

      {/* Full-screen prompt overlay */}
      <AnimatePresence>
        {showOverlay && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm"
            onClick={() => setShowOverlay(false)}
          >
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-[720px] max-w-[90vw] max-h-[80vh] rounded-2xl border border-white/[0.08] bg-[#141420] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-medium text-slate-200">编辑提示词</h3>
                <button
                  onClick={() => setShowOverlay(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white/[0.08] hover:text-slate-300"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                ref={overlayTextareaRef}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                autoFocus
                className="w-full h-[50vh] resize-none rounded-xl border border-white/[0.08] bg-white/[0.04] px-4 py-3 text-sm leading-relaxed text-slate-200 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500/30"
                placeholder="在此编辑完整的提示词..."
              />
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[10px] text-slate-600">{prompt.length} 字符</span>
                <button
                  onClick={() => setShowOverlay(false)}
                  className="rounded-lg bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
                >
                  完成
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
