"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { Upload, X, Image as ImageIcon, Loader2, Clipboard } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { ProjectImageGallery } from "./ProjectImageGallery";
import type { Project } from "@/types/project";

export interface ReferenceImagePickerProps {
  images: string[];
  onChange: (images: string[]) => void;
  maxCount?: number;
  projectId: string;
  uploadFolder: string;
  project?: Project;
}

export function ReferenceImagePicker({
  images,
  onChange,
  maxCount = 4,
  projectId,
  uploadFolder,
  project,
}: ReferenceImagePickerProps) {
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const remaining = maxCount - images.length;

  const uploadAndAdd = useCallback(
    async (files: File[]) => {
      const toUpload = files.slice(0, remaining);
      if (toUpload.length === 0) return;

      setUploading(true);
      try {
        const results = await Promise.all(
          toUpload.map((file) => api.uploadFile(file, uploadFolder))
        );
        const newUrls = results.map((r) => r.url).filter(Boolean);
        if (newUrls.length > 0) {
          onChange([...images, ...newUrls]);
        }
      } catch (err: any) {
        console.error("参考图上传失败:", err);
      } finally {
        setUploading(false);
      }
    },
    [images, onChange, remaining, uploadFolder]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) uploadAndAdd(files);
    e.target.value = "";
  };

  const handlePaste = useCallback(
    (e: ClipboardEvent) => {
      if (remaining <= 0) return;
      const items = e.clipboardData?.items;
      if (!items) return;

      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) imageFiles.push(file);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        uploadAndAdd(imageFiles);
      }
    },
    [remaining, uploadAndAdd]
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.addEventListener("paste", handlePaste as any);
    return () => container.removeEventListener("paste", handlePaste as any);
  }, [handlePaste]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (remaining > 0) setDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    if (remaining <= 0) return;

    const files = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith("image/")
    );
    if (files.length > 0) uploadAndAdd(files);
  };

  const removeImage = (idx: number) => {
    onChange(images.filter((_, i) => i !== idx));
  };

  const handleGallerySelect = (urls: string[]) => {
    const toAdd = urls.slice(0, remaining);
    if (toAdd.length > 0) {
      onChange([...images, ...toAdd]);
    }
    setShowGallery(false);
  };

  return (
    <>
      <div
        ref={containerRef}
        tabIndex={0}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "rounded-lg border-2 border-dashed p-2 transition-colors outline-none focus:ring-2 focus:ring-indigo-200",
          dragOver
            ? "border-indigo-400 bg-indigo-50"
            : "border-gray-200 hover:border-gray-300"
        )}
      >
        <div className="flex items-center justify-between mb-1.5">
          <label className="text-xs font-medium text-gray-700">参考图</label>
          <span className="text-[10px] text-gray-400">
            {images.length}/{maxCount} · 支持粘贴/拖拽
          </span>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {images.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="relative h-12 w-12 rounded-lg overflow-hidden group border border-gray-200"
            >
              <img
                src={url}
                alt={`参考图 ${idx + 1}`}
                className="h-full w-full object-cover"
              />
              <button
                onClick={() => removeImage(idx)}
                className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X className="h-3.5 w-3.5 text-white" />
              </button>
            </div>
          ))}

          {remaining > 0 && !uploading && (
            <>
              <button
                onClick={() => fileInputRef.current?.click()}
                className="h-12 w-12 rounded-lg border-2 border-dashed border-gray-200 flex flex-col items-center justify-center text-gray-400 hover:border-indigo-300 hover:text-indigo-500 transition-colors"
                title="点击上传图片"
              >
                <Upload className="h-3.5 w-3.5" />
                <span className="text-[8px] mt-0.5">上传</span>
              </button>

              <button
                onClick={() => setShowGallery(true)}
                className="h-12 w-12 rounded-lg border-2 border-dashed border-gray-200 flex flex-col items-center justify-center text-gray-400 hover:border-indigo-300 hover:text-indigo-500 transition-colors"
                title="从项目已有图片选择"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span className="text-[8px] mt-0.5">选择</span>
              </button>
            </>
          )}

          {uploading && (
            <div className="h-12 w-12 rounded-lg border-2 border-dashed border-indigo-300 flex items-center justify-center">
              <Loader2 className="h-4 w-4 text-indigo-500 animate-spin" />
            </div>
          )}
        </div>

        {images.length === 0 && !uploading && (
          <p className="text-[10px] text-gray-400 mt-1.5 flex items-center gap-1">
            <Clipboard className="h-3 w-3" />
            点击此区域后可 Ctrl+V 粘贴图片，或拖拽图片到此处
          </p>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFileChange}
        />
      </div>

      {showGallery && (
        <ProjectImageGallery
          project={project}
          projectId={projectId}
          existingImages={images}
          maxSelect={remaining}
          onConfirm={handleGallerySelect}
          onClose={() => setShowGallery(false)}
        />
      )}
    </>
  );
}
