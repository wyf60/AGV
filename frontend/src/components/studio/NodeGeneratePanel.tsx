"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { NodeToolbar, Position, useReactFlow } from "@xyflow/react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Loader2,
  ChevronDown,
  ArrowUp,
  ImageIcon,
  Film,
  Type,
  AlertCircle,
  X,
  Maximize2,
  Plus,
  Search,
  Upload,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";
import { MentionEditor, type MentionEditorHandle, type MentionRefInfo, type MentionNavAction } from "./MentionEditor";
import {
  useCanvasStore,
  generateNodeId,
  type CanvasNodeData,
  type CanvasNodeType,
} from "@/stores/canvasStore";
import type { Node } from "@xyflow/react";
import { api } from "@/lib/api";
import { resolveUiModel } from "@/lib/modaiModels";

type GenerationMode = "text2text" | "img2text" | "text2img" | "img2img" | "text2video" | "img2video";

interface UpstreamContext { texts: string[]; images: string[] }

interface RefItem {
  nodeId: string;
  label: string;
  url: string;
  type: "image" | "video";
  fromUpstream: boolean;
  isUpload?: boolean;
}

const FALLBACK_IMAGE_MODELS = [
  { id: "gpt-image", label: "GPT Image" },
  { id: "gemini-3-pro", label: "Gemini 3 Pro" },
];
const FALLBACK_VIDEO_MODELS = [
  { id: "seedance-2.0", label: "Seedance 2.0" },
  { id: "seedance-2.0-fast", label: "Seedance Fast" },
];
const FALLBACK_TEXT_MODELS = [
  { id: "claude-opus-4-7", label: "Claude Opus" },
  { id: "deepseek-v4-flash", label: "DeepSeek Flash" },
];

const MAX_REF_IMAGE_BYTES = 10 * 1024 * 1024; // 10MB
const ACCEPTED_REF_IMAGE = "image/png,image/jpeg,image/webp,image/gif";

const VIDEO_ASPECT_OPTIONS = ["16:9", "9:16", "1:1"];
// Seedance accepts these durations; 15s is its long-form mode.
const VIDEO_DURATION_OPTIONS = [5, 8, 10, 15];
const VIDEO_RESOLUTION_OPTIONS = ["720p", "1080p"];
// Concrete pixel dimensions per resolution bucket (16:9 reference) so users see
// the actual output size, not just "1080p".
const VIDEO_RES_PX: Record<string, string> = { "720p": "1280×720", "1080p": "1920×1080" };
// Seedance outputs a fixed frame rate; shown for info (the gateway has no fps param).
const VIDEO_FPS = 24;

function getUpstreamContext(
  nodes: Node<CanvasNodeData>[], edges: { source: string; target: string }[], nodeId: string,
): UpstreamContext {
  const up = edges.filter((e) => e.target === nodeId);
  const texts: string[] = [], images: string[] = [];
  for (const edge of up) {
    const src = nodes.find((n) => n.id === edge.source);
    if (!src) continue;
    const d = src.data as CanvasNodeData;
    if (d.type === "text" && d.content) texts.push(d.content);
    else if (d.type === "image" && d.imageUrl) images.push(d.imageUrl);
  }
  return { texts, images };
}

function getUpstreamRefItems(
  nodes: Node<CanvasNodeData>[], edges: { source: string; target: string }[], nodeId: string,
): RefItem[] {
  const up = edges.filter((e) => e.target === nodeId);
  const items: RefItem[] = [];
  for (const edge of up) {
    const src = nodes.find((n) => n.id === edge.source);
    if (!src) continue;
    const d = src.data as CanvasNodeData;
    if (d.type === "image" && d.imageUrl) {
      items.push({ nodeId: src.id, label: d.label || "图片", url: d.imageUrl, type: "image", fromUpstream: true });
    } else if (d.type === "video" && d.videoUrl) {
      items.push({ nodeId: src.id, label: d.label || "视频", url: d.videoUrl, type: "video", fromUpstream: true });
    }
  }
  return items;
}

function detectMode(nodeType: CanvasNodeType, hasImages: boolean): GenerationMode {
  if (nodeType === "text") return hasImages ? "img2text" : "text2text";
  if (nodeType === "image") return hasImages ? "img2img" : "text2img";
  return hasImages ? "img2video" : "text2video";
}

// ── @ Mention Popover ──
function AtMentionPopover({
  nodes,
  selfId,
  excludeIds,
  onSelect,
  onClose,
  onUpload,
  currentRefs,
  onSelectRef,
}: {
  nodes: Node<CanvasNodeData>[];
  selfId: string;
  excludeIds: Set<string>;
  onSelect: (node: Node<CanvasNodeData>) => void;
  onClose: () => void;
  onUpload?: () => void;
  currentRefs?: RefItem[];
  onSelectRef?: (ref: RefItem, index: number) => void;
}) {
  const [filter, setFilter] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as HTMLElement)) onClose();
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose]);

  const candidates = useMemo(() => {
    return nodes.filter((n) => {
      if (n.id === selfId) return false;
      const d = n.data as CanvasNodeData;
      if (d.type !== "image" && d.type !== "video") return false;
      if (d.type === "image" && !(d as any).imageUrl) return false;
      if (d.type === "video" && !(d as any).videoUrl) return false;
      if (excludeIds.has(n.id)) return false;
      if (filter) {
        const label = (d.label || "").toLowerCase();
        return label.includes(filter.toLowerCase());
      }
      return true;
    });
  }, [nodes, selfId, excludeIds, filter]);

  return (
    <div
      ref={popRef}
      className="studio-obsidian-menu absolute left-0 bottom-full mb-1 z-[60] w-64 max-h-64 overflow-hidden rounded-xl"
    >
      <div className="flex items-center gap-1.5 px-2.5 py-2 border-b border-white/[0.06]">
        <Search className="h-3 w-3 text-slate-500" />
        <input
          ref={inputRef}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="搜索节点..."
          className="flex-1 bg-transparent text-xs text-slate-200 placeholder:text-slate-600 outline-none"
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter" && candidates.length > 0) onSelect(candidates[0]);
          }}
        />
      </div>
      {currentRefs && currentRefs.length > 0 && onSelectRef && (
        <div className="border-b border-white/[0.06] p-1">
          <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-600">引用当前参考图</div>
          <div className="max-h-32 overflow-y-auto">
            {currentRefs.map((ref, i) => (
              <button
                key={ref.nodeId}
                onClick={() => { onSelectRef(ref, i); onClose(); }}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
              >
                <div className="relative h-8 w-8 shrink-0 rounded-md overflow-hidden border border-white/[0.08] bg-black/30">
                  {ref.type === "image" ? (
                    <img src={ref.url} alt="" className="h-full w-full object-cover" draggable={false} />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center"><Film className="h-3.5 w-3.5 text-amber-400/60" /></div>
                  )}
                  <span className="absolute top-0 left-0 rounded-br bg-cyan-100/18 px-1 text-[8px] font-bold leading-tight text-cyan-50/85">{i + 1}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-slate-300 truncate">{ref.type === "image" ? "图片" : "视频"}{i + 1}</div>
                  <div className="text-[10px] text-slate-600 truncate">{ref.label}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
      {onUpload && (
        <button
          onClick={() => { onUpload(); onClose(); }}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-cyan-100/72 transition-colors hover:bg-cyan-100/[0.075] border-b border-white/[0.06]"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>上传本地图片作为参考</span>
        </button>
      )}
      <div className="overflow-y-auto max-h-48 p-1">
        {currentRefs && currentRefs.length > 0 && candidates.length > 0 && (
          <div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-slate-600">添加画布节点为参考</div>
        )}
        {candidates.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-slate-600">
            无可用画布图片/视频节点{onUpload ? "，可上传本地图片" : ""}
          </div>
        ) : (
          candidates.map((n) => {
            const d = n.data as CanvasNodeData;
            const url = d.type === "image" ? (d as any).imageUrl : (d as any).videoUrl;
            const isImg = d.type === "image";
            return (
              <button
                key={n.id}
                onClick={() => onSelect(n)}
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/[0.06]"
              >
                <div className="h-8 w-8 shrink-0 rounded-md overflow-hidden border border-white/[0.08] bg-black/30">
                  {isImg ? (
                    <img src={url} alt="" className="h-full w-full object-cover" draggable={false} />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center"><Film className="h-3.5 w-3.5 text-amber-400/60" /></div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-slate-300 truncate">{d.label || (isImg ? "图片" : "视频")}</div>
                  <div className="text-[10px] text-slate-600 truncate">{n.id}</div>
                </div>
                {isImg ? (
                  <ImageIcon className="h-3 w-3 shrink-0 text-emerald-400/50" />
                ) : (
                  <Film className="h-3 w-3 shrink-0 text-amber-400/50" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Inline @ mention popover (controlled by the editor) ──
type AtMentionOption =
  | { kind: "ref"; ref: RefItem; index: number }
  | { kind: "node"; node: Node<CanvasNodeData> };

function InlineMentionPopover({
  options,
  highlight,
  query,
  onHover,
  onPick,
  refMentionLabel,
}: {
  options: AtMentionOption[];
  highlight: number;
  query: string;
  onHover: (i: number) => void;
  onPick: (opt: AtMentionOption) => void;
  refMentionLabel: (ref: RefItem, index: number) => string;
}) {
  return (
    <div className="studio-obsidian-menu absolute left-3 bottom-full mb-1 z-[60] w-64 max-h-64 overflow-hidden rounded-xl">
      <div className="flex items-center justify-between gap-1.5 border-b border-white/[0.06] px-2.5 py-1.5">
        <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
          引用参考{query ? ` · ${query}` : ""}
        </span>
        <span className="text-[9px] text-slate-600">↑↓ 选择 · ↵ 确认 · esc 关闭</span>
      </div>
      <div className="max-h-52 overflow-y-auto p-1">
        {options.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-slate-600">
            无匹配项{query ? "" : "，点 + 添加或上传参考图"}
          </div>
        ) : (
          options.map((opt, i) => {
            const isImg = opt.kind === "ref" ? opt.ref.type === "image" : (opt.node.data as CanvasNodeData).type === "image";
            const url = opt.kind === "ref" ? opt.ref.url : ((opt.node.data as CanvasNodeData) as any)[isImg ? "imageUrl" : "videoUrl"];
            const title = opt.kind === "ref" ? refMentionLabel(opt.ref, opt.index) : ((opt.node.data as CanvasNodeData).label || (isImg ? "图片" : "视频"));
            const sub = opt.kind === "ref" ? opt.ref.label : "添加为参考";
            const active = i === highlight;
            return (
              <button
                key={opt.kind === "ref" ? `r-${opt.ref.nodeId}-${opt.index}` : `n-${opt.node.id}`}
                onMouseEnter={() => onHover(i)}
                onMouseDown={(e) => { e.preventDefault(); onPick(opt); }}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${active ? "bg-cyan-100/10 text-cyan-50/85" : "hover:bg-white/[0.06]"}`}
              >
                <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-md border border-white/[0.08] bg-black/30">
                  {isImg && url ? (
                    <img src={url} alt="" className="h-full w-full object-cover" draggable={false} />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center"><Film className="h-3.5 w-3.5 text-amber-400/60" /></div>
                  )}
                  {opt.kind === "ref" && (
                    <span className="absolute left-0 top-0 rounded-br bg-cyan-100/18 px-1 text-[8px] font-bold leading-tight text-cyan-50/85">{opt.index + 1}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-slate-300">{title}</div>
                  <div className="truncate text-[10px] text-slate-600">{sub}</div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Small parameter dropdown (aspect ratio / duration / resolution) ──
function ParamSelect<T extends string | number>({
  value,
  options,
  format,
  onChange,
}: {
  value: T;
  options: T[];
  format: (v: T) => string;
  onChange: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as HTMLElement)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="studio-glass-control flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] transition-colors"
      >
        <span>{format(value)}</span>
        <ChevronDown className={`h-2.5 w-2.5 text-slate-500 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
            className="studio-obsidian-menu absolute bottom-full left-0 mb-1 z-50 min-w-[72px] rounded-xl p-1"
          >
            {options.map((opt) => (
              <button
                key={String(opt)}
                onClick={() => { onChange(opt); setOpen(false); }}
                className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-[11px] transition-colors ${value === opt ? "bg-cyan-100/10 text-cyan-50/82" : "text-slate-400 hover:bg-white/[0.06]"}`}
              >
                {format(opt)}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Main Panel ──
export function NodeGeneratePanel() {
  const { selectedNodeId, nodes, edges, addNode, updateNodeData } = useCanvasStore();
  const { getViewport } = useReactFlow();

  const [submitting, setSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [modelOpen, setModelOpen] = useState(false);
  const [batchCount, setBatchCount] = useState(1);
  const [showOverlay, setShowOverlay] = useState(false);
  const [showAtPopover, setShowAtPopover] = useState(false);
  const [showRefPicker, setShowRefPicker] = useState(false);
  const [uploadingRef, setUploadingRef] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  // Inline @ mention popover state
  const [mentionQuery, setMentionQuery] = useState("");
  const [atHighlight, setAtHighlight] = useState(0);
  // Video parameters
  const [aspectRatio, setAspectRatio] = useState("16:9");
  const [duration, setDuration] = useState(5);
  const [resolution, setResolution] = useState("1080p");
  // Image parameters (conan ModAI)
  const [imgAspect, setImgAspect] = useState("1:1");
  const [imgSize, setImgSize] = useState("2K"); // Gemini bucket
  const [gptSize, setGptSize] = useState("1024x1024");
  const [gptQuality, setGptQuality] = useState("high");
  const editorRef = useRef<MentionEditorHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [IMAGE_MODELS, setImageModels] = useState(FALLBACK_IMAGE_MODELS);
  const [VIDEO_MODELS, setVideoModels] = useState(FALLBACK_VIDEO_MODELS);
  const [TEXT_MODELS, setTextModels] = useState(FALLBACK_TEXT_MODELS);

  useEffect(() => {
    api.getActiveModels().then((models) => {
      if (!models || models.length === 0) return;
      const img = models.filter((m: any) => m.type === "image").map((m: any) => ({ id: m.id, label: m.label }));
      const vid = models.filter((m: any) => m.type === "video").map((m: any) => ({ id: m.id, label: m.label }));
      const txt = models.filter((m: any) => m.type === "text" || m.type === "llm").map((m: any) => ({ id: m.id, label: m.label }));
      if (img.length > 0) setImageModels(img);
      if (vid.length > 0) setVideoModels(vid);
      if (txt.length > 0) setTextModels(txt);
    }).catch(() => {});
  }, []);

  const selectedNode = useMemo(() => nodes.find((n) => n.id === selectedNodeId) || null, [nodes, selectedNodeId]);
  const nodeData = selectedNode?.data as CanvasNodeData | undefined;
  const nodeType = nodeData?.type;

  const [prompt, setPrompt] = useState(nodeData?.prompt || "");
  const [selectedModel, setSelectedModel] = useState(nodeData?.lastModel || "");
  const [refNodeIds, setRefNodeIds] = useState<string[]>(nodeData?.refNodeIds || []);
  const [refUrls, setRefUrls] = useState<string[]>((nodeData as any)?.refUrls || []);

  useEffect(() => {
    if (nodeData) {
      setPrompt(nodeData.prompt || "");
      setSelectedModel(nodeData.lastModel || "");
      setRefNodeIds(nodeData.refNodeIds || []);
      setRefUrls((nodeData as any).refUrls || []);
      const vp = (nodeData as any).lastVideoParams || {};
      setAspectRatio(vp.aspectRatio || "16:9");
      setDuration(vp.duration || 5);
      setResolution(vp.resolution || "1080p");
      const ip = (nodeData as any).lastImageParams || {};
      setImgAspect(ip.imgAspect || "1:1");
      setImgSize(ip.imgSize || "2K");
      setGptSize(ip.gptSize || "1024x1024");
      setGptQuality(ip.gptQuality || "high");
    } else {
      setPrompt(""); setSelectedModel(""); setRefNodeIds([]); setRefUrls([]);
    }
    setUploadError(null);
    setShowAtPopover(false);
  }, [selectedNodeId]); // eslint-disable-line

  // Build combined reference items: upstream edges + manual refNodeIds
  const upstreamRefs = useMemo(
    () => selectedNodeId ? getUpstreamRefItems(nodes, edges, selectedNodeId) : [],
    [nodes, edges, selectedNodeId],
  );

  const manualRefs = useMemo(() => {
    const items: RefItem[] = [];
    for (const rid of refNodeIds) {
      if (upstreamRefs.some((u) => u.nodeId === rid)) continue;
      const n = nodes.find((nd) => nd.id === rid);
      if (!n) continue;
      const d = n.data as CanvasNodeData;
      if (d.type === "image" && (d as any).imageUrl) {
        items.push({ nodeId: n.id, label: d.label || "图片", url: (d as any).imageUrl, type: "image", fromUpstream: false });
      } else if (d.type === "video" && (d as any).videoUrl) {
        items.push({ nodeId: n.id, label: d.label || "视频", url: (d as any).videoUrl, type: "video", fromUpstream: false });
      }
    }
    return items;
  }, [refNodeIds, nodes, upstreamRefs]);

  const uploadedRefs = useMemo<RefItem[]>(
    () =>
      refUrls.map((url, i) => ({
        nodeId: `__upload_${i}_${url}`,
        label: "上传图",
        url,
        type: "image" as const,
        fromUpstream: false,
        isUpload: true,
      })),
    [refUrls],
  );

  const allRefs = useMemo(() => [...upstreamRefs, ...manualRefs, ...uploadedRefs], [upstreamRefs, manualRefs, uploadedRefs]);
  const allRefUrls = useMemo(() => allRefs.map((r) => r.url), [allRefs]);
  const allRefIds = useMemo(() => new Set(allRefs.map((r) => r.nodeId)), [allRefs]);
  const refMentionLabel = useCallback(
    (ref: RefItem, index: number) => `${ref.type === "image" ? "图片" : "视频"}${index + 1}`,
    [],
  );
  const refKey = useCallback(
    (ref: RefItem) => (ref.isUpload ? `u:${ref.url}` : `n:${ref.nodeId}`),
    [],
  );
  const refInfo = useCallback(
    (ref: RefItem, index: number): MentionRefInfo => ({
      url: ref.url,
      type: ref.type,
      label: refMentionLabel(ref, index),
    }),
    [refMentionLabel],
  );

  const refMap = useMemo(() => {
    const map: Record<string, MentionRefInfo> = {};
    allRefs.forEach((r, i) => {
      map[refKey(r)] = refInfo(r, i);
    });
    return map;
  }, [allRefs, refKey, refInfo]);

  const upstreamTexts = useMemo(() => {
    if (!selectedNodeId) return [];
    return getUpstreamContext(nodes, edges, selectedNodeId).texts;
  }, [nodes, edges, selectedNodeId]);

  const hasImages = allRefs.length > 0;
  const mode = useMemo(() => nodeType ? detectMode(nodeType, hasImages) : null, [nodeType, hasImages]);

  const modelOptions = useMemo(() => {
    if (!mode) return [];
    if (mode === "text2text" || mode === "img2text") return TEXT_MODELS;
    if (mode === "text2img" || mode === "img2img") return IMAGE_MODELS;
    return VIDEO_MODELS;
  }, [mode, TEXT_MODELS, IMAGE_MODELS, VIDEO_MODELS]);

  useEffect(() => {
    if (modelOptions.length > 0 && !modelOptions.find((m) => m.id === selectedModel)) {
      setSelectedModel(modelOptions[0].id);
    }
  }, [modelOptions, selectedModel]);

  // Auto-clear a transient "success" banner 3s after it appears.
  useEffect(() => {
    if (nodeData?.genState === "success" && selectedNodeId) {
      const id = selectedNodeId;
      const t = setTimeout(() => {
        updateNodeData(id, { genState: undefined } as Partial<CanvasNodeData>);
      }, 3000);
      return () => clearTimeout(t);
    }
  }, [nodeData?.genState, selectedNodeId, updateNodeData]);

  const saveMemory = useCallback(() => {
    if (!selectedNodeId) return;
    updateNodeData(selectedNodeId, {
      prompt,
      lastModel: selectedModel,
      refNodeIds,
      refUrls,
      lastVideoParams: { aspectRatio, duration, resolution },
      lastImageParams: { imgAspect, imgSize, gptSize, gptQuality },
    } as Partial<CanvasNodeData>);
  }, [selectedNodeId, prompt, selectedModel, refNodeIds, refUrls, aspectRatio, duration, resolution, imgAspect, imgSize, gptSize, gptQuality, updateNodeData]);

  // Resolve a canvas node into a stable ref key + display info, adding it as a
  // reference if it isn't one yet.
  const resolveNodePick = useCallback(
    (node: Node<CanvasNodeData>): { key: string; info: MentionRefInfo } => {
      const existing = allRefs.findIndex((r) => r.nodeId === node.id);
      if (existing >= 0) {
        return { key: refKey(allRefs[existing]), info: refInfo(allRefs[existing], existing) };
      }
      const d = node.data as CanvasNodeData;
      const isImg = d.type === "image";
      const newIndex = upstreamRefs.length + manualRefs.length;
      if (!refNodeIds.includes(node.id)) setRefNodeIds((prev) => [...prev, node.id]);
      return {
        key: `n:${node.id}`,
        info: {
          url: (isImg ? (d as any).imageUrl : (d as any).videoUrl) || "",
          type: isImg ? "image" : "video",
          label: `${isImg ? "图片" : "视频"}${newIndex + 1}`,
        },
      };
    },
    [allRefs, refKey, refInfo, upstreamRefs.length, manualRefs.length, refNodeIds],
  );

  // Picked from the inline @ popover (replaces the typed "@query").
  const handleAtSelect = useCallback((node: Node<CanvasNodeData>) => {
    const { key, info } = resolveNodePick(node);
    setShowAtPopover(false);
    editorRef.current?.commitMention(key, info);
  }, [resolveNodePick]);

  const handleAtSelectRef = useCallback((ref: RefItem, index: number) => {
    setShowAtPopover(false);
    editorRef.current?.commitMention(refKey(ref), refInfo(ref, index));
  }, [refKey, refInfo]);

  // Picked from the "+" / add-reference popover (inserted at caret).
  const handleRefPickerSelect = useCallback((node: Node<CanvasNodeData>) => {
    const { key, info } = resolveNodePick(node);
    setShowRefPicker(false);
    editorRef.current?.insertMention(key, info);
  }, [resolveNodePick]);

  const handleRefPickerSelectRef = useCallback((ref: RefItem, index: number) => {
    setShowRefPicker(false);
    editorRef.current?.insertMention(refKey(ref), refInfo(ref, index));
  }, [refKey, refInfo]);

  // Drag a reference thumbnail down into the prompt editor (carries the stable key).
  const handleThumbDragStart = useCallback((e: React.DragEvent, key: string) => {
    e.dataTransfer.setData("application/agv-ref-mention", key);
    e.dataTransfer.effectAllowed = "copy";
  }, []);

  const removeRef = useCallback((ref: RefItem) => {
    if (ref.isUpload) {
      setRefUrls((prev) => prev.filter((u) => u !== ref.url));
    } else {
      setRefNodeIds((prev) => prev.filter((id) => id !== ref.nodeId));
    }
  }, []);

  // ── Upload / drop / paste reference images ──
  const uploadRefFiles = useCallback(async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (imgs.length === 0) {
      if (files.length > 0) setUploadError("仅支持图片文件作为参考图");
      return;
    }
    const tooBig = imgs.find((f) => f.size > MAX_REF_IMAGE_BYTES);
    if (tooBig) {
      setUploadError(`图片「${tooBig.name}」超过 ${Math.round(MAX_REF_IMAGE_BYTES / 1024 / 1024)}MB 限制`);
      return;
    }
    setUploadError(null);
    setUploadingRef(true);
    try {
      const results = await Promise.all(imgs.map((f) => api.uploadFile(f, "canvas")));
      const urls = results.map((r: any) => r.url).filter(Boolean);
      if (urls.length > 0) setRefUrls((prev) => [...prev, ...urls]);
    } catch (err: any) {
      console.error("参考图上传失败:", err);
      setUploadError(err?.message || "参考图上传失败");
    } finally {
      setUploadingRef(false);
    }
  }, []);

  const triggerUpload = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleRefFileChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) uploadRefFiles(files);
    e.target.value = "";
  }, [uploadRefFiles]);

  const handlePanelDrop = useCallback((e: React.DragEvent) => {
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.some((f) => f.type.startsWith("image/"))) {
      e.preventDefault();
      e.stopPropagation();
      uploadRefFiles(files);
    }
  }, [uploadRefFiles]);

  // ── Generation ──
  // Stable mention tokens (@‹key›) are rendered as the current display labels
  // (图片N / 视频N) only when sending to the model.
  const buildBackendPrompt = useCallback(
    (raw: string) =>
      raw
        .replace(/@‹([^›]+)›/g, (_, key) => refMap[key]?.label || "")
        .replace(/\u00a0/g, " ")
        .trim(),
    [refMap],
  );

  const nodeGenState = nodeData?.genState;
  const nodeGenError = nodeData?.genError;
  const nodeGenProgress = nodeData?.genProgress || 0;
  const isVideoMode = mode === "text2video" || mode === "img2video";
  const isImageMode = mode === "text2img" || mode === "img2img";
  const isGenerating = nodeGenState === "generating" || submitting;

  // Live elapsed timer while generating — backend progress is a coarse
  // placeholder, so show how long it's been running plus a rough ETA.
  const [genElapsed, setGenElapsed] = useState(0);
  useEffect(() => {
    if (nodeGenState !== "generating") {
      setGenElapsed(0);
      return;
    }
    setGenElapsed(0);
    const t = setInterval(() => setGenElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [nodeGenState, selectedNodeId]);
  const fmtGenElapsed = (sec: number) =>
    `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

  // Which parameter controls to show depends on the selected image model family.
  const modaiUi = useMemo(
    () => (isImageMode ? resolveUiModel(selectedModel) : null),
    [isImageMode, selectedModel],
  );

  const buildImageParams = useCallback(() => {
    if (!modaiUi) return undefined;
    if (modaiUi.family === "gpt") return { size: gptSize, quality: gptQuality };
    if (modaiUi.family === "gemini") return { aspectRatio: imgAspect, imageSize: imgSize };
    return { aspectRatio: imgAspect }; // midjourney
  }, [modaiUi, gptSize, gptQuality, imgAspect, imgSize]);

  const buildPlaceholderData = useCallback(
    (type: CanvasNodeType, label: string): CanvasNodeData => {
      const common = { label, generating: true, genState: "generating" as const, genProgress: 0 };
      if (type === "text") return { type: "text", content: "", ...common };
      if (type === "image") return { type: "image", imageUrl: null, source: null, ...common };
      return { type: "video", videoUrl: null, source: null, ...common };
    },
    [],
  );

  const handleGenerate = useCallback(async () => {
    if (!selectedNodeId || !mode || isGenerating || !nodeType) return;
    setSubmitting(true);
    saveMemory();

    // Pre-create placeholder nodes for batch so all targets show "生成中" up front.
    const targetIds: string[] = [selectedNodeId];
    const baseNode = selectedNode!;
    if (batchCount > 1) {
      for (let i = 1; i < batchCount; i++) {
        const newId = generateNodeId(nodeType);
        const label = `${nodeType === "text" ? "文本" : nodeType === "image" ? "图片" : "视频"} ${i + 1}`;
        addNode({
          id: newId,
          type: nodeType,
          position: { x: baseNode.position.x + i * 320, y: baseNode.position.y + 40 },
          data: buildPlaceholderData(nodeType, label),
        });
        targetIds.push(newId);
      }
    }
    targetIds.forEach((id) =>
      updateNodeData(id, { generating: true, genState: "generating", genError: null, genProgress: 0 } as Partial<CanvasNodeData>),
    );

    const fillOne = (id: string, r: any) => {
      if (nodeType === "text") {
        updateNodeData(id, { content: r.text || r.resultText || "", generating: false, genState: "success", genError: null } as Partial<CanvasNodeData>);
      } else if (nodeType === "image") {
        updateNodeData(id, {
          imageUrl: r.imageUrl || r.resultUrl,
          source: "generated",
          generating: false,
          genState: "success",
          genError: null,
          ...(r.mjTaskId ? { mjTaskId: r.mjTaskId } : {}),
          ...(Array.isArray(r.imageUrls) ? { imageUrls: r.imageUrls } : {}),
        } as Partial<CanvasNodeData>);
      } else if (r.taskId) {
        // Hand the async video task to the global poller.
        updateNodeData(id, { genTaskId: r.taskId, generating: true, genState: "generating", genError: null, genProgress: 0 } as Partial<CanvasNodeData>);
      } else if (r.videoUrl) {
        updateNodeData(id, { videoUrl: r.videoUrl, source: "generated", generating: false, genState: "success", genError: null } as Partial<CanvasNodeData>);
      } else {
        updateNodeData(id, { generating: false, genState: "failed", genError: "生成未返回有效结果" } as Partial<CanvasNodeData>);
      }
    };

    try {
      const contextTexts = upstreamTexts.join("\n");
      const promptForBackend = buildBackendPrompt(prompt);
      const fullPrompt = contextTexts ? `${contextTexts}\n\n${promptForBackend}` : promptForBackend;

      const result = await api.canvasGenerate({
        mode, model: selectedModel, prompt: fullPrompt,
        referenceImages: allRefUrls, batchCount,
        nodeId: selectedNodeId,
        canvasProjectId: useCanvasStore.getState().canvasId || "",
        ...(isVideoMode ? { aspectRatio, duration, resolution } : {}),
        ...(isImageMode && modaiUi ? { params: buildImageParams() } : {}),
      });

      if (batchCount === 1) {
        fillOne(selectedNodeId, result);
      } else if (result.results && Array.isArray(result.results)) {
        targetIds.forEach((id, i) => {
          const r = result.results[i];
          if (r) fillOne(id, r);
          else updateNodeData(id, { generating: false, genState: "failed", genError: "未返回该批次结果" } as Partial<CanvasNodeData>);
        });
      } else {
        throw new Error("生成未返回有效结果");
      }
    } catch (err: any) {
      const msg = err?.message || "生成失败";
      targetIds.forEach((id) =>
        updateNodeData(id, { generating: false, genState: "failed", genError: msg } as Partial<CanvasNodeData>),
      );
    } finally {
      setSubmitting(false);
    }
  }, [selectedNodeId, mode, isGenerating, nodeType, prompt, selectedModel, allRefUrls, upstreamTexts, batchCount, updateNodeData, addNode, selectedNode, saveMemory, buildBackendPrompt, buildPlaceholderData, isVideoMode, aspectRatio, duration, resolution, isImageMode, modaiUi, buildImageParams]);

  // ── Inline @ mention popover (filters as you type, no focus stealing) ──
  type AtOption = AtMentionOption;

  const atOptions = useMemo<AtOption[]>(() => {
    const q = mentionQuery.trim().toLowerCase();
    const refOpts: AtOption[] = allRefs
      .map((ref, index) => ({ kind: "ref" as const, ref, index }))
      .filter(({ ref, index }) => {
        if (!q) return true;
        const label = refMentionLabel(ref, index).toLowerCase();
        return label.includes(q) || (ref.label || "").toLowerCase().includes(q);
      });
    const nodeOpts: AtOption[] = nodes
      .filter((n) => {
        if (n.id === selectedNodeId) return false;
        const d = n.data as CanvasNodeData;
        if (d.type !== "image" && d.type !== "video") return false;
        if (d.type === "image" && !(d as any).imageUrl) return false;
        if (d.type === "video" && !(d as any).videoUrl) return false;
        if (allRefIds.has(n.id)) return false;
        if (!q) return true;
        return (d.label || "").toLowerCase().includes(q) || n.id.toLowerCase().includes(q);
      })
      .map((node) => ({ kind: "node" as const, node }));
    return [...refOpts, ...nodeOpts];
  }, [mentionQuery, allRefs, nodes, selectedNodeId, allRefIds, refMentionLabel]);

  const atOptionsRef = useRef<AtOption[]>([]);
  atOptionsRef.current = atOptions;
  const atHighlightRef = useRef(0);
  atHighlightRef.current = atHighlight;

  const pickAtOption = useCallback(
    (opt: AtOption) => {
      if (opt.kind === "ref") handleAtSelectRef(opt.ref, opt.index);
      else handleAtSelect(opt.node);
    },
    [handleAtSelectRef, handleAtSelect],
  );

  const handleMentionQuery = useCallback((q: string) => {
    setMentionQuery(q);
    setAtHighlight(0);
    setShowAtPopover(true);
  }, []);
  const handleMentionClose = useCallback(() => setShowAtPopover(false), []);

  const handleMentionNav = useCallback(
    (action: MentionNavAction) => {
      if (action === "escape") { setShowAtPopover(false); return; }
      const opts = atOptionsRef.current;
      if (action === "enter") {
        if (opts.length > 0) pickAtOption(opts[Math.min(atHighlightRef.current, opts.length - 1)]);
        else setShowAtPopover(false);
        return;
      }
      if (opts.length === 0) return;
      setAtHighlight((h) => {
        const len = opts.length;
        return action === "down" ? (h + 1) % len : (h - 1 + len) % len;
      });
    },
    [pickAtOption],
  );

  const currentModelLabel = modelOptions.find((m) => m.id === selectedModel)?.label || "模型";
  const ModeIcon = mode?.includes("video") ? Film : mode?.includes("img") ? ImageIcon : Type;

  // Groups are containers — they never produce generated content, so no panel.
  if (!selectedNodeId || !nodeData || !mode || nodeType === "group") return null;

  return (
    <>
      <NodeToolbar nodeId={selectedNodeId} isVisible={true} position={Position.Bottom} align="center" offset={8}>
        <div
          className={`studio-obsidian-panel relative w-[520px] overflow-visible rounded-2xl transition-colors ${dragOver ? "!border-cyan-100/45 ring-2 ring-cyan-100/16" : ""}`}
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDragOver={(e) => {
            if (Array.from(e.dataTransfer.types).includes("Files")) {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(true);
            }
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDragOver(false);
          }}
          onDrop={handlePanelDrop}
        >
          {dragOver && (
            <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center rounded-2xl bg-cyan-100/[0.055] backdrop-blur-sm">
              <div className="studio-obsidian-menu flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium text-cyan-50/82">
                <Upload className="h-4 w-4" />
                松开以添加为参考图
              </div>
            </div>
          )}
          {/* ── Reference image bar with numbered badges ── */}
          {(allRefs.length > 0 || upstreamTexts.length > 0) && (
            <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-1 flex-wrap">
              {allRefs.map((ref, i) => (
                <div
                  key={ref.nodeId}
                  className="group/ref relative cursor-grab active:cursor-grabbing"
                  draggable
                  onDragStart={(e) => handleThumbDragStart(e, refKey(ref))}
                  title={`拖入输入栏引用「${refMentionLabel(ref, i)}」`}
                >
                  <div className="h-10 w-10 rounded-lg overflow-hidden border border-white/[0.08] bg-black/30 relative">
                    {ref.type === "image" ? (
                      <img src={ref.url} alt="" className="h-full w-full object-cover" draggable={false} />
                    ) : (
                    <div className="flex h-full w-full items-center justify-center bg-amber-200/[0.045]">
                        <Film className="h-4 w-4 text-amber-200/50" />
                      </div>
                    )}
                    {/* Numbered badge */}
                    <span className="absolute top-0 left-0 rounded-br-md bg-cyan-100/18 px-1 py-0.5 text-[8px] font-bold text-cyan-50/85 leading-none">
                      {i + 1}
                    </span>
                  </div>
                  {/* Remove button for manual refs */}
                  {!ref.fromUpstream && (
                    <button
                      onClick={() => removeRef(ref)}
                      className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full border border-rose-200/20 bg-rose-950/80 text-rose-100 shadow group-hover/ref:flex"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                  {/* Label tooltip */}
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1 hidden group-hover/ref:block whitespace-nowrap rounded-md bg-black/80 px-1.5 py-0.5 text-[9px] text-slate-300 z-10">
                    {ref.label}
                  </div>
                </div>
              ))}
              {upstreamTexts.length > 0 && (
                <span className="rounded-md bg-cyan-100/10 px-2 py-1 text-[10px] text-cyan-100/72">
                  <Type className="inline h-2.5 w-2.5 mr-0.5" />
                  {upstreamTexts.length} 文本
                </span>
              )}
              {uploadingRef && (
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.08] bg-black/30">
                  <Loader2 className="h-4 w-4 animate-spin text-cyan-100/68" />
                </div>
              )}
              {/* Add reference button */}
              <div className="relative">
                <button
                  onClick={() => setShowRefPicker(!showRefPicker)}
                  className="flex h-10 w-10 items-center justify-center rounded-lg border border-dashed border-white/[0.1] text-slate-500 transition-colors hover:border-cyan-100/24 hover:bg-cyan-100/[0.055] hover:text-cyan-100/72"
                  title="添加参考图（上传 / 引用画布节点）"
                >
                  <Plus className="h-4 w-4" />
                </button>
                {showRefPicker && (
                  <AtMentionPopover
                    nodes={nodes}
                    selfId={selectedNodeId}
                    excludeIds={allRefIds}
                    onSelect={handleRefPickerSelect}
                    onClose={() => setShowRefPicker(false)}
                    onUpload={triggerUpload}
                    currentRefs={allRefs}
                    onSelectRef={handleRefPickerSelectRef}
                  />
                )}
              </div>
            </div>
          )}

          {/* ── Add first reference (when empty) ── */}
          {allRefs.length === 0 && upstreamTexts.length === 0 && (
            <div className="flex items-center gap-1.5 px-3 pt-2.5 pb-1">
              <div className="relative">
                <button
                  onClick={() => setShowRefPicker(!showRefPicker)}
                  className="flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-white/[0.1] px-2.5 text-[11px] text-slate-500 transition-colors hover:border-cyan-100/24 hover:text-cyan-100/72"
                >
                  <Plus className="h-3 w-3" />
                  添加参考图
                </button>
                {showRefPicker && (
                  <AtMentionPopover
                    nodes={nodes}
                    selfId={selectedNodeId}
                    excludeIds={allRefIds}
                    onSelect={handleRefPickerSelect}
                    onClose={() => setShowRefPicker(false)}
                    onUpload={triggerUpload}
                  />
                )}
              </div>
              <button
                onClick={triggerUpload}
                disabled={uploadingRef}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-white/[0.1] px-2.5 text-[11px] text-slate-500 transition-colors hover:border-cyan-100/24 hover:text-cyan-100/72 disabled:opacity-50"
              >
                {uploadingRef ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                上传图片
              </button>
              <span className="text-[10px] text-slate-600">可拖拽 / 粘贴图片</span>
            </div>
          )}

          {/* ── Prompt input with @ detection (rich mention editor) ── */}
          <div className="px-3 py-2 relative">
            <MentionEditor
              ref={editorRef}
              value={prompt}
              refMap={refMap}
              onChange={setPrompt}
              onMentionQuery={handleMentionQuery}
              onMentionClose={handleMentionClose}
              onMentionNav={handleMentionNav}
              onEnterGenerate={handleGenerate}
              onBlur={saveMemory}
              onPasteImages={uploadRefFiles}
              placeholder="描述内容... 输入 @ 引用参考图，或把上方缩略图拖进来"
              className="agv-mention-editor w-full rounded-xl border border-white/[0.055] bg-black/18 px-3 py-2 text-[13px] text-slate-200 transition-colors focus:bg-white/[0.055] focus:outline-none focus:ring-1 focus:ring-cyan-100/18"
            />
            {/* Inline @ mention popover — filters as you type, keyboard navigable */}
            {showAtPopover && (
              <InlineMentionPopover
                options={atOptions}
                highlight={atHighlight}
                query={mentionQuery}
                onHover={setAtHighlight}
                onPick={pickAtOption}
                refMentionLabel={refMentionLabel}
              />
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_REF_IMAGE}
              multiple
              className="hidden"
              onChange={handleRefFileChange}
            />
          </div>

          {/* ── Upload error ── */}
          {uploadError && (
            <div className="mx-3 mb-2 flex items-center gap-1.5 rounded-lg border border-amber-200/16 bg-amber-200/[0.06] px-2.5 py-1.5 text-[11px] text-amber-100/70">
              <AlertCircle className="h-3 w-3 shrink-0" />
              <span className="flex-1">{uploadError}</span>
              <button onClick={() => setUploadError(null)} className="shrink-0">
                <X className="h-3 w-3 text-amber-100/45 hover:text-amber-100/78" />
              </button>
            </div>
          )}

          {/* ── Unified generation status (node-derived, persists across nodes) ── */}
          {nodeGenState === "generating" && (
            <div className="mx-3 mb-2 rounded-lg bg-cyan-100/[0.065] border border-cyan-100/16 px-2.5 py-1.5">
              <div className="flex items-center gap-1.5 text-[11px] text-cyan-100/74">
                <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                <span>
                  {isVideoMode
                    ? (nodeData?.genTaskId
                        ? `视频生成中${nodeGenProgress > 0 ? ` ${nodeGenProgress}%` : "，请稍候..."}`
                        : "正在提交视频任务...")
                    : mode?.includes("img") ? "图片生成中..." : "文本生成中..."}
                </span>
              </div>
              {isVideoMode && nodeData?.genTaskId && (
                <>
                  <div className="mt-1 h-1 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <motion.div className="h-full rounded-full bg-cyan-100/70" animate={{ width: `${Math.max(nodeGenProgress, 5)}%` }} />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-cyan-100/58">
                    <span className="tabular-nums">已用时 {fmtGenElapsed(genElapsed)}</span>
                    <span className="text-slate-400">约需 3–8 分钟</span>
                  </div>
                </>
              )}
            </div>
          )}

          {nodeGenState === "success" && (
            <div className="mx-3 mb-2 flex items-center gap-1.5 rounded-lg border border-emerald-200/16 bg-emerald-200/[0.055] px-2.5 py-1.5 text-[11px] text-emerald-100/72">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>生成成功</span>
            </div>
          )}

          {nodeGenState === "failed" && (
            <div className="mx-3 mb-2 rounded-lg border border-rose-200/14 bg-rose-950/28 px-2.5 py-2">
              <div className="flex items-start gap-1.5 text-[11px] text-rose-100/74">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-px" />
                <div className="flex-1 min-w-0">
                  <div className="font-medium">生成失败</div>
                  <div className="mt-0.5 break-words leading-relaxed text-rose-100/58">{nodeGenError || "未知错误"}</div>
                </div>
                <button
                  onClick={() => selectedNodeId && updateNodeData(selectedNodeId, { genState: undefined, genError: null } as Partial<CanvasNodeData>)}
                  className="shrink-0"
                >
                  <X className="h-3 w-3 text-rose-100/42 hover:text-rose-100/72" />
                </button>
              </div>
              <button
                onClick={handleGenerate}
                disabled={isGenerating}
                className="mt-2 flex items-center gap-1.5 rounded-lg border border-rose-200/12 bg-rose-200/[0.07] px-2.5 py-1 text-[11px] font-medium text-rose-100/76 transition-colors hover:bg-rose-200/[0.11] disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
                重新生成
              </button>
            </div>
          )}

          {/* ── Compact parameter bar ── */}
          <div className="flex items-center gap-1.5 px-3 pb-2.5 flex-wrap">
            {/* Model chip */}
            <div className="relative">
              <button
                onClick={() => setModelOpen(!modelOpen)}
                className="studio-glass-control flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors"
              >
                <ModeIcon className="h-3 w-3 text-cyan-100/68" />
                <span className="max-w-[90px] truncate">{currentModelLabel}</span>
                <ChevronDown className={`h-3 w-3 text-slate-500 transition-transform ${modelOpen ? "rotate-180" : ""}`} />
              </button>
              <AnimatePresence>
                {modelOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
                    className="studio-obsidian-menu absolute bottom-full left-0 mb-1 z-50 w-52 rounded-xl p-1"
                  >
                    {modelOptions.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => { setSelectedModel(m.id); setModelOpen(false); }}
                        className={`flex w-full items-center rounded-lg px-2.5 py-2 text-xs transition-colors ${selectedModel === m.id ? "bg-cyan-100/10 text-cyan-50/82" : "text-slate-400 hover:bg-white/[0.06]"}`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Video parameters (aspect / duration / resolution) */}
            {isVideoMode && (
              <>
                <ParamSelect value={aspectRatio} options={VIDEO_ASPECT_OPTIONS} format={(v) => v} onChange={setAspectRatio} />
                <ParamSelect value={duration} options={VIDEO_DURATION_OPTIONS} format={(v) => `${v}s`} onChange={setDuration} />
                <ParamSelect
                  value={resolution}
                  options={VIDEO_RESOLUTION_OPTIONS}
                  format={(v) => `${v}·${VIDEO_RES_PX[v] ?? ""}`}
                  onChange={setResolution}
                />
                <span
                  className="rounded-lg bg-white/[0.04] px-2 py-1.5 text-[11px] text-slate-500"
                  title="Seedance 输出帧率（固定，不可调）"
                >
                  {VIDEO_FPS}fps
                </span>
              </>
            )}

            {/* Image parameters — adapt to the selected model family */}
            {isImageMode && modaiUi && modaiUi.family === "gpt" && (
              <>
                <ParamSelect
                  value={gptSize}
                  options={modaiUi.gptSizes!.map((s) => s.value)}
                  format={(v) => modaiUi.gptSizes!.find((s) => s.value === v)?.label || v}
                  onChange={setGptSize}
                />
                <ParamSelect
                  value={gptQuality}
                  options={modaiUi.qualities!}
                  format={(v) => ({ low: "低", medium: "中", high: "高" } as Record<string, string>)[v] || v}
                  onChange={setGptQuality}
                />
              </>
            )}
            {isImageMode && modaiUi && modaiUi.family !== "gpt" && (
              <>
                <ParamSelect value={imgAspect} options={modaiUi.ratios!} format={(v) => v} onChange={setImgAspect} />
                {modaiUi.imageSizes && (
                  <ParamSelect value={imgSize} options={modaiUi.imageSizes} format={(v) => v} onChange={setImgSize} />
                )}
              </>
            )}
            {isImageMode && !modaiUi && (
              <span className="rounded-lg bg-white/[0.06] px-2 py-1.5 text-[11px] text-slate-400">1:1</span>
            )}

            {/* Batch selector */}
            <div className="flex items-center gap-0.5 rounded-lg bg-white/[0.06] p-0.5">
              {[1, 2, 4].map((n) => (
                <button
                  key={n}
                  onClick={() => setBatchCount(n)}
                  className={`rounded-md px-1.5 py-1 text-[10px] font-medium transition-all ${batchCount === n ? "bg-cyan-100/10 text-cyan-50/82" : "text-slate-500 hover:text-slate-300"}`}
                >
                  {n}x
                </button>
              ))}
            </div>

            {/* Expand prompt */}
            <button
              onClick={() => setShowOverlay(true)}
              className="rounded-lg bg-white/[0.06] p-1.5 text-slate-500 hover:bg-white/[0.1] hover:text-slate-300 transition-colors"
              title="全屏编辑"
            >
              <Maximize2 className="h-3 w-3" />
            </button>

            <div className="flex-1" />

            {/* Generate button */}
            <button
              onClick={handleGenerate}
              disabled={isGenerating || (!prompt.trim() && upstreamTexts.length === 0 && allRefs.length === 0)}
              className="studio-primary-action flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 active:scale-95"
            >
              {isGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUp className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </NodeToolbar>

      {/* Full-screen prompt overlay */}
      <AnimatePresence>
        {showOverlay && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm"
            onClick={() => setShowOverlay(false)}
          >
            <motion.div
              initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="studio-obsidian-panel w-[680px] max-w-[90vw] rounded-2xl p-6"
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-medium text-slate-200">编辑提示词</h3>
                <button onClick={() => setShowOverlay(false)} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-white/[0.08]">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <textarea
                value={prompt.replace(/@‹([^›]+)›/g, (_, k) => `@${refMap[k]?.label || "已删除"}`)}
                onChange={(e) => setPrompt(e.target.value)} autoFocus
                className="w-full h-[50vh] resize-none rounded-xl border border-white/[0.075] bg-black/18 px-4 py-3 text-sm leading-relaxed text-slate-200 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-cyan-100/18"
                placeholder="编辑完整提示词..."
              />
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[10px] text-slate-600">{prompt.length} 字符</span>
                <button onClick={() => setShowOverlay(false)} className="studio-primary-action rounded-lg px-4 py-1.5 text-xs font-medium">完成</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
