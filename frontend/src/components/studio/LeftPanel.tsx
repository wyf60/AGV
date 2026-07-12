"use client";

import { useCallback, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Type,
  ImageIcon,
  Film,
  Upload,
  FolderOpen,
  Settings2,
  Loader2,
  type LucideIcon,
} from "lucide-react";
import {
  useCanvasStore,
  generateNodeId,
  type CanvasNodeData,
} from "@/stores/canvasStore";
import { uploadFile, isImageFile, isVideoFile } from "@/lib/uploadFile";
import { toast } from "@/stores/toastStore";
import Link from "next/link";
import { AssetLibrary, type AssetLibraryItem } from "@/components/assets/AssetLibrary";

interface NodeButton {
  type: "text" | "image" | "video";
  icon: LucideIcon;
  label: string;
  color: string;
  bgColor: string;
  ringColor: string;
}

const NODE_BUTTONS: NodeButton[] = [
  {
    type: "text",
    icon: Type,
    label: "文本",
    color: "text-cyan-100/76",
    bgColor: "bg-cyan-100/[0.055] hover:bg-cyan-100/[0.105]",
    ringColor: "hover:border-cyan-100/24 hover:shadow-[0_0_20px_rgba(103,232,249,0.12)]",
  },
  {
    type: "image",
    icon: ImageIcon,
    label: "图片",
    color: "text-emerald-200/74",
    bgColor: "bg-emerald-200/[0.045] hover:bg-emerald-200/[0.085]",
    ringColor: "hover:border-emerald-200/22 hover:shadow-[0_0_20px_rgba(110,231,183,0.1)]",
  },
  {
    type: "video",
    icon: Film,
    label: "视频",
    color: "text-amber-200/72",
    bgColor: "bg-amber-200/[0.045] hover:bg-amber-200/[0.085]",
    ringColor: "hover:border-amber-200/22 hover:shadow-[0_0_20px_rgba(252,211,77,0.1)]",
  },
];

const TOOL_BUTTONS: Array<{ icon: LucideIcon; label: string; action: "upload" | "assets" }> = [
  { icon: Upload, label: "上传", action: "upload" },
  { icon: FolderOpen, label: "资产", action: "assets" },
];

export function LeftPanel() {
  const addNode = useCanvasStore((s) => s.addNode);
  const placeInView = useCanvasStore((s) => s.placeInView);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleClick = useCallback(
    (type: "text" | "image" | "video") => {
      const id = generateNodeId(type);
      let data: CanvasNodeData;
      if (type === "text") {
        data = { type: "text", label: "文本", content: "" };
      } else if (type === "image") {
        data = { type: "image", label: "图片", imageUrl: null, source: null };
      } else {
        data = { type: "video", label: "视频", videoUrl: null, source: null };
      }
      addNode({
        id,
        type,
        position: placeInView(),
        data,
      });
    },
    [addNode, placeInView],
  );

  const handleDragStart = useCallback(
    (event: React.DragEvent, type: string) => {
      event.dataTransfer.setData("application/agv-node-type", type);
      event.dataTransfer.effectAllowed = "move";
    },
    [],
  );

  const handleUploadClick = () => {
    fileInputRef.current?.click();
  };

  const insertAssetNode = useCallback(
    (asset: AssetLibraryItem) => {
      if (!asset.url) return false;
      const isVideoAsset = asset.type === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(asset.url);
      const isImageAsset =
        asset.type === "image" ||
        asset.type === "character" ||
        asset.type === "scene" ||
        asset.type === "prop" ||
        asset.type === "storyboard" ||
        /\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(asset.url);
      if (!isVideoAsset && !isImageAsset) return false;
      const nodeType = isVideoAsset ? "video" : "image";
      const id = generateNodeId(nodeType);
      const data: CanvasNodeData = isVideoAsset
        ? { type: "video", label: asset.name, videoUrl: asset.url, source: "library" }
        : { type: "image", label: asset.name, imageUrl: asset.url, source: "library" };

      addNode({
        id,
        type: nodeType,
        position: placeInView(),
        data,
      });
      return true;
    },
    [addNode, placeInView],
  );

  const handleAssetSelect = useCallback(
    (asset: AssetLibraryItem) => {
      const inserted = insertAssetNode(asset);
      if (!inserted) {
        toast.error("该资产没有可插入的图片或视频地址");
        return;
      }
      toast.success(`已插入资产：${asset.name}`);
      setAssetDrawerOpen(false);
    },
    [insertAssetNode],
  );

  const handleAssetsSelect = useCallback(
    (assets: AssetLibraryItem[]) => {
      let insertedCount = 0;
      for (const asset of assets) {
        if (insertAssetNode(asset)) insertedCount++;
      }
      if (insertedCount === 0) {
        toast.error("选中的资产没有可插入的图片或视频");
        return;
      }
      toast.success(`已插入 ${insertedCount} 个资产`);
      setAssetDrawerOpen(false);
    },
    [insertAssetNode],
  );

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;

      setUploading(true);
      try {
        for (const file of Array.from(files)) {
          const isImage = isImageFile(file);
          const isVideo = isVideoFile(file);
          if (!isImage && !isVideo) {
            toast.error(`不支持的文件类型：${file.name}`);
            continue;
          }

          try {
            const result = await uploadFile(file, "canvas");

            const nodeType: "image" | "video" = isImage ? "image" : "video";
            const id = generateNodeId(nodeType);
            const data: CanvasNodeData = isImage
              ? { type: "image", label: file.name, imageUrl: result.url, source: "upload" }
              : { type: "video", label: file.name, videoUrl: result.url, source: "upload" };

            addNode({
              id,
              type: nodeType,
              position: placeInView(),
              data,
            });
            toast.success(`已上传：${file.name}`);
          } catch (err: unknown) {
            toast.error(`上传失败：${err instanceof Error ? err.message : file.name}`);
          }
        }
      } finally {
        setUploading(false);
        e.target.value = "";
      }
    },
    [addNode, placeInView],
  );

  return (
    <div className="fixed left-6 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center">
      {/* Node buttons */}
      <div className="flex flex-col items-center gap-2 rounded-full border border-white/[0.11] bg-white/[0.075] px-2 py-3 shadow-[0_24px_72px_rgba(0,0,0,0.34),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl backdrop-saturate-150">
        {NODE_BUTTONS.map((btn) => (
          <div key={btn.type} className="relative">
            <button
              onClick={() => handleClick(btn.type)}
              draggable
              onDragStart={(e) => handleDragStart(e, btn.type)}
              onMouseEnter={() => setHoveredItem(btn.type)}
              onMouseLeave={() => setHoveredItem(null)}
              className={`flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] transition-all duration-200 hover:-translate-y-0.5 active:scale-95 ${btn.bgColor} ${btn.color} ${btn.ringColor}`}
            >
              <btn.icon className="h-[18px] w-[18px]" />
            </button>
            <AnimatePresence>
              {hoveredItem === btn.type && (
                <motion.div
                  initial={{ opacity: 0, x: -4 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -4 }}
                  transition={{ duration: 0.15 }}
                  className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#080b10]/92 px-2.5 py-1.5 text-xs font-medium text-white/72 shadow-xl backdrop-blur-xl"
                >
                  {btn.label}
                  <span className="ml-1.5 text-white/34">拖拽或点击</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ))}

        <div className="my-1 h-px w-7 bg-white/10" />

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,video/*"
          className="hidden"
          onChange={handleFileChange}
        />
        {TOOL_BUTTONS.map((btn) => {
          const isUploadBtn = btn.action === "upload";
          const showSpinner = isUploadBtn && uploading;
          return (
            <div key={btn.action} className="relative">
              <button
                onMouseEnter={() => setHoveredItem(btn.action)}
                onMouseLeave={() => setHoveredItem(null)}
                onClick={isUploadBtn ? handleUploadClick : () => setAssetDrawerOpen(true)}
                disabled={showSpinner}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-white/38 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/[0.1] hover:bg-white/[0.065] hover:text-white/76 active:scale-95 disabled:opacity-60"
                title={showSpinner ? "上传中…" : btn.label}
              >
                {showSpinner ? <Loader2 className="h-[18px] w-[18px] animate-spin text-cyan-100" /> : <btn.icon className="h-[18px] w-[18px]" />}
              </button>
              <AnimatePresence>
                {hoveredItem === btn.action && (
                  <motion.div
                    initial={{ opacity: 0, x: -4 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -4 }}
                    transition={{ duration: 0.15 }}
                    className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#080b10]/92 px-2.5 py-1.5 text-xs font-medium text-white/72 shadow-xl backdrop-blur-xl"
                  >
                    {btn.label}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}

        <div className="my-1 h-px w-7 bg-white/10" />

        <Link
          href="/settings"
          onMouseEnter={() => setHoveredItem("settings")}
          onMouseLeave={() => setHoveredItem(null)}
          className="relative flex h-10 w-10 items-center justify-center rounded-full border border-transparent text-white/32 transition-all duration-200 hover:-translate-y-0.5 hover:border-white/[0.1] hover:bg-white/[0.065] hover:text-white/72"
          title="模型配置"
        >
          <Settings2 className="h-[18px] w-[18px]" />
          <AnimatePresence>
            {hoveredItem === "settings" && (
              <motion.div
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -4 }}
                transition={{ duration: 0.15 }}
                className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#080b10]/92 px-2.5 py-1.5 text-xs font-medium text-white/72 shadow-xl backdrop-blur-xl"
              >
                模型配置
              </motion.div>
            )}
          </AnimatePresence>
        </Link>
      </div>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {assetDrawerOpen && (
              <>
                <motion.button
                  type="button"
                  aria-label="关闭资产库遮罩"
                  className="fixed inset-0 z-[1000] cursor-default bg-black/58 backdrop-blur-md"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setAssetDrawerOpen(false)}
                />
                <motion.section
                  initial={{ scale: 0.96, opacity: 0, y: 18 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 18 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="pointer-events-none fixed inset-0 z-[1001] flex items-center justify-center p-6"
                >
                  <div className="pointer-events-auto h-[min(820px,calc(100vh-48px))] w-[min(1180px,calc(100vw-48px))] overflow-hidden rounded-[30px] border border-white/12 bg-[#07090d]/96 shadow-[0_30px_110px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-2xl">
                    <AssetLibrary
                      mode="modal"
                      title="资产库"
                      subtitle="选择资产库中的图片或视频，直接插入当前画布。"
                      allowAddAssets
                      onClose={() => setAssetDrawerOpen(false)}
                      onUseAsset={handleAssetSelect}
                      onUseAssets={handleAssetsSelect}
                    />
                  </div>
                </motion.section>
              </>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
