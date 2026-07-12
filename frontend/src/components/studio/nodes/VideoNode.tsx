"use client";

import { memo, useState, useRef, useEffect } from "react";
import { Position, type NodeProps } from "@xyflow/react";
import { MagneticHandle } from "./MagneticHandle";
import { motion } from "framer-motion";
import { Film, Trash2, Copy, Play, Pause, ExternalLink, Loader2, AlertCircle, Upload, Eraser, Sparkles, Captions, CaptionsOff } from "lucide-react";
import { useCanvasStore, type CanvasNodeData } from "@/stores/canvasStore";
import { uploadFile, isVideoFile } from "@/lib/uploadFile";
import { toast } from "@/stores/toastStore";
import { runVideoEditOp, autoSubtitle, isPubliclyReachable } from "@/lib/videoEdit";
import { useConnectTilt, tiltStyle } from "./useConnectTilt";
import { useNodeBounce } from "./useNodeBounce";

function fmtElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function VideoNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as unknown as CanvasNodeData & { type: "video" };
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const removeNode = useCanvasStore((s) => s.removeNode);
  const duplicateNode = useCanvasStore((s) => s.duplicateNode);
  const pushHistory = useCanvasStore((s) => s._pushHistory);
  const addResultNode = useCanvasStore((s) => s.addResultNode);
  const { connectHover, tilt, cardRef } = useConnectTilt<HTMLDivElement>();
  const bounce = useNodeBounce(id);
  const [editingLabel, setEditingLabel] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [tool, setTool] = useState<string | null>(null);
  // Elapsed seconds while generating — the backend progress is a coarse
  // placeholder, so a live timer reassures the user it isn't stuck.
  const [elapsed, setElapsed] = useState(0);
  // Natural width/height ratio of the loaded video, so the card frame adapts.
  const [vidRatio, setVidRatio] = useState<number | null>(null);

  // Volcengine media tools: super-resolution / subtitle / subtitle-erase.
  // The platform must be able to fetch the source URL, so reject localhost early.
  const runVideoTool = async (
    e: React.MouseEvent,
    toolKey: string,
    label: string,
    run: (videoUrl: string, onStatus: (s: string) => void) => Promise<{ resultFiles: string[] }>,
  ) => {
    e.stopPropagation();
    const url = nodeData.videoUrl;
    if (!url || tool) return;
    if (!isPubliclyReachable(url)) {
      toast.error("该视频为本地地址，火山无法访问，需配置公网地址/OSS");
      return;
    }
    setTool(toolKey);
    const newId = addResultNode(
      id,
      "video",
      { generating: true, genState: "generating", genProgress: 0 } as Partial<CanvasNodeData>,
      label,
    );
    try {
      const r = await run(url, () => {});
      const out = r.resultFiles?.[0];
      if (!out) throw new Error("未返回结果视频");
      updateNodeData(newId, {
        videoUrl: out,
        source: "generated",
        generating: false,
        genState: "success",
        genError: null,
      } as Partial<CanvasNodeData>);
      toast.success(`${label}完成`);
    } catch (err: any) {
      updateNodeData(newId, {
        generating: false,
        genState: "failed",
        genError: err?.message || `${label}失败`,
      } as Partial<CanvasNodeData>);
      toast.error(`${label}失败：${err?.message || ""}`);
    } finally {
      setTool(null);
    }
  };

  const runEnhance = (e: React.MouseEvent) =>
    runVideoTool(e, "enhance", "超分", (url, onStatus) =>
      runVideoEditOp("video.enhance", { video_url: url }, { onStatus }),
    );
  const runSubtitle = (e: React.MouseEvent) =>
    runVideoTool(e, "subtitle", "字幕", (url, onStatus) => autoSubtitle(url, { onStatus }));
  const runEraseSubtitle = (e: React.MouseEvent) =>
    runVideoTool(e, "erase", "去字幕", (url, onStatus) =>
      runVideoEditOp("video.erase-subtitle", { video_url: url }, { onStatus }),
    );
  const videoRef = useRef<HTMLVideoElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickFile = (e: React.MouseEvent) => {
    e.stopPropagation();
    fileRef.current?.click();
  };

  const onFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (!isVideoFile(f)) {
      toast.error("请选择视频文件");
      return;
    }
    setUploading(true);
    try {
      const r = await uploadFile(f, "canvas");
      pushHistory();
      updateNodeData(id, {
        videoUrl: r.url,
        source: "upload",
        label: !nodeData.label || nodeData.label === "视频" ? f.name : nodeData.label,
        generating: false,
        genState: undefined,
        genError: null,
      });
      toast.success("已上传视频");
    } catch (err: any) {
      toast.error(`上传失败：${err?.message || ""}`);
    } finally {
      setUploading(false);
    }
  };

  const clearContent = (e: React.MouseEvent) => {
    e.stopPropagation();
    pushHistory();
    updateNodeData(id, { videoUrl: null, source: null });
  };

  useEffect(() => {
    if (editingLabel && labelRef.current) {
      labelRef.current.focus();
      labelRef.current.select();
    }
  }, [editingLabel]);

  useEffect(() => {
    setVidRatio(null);
  }, [nodeData.videoUrl]);

  const generating = nodeData.generating === true;
  useEffect(() => {
    if (!generating) {
      setElapsed(0);
      return;
    }
    setElapsed(0);
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [generating]);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!videoRef.current) return;
    if (playing) {
      videoRef.current.pause();
    } else {
      videoRef.current.play();
    }
    setPlaying(!playing);
  };

  const isGenerating = nodeData.generating === true;
  const isFailed = nodeData.genState === "failed";
  const genProgress = nodeData.genProgress || 0;
  const hasVideo = !!nodeData.videoUrl;

  return (
    <motion.div
      initial={bounce.initial}
      animate={bounce.controls}
      className={`group relative ${isGenerating ? "node-generating" : ""}`}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <MagneticHandle
        type="target"
        position={Position.Left}
        className="!h-3 !w-3 !rounded-full !border-2 !border-cyan-100/35 !bg-[#070a0e]"
      />

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={onFilePicked}
      />

      <div
        ref={cardRef}
        className={`
          studio-obsidian-node w-[300px] rounded-xl overflow-hidden
          ${connectHover
            ? "!border-cyan-100/55 shadow-xl shadow-cyan-500/10"
            : selected
              ? "!border-cyan-100/38 shadow-lg shadow-cyan-500/10"
              : "hover:!border-white/[0.13]"}
        `}
        style={tiltStyle(connectHover, tilt)}
      >
        {/* Connection drop hint overlay */}
        {connectHover && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl bg-black/45 ring-2 ring-inset ring-cyan-100/35">
            <span className="rounded-full border border-cyan-100/20 bg-cyan-100/12 px-3 py-1 text-[11px] font-medium text-cyan-50/85 shadow-lg backdrop-blur-xl">
              松开连接到此卡
            </span>
          </div>
        )}
        {/* Header */}
        <div className="flex items-center justify-between px-3 py-2 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-200/[0.09]">
              <Film className="h-3 w-3 text-amber-200/72" />
            </div>
            {editingLabel ? (
              <input
                ref={labelRef}
                defaultValue={nodeData.label || "视频"}
                onBlur={(e) => {
                  setEditingLabel(false);
                  updateNodeData(id, { label: e.target.value || "视频" });
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
                className="h-5 min-w-0 flex-1 rounded bg-transparent px-1 text-xs text-slate-300 outline-none ring-1 ring-cyan-100/24"
              />
            ) : (
              <span
                className="text-xs font-medium text-slate-400 cursor-text truncate"
                onDoubleClick={() => setEditingLabel(true)}
              >
                {nodeData.label || "视频"}
              </span>
            )}
            {nodeData.source === "generated" && (
              <span className="rounded bg-cyan-100/10 px-1.5 py-0.5 text-[9px] font-medium text-cyan-100/70">
                AI
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5">
            {hasVideo && (
              <motion.a
                initial={false}
                animate={{ opacity: hovered ? 1 : 0 }}
                href={nodeData.videoUrl!}
                target="_blank"
                rel="noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-400"
              >
                <ExternalLink className="h-3 w-3" />
              </motion.a>
            )}
            {hasVideo && (
              <motion.button
                initial={false}
                animate={{ opacity: hovered ? 1 : 0 }}
                onClick={clearContent}
                className="nodrag flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-300"
                title="清空内容"
              >
                <Eraser className="h-3 w-3" />
              </motion.button>
            )}
            <motion.button
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              onClick={(e) => { e.stopPropagation(); duplicateNode(id); }}
              className="nodrag flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white/[0.08] hover:text-slate-300"
              title="复制节点"
            >
              <Copy className="h-3 w-3" />
            </motion.button>
            <motion.button
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              onClick={(e) => { e.stopPropagation(); removeNode(id); }}
              className="nodrag flex h-5 w-5 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-red-500/15 hover:text-red-400"
              title="删除节点"
            >
              <Trash2 className="h-3 w-3" />
            </motion.button>
          </div>
        </div>

        {/* Video area — frame adapts to the video's aspect ratio (clamped to a
            sane range) so vertical/square clips don't sit in heavy letterbox. */}
        <div
          className="relative bg-black/30"
          style={vidRatio ? { aspectRatio: Math.min(Math.max(vidRatio, 0.5), 2.2) } : { aspectRatio: "16 / 9" }}
        >
          {hasVideo ? (
            <>
              <video
                ref={videoRef}
                src={nodeData.videoUrl!}
                className="h-full w-full object-contain"
                onEnded={() => setPlaying(false)}
                onLoadedMetadata={(e) => {
                  const el = e.currentTarget;
                  if (el.videoWidth && el.videoHeight) {
                    setVidRatio(el.videoWidth / el.videoHeight);
                  }
                }}
                preload="metadata"
              />
              <motion.button
                initial={false}
                animate={{ opacity: hovered || !playing ? 1 : 0 }}
                onClick={togglePlay}
                className="absolute inset-0 flex items-center justify-center bg-black/20 transition-opacity"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 backdrop-blur-sm transition-transform hover:scale-110">
                  {playing ? (
                    <Pause className="h-4 w-4 text-white" />
                  ) : (
                    <Play className="h-4 w-4 text-white ml-0.5" />
                  )}
                </div>
              </motion.button>
            </>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2.5 text-slate-600">
              <Film className="h-8 w-8 opacity-30" />
              <span className="text-[11px]">选中后使用生成面板</span>
              <button
                onClick={pickFile}
                disabled={uploading}
                className="nodrag flex items-center gap-1.5 rounded-lg border border-amber-200/18 bg-amber-200/[0.07] px-2.5 py-1 text-[11px] text-amber-100/74 transition-colors hover:bg-amber-200/[0.11] disabled:opacity-60"
              >
                {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                {uploading ? "上传中…" : "上传本地视频"}
              </button>
            </div>
          )}

          {/* Replace affordance on hover (when a video is present) */}
          {hasVideo && !isGenerating && (
            <motion.button
              initial={false}
              animate={{ opacity: hovered ? 1 : 0 }}
              onClick={pickFile}
              disabled={uploading}
              className="nodrag absolute bottom-2 right-2 z-10 flex items-center gap-1 rounded-md border border-white/15 bg-black/55 px-2 py-1 text-[10px] text-slate-200 backdrop-blur-sm transition-colors hover:bg-black/75"
              title="替换为本地视频"
            >
              {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
              替换
            </motion.button>
          )}

          {/* Generating overlay */}
          {isGenerating && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-black/55 backdrop-blur-sm">
              <Loader2 className="h-6 w-6 animate-spin text-cyan-100/72" />
              <span className="text-[11px] text-cyan-100/72">视频生成中{genProgress > 0 ? ` ${genProgress}%` : ""}</span>
              <span className="text-[10px] tabular-nums text-cyan-100/58">
                已用时 {fmtElapsed(elapsed)}
              </span>
              <span className="text-[10px] text-slate-400">视频生成约需 3–8 分钟，请耐心等待</span>
            </div>
          )}

          {/* Failed overlay */}
          {!isGenerating && isFailed && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 bg-rose-950/34 px-3 text-center backdrop-blur-sm">
              <AlertCircle className="h-6 w-6 text-rose-100/70" />
              <span className="text-[11px] font-medium text-rose-100/74">生成失败</span>
              {nodeData.genError && (
                <span className="line-clamp-2 text-[10px] text-rose-100/52">{nodeData.genError}</span>
              )}
              <span className="text-[10px] text-slate-400 mt-0.5">选中节点后可重新生成</span>
            </div>
          )}
        </div>

        {/* Volcengine media tools (super-res / subtitle / erase) */}
        {hasVideo && !isGenerating && !isFailed && (
          <motion.div
            initial={false}
            animate={{ opacity: hovered ? 1 : 0 }}
            className="nodrag flex items-center gap-1 border-t border-white/[0.06] px-2 py-1.5"
          >
            <button
              onClick={runEnhance}
              disabled={!!tool}
              className="flex items-center gap-1 rounded-md bg-white/[0.05] px-2 py-1 text-[10px] text-slate-300 transition-colors hover:bg-white/[0.1] disabled:opacity-50"
              title="画质增强（超分）→ 生成新视频节点"
            >
              {tool === "enhance" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3 text-cyan-100/68" />}
              超分
            </button>
            <button
              onClick={runSubtitle}
              disabled={!!tool}
              className="flex items-center gap-1 rounded-md bg-white/[0.05] px-2 py-1 text-[10px] text-slate-300 transition-colors hover:bg-white/[0.1] disabled:opacity-50"
              title="自动识别并烧录字幕 → 生成新视频节点"
            >
              {tool === "subtitle" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Captions className="h-3 w-3 text-emerald-400" />}
              字幕
            </button>
            <button
              onClick={runEraseSubtitle}
              disabled={!!tool}
              className="flex items-center gap-1 rounded-md bg-white/[0.05] px-2 py-1 text-[10px] text-slate-300 transition-colors hover:bg-white/[0.1] disabled:opacity-50"
              title="擦除硬字幕 → 生成新视频节点"
            >
              {tool === "erase" ? <Loader2 className="h-3 w-3 animate-spin" /> : <CaptionsOff className="h-3 w-3 text-amber-400" />}
              去字幕
            </button>
          </motion.div>
        )}

        {/* Progress bar for generating */}
        {isGenerating && <div className="h-0.5 w-full shimmer-bar" />}
      </div>

      <MagneticHandle
        type="source"
        position={Position.Right}
        className="!h-3 !w-3 !rounded-full !border-2 !border-cyan-100/35 !bg-[#070a0e]"
      />
    </motion.div>
  );
}

export const VideoNode = memo(VideoNodeInner);
