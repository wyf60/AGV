"use client";

import { useState, useMemo } from "react";
import type { Scene, SceneAsset } from "@/types/project";
import { Button } from "@/components/ui/button";
import {
  Loader2,
  Sparkles,
  RefreshCw,
  Trash2,
  ImageIcon,
  Compass,
  ZoomIn,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { slicePanorama, uploadSlices } from "@/lib/panorama-slicer";
import { ImageLightbox } from "./EditAppearanceModal";

interface Panorama360SlicerProps {
  projectId: string;
  scene: Scene;
  panorama: SceneAsset;
  onChanged: () => void;  // 拆分完成后通知父组件刷新
}

const PRESET_COUNTS = [4, 6, 8, 12, 24];

/**
 * 全景图卡片的展开面板：拆分 360° 全景为 N 张透视图
 * - 用户可调 张数 / 起始角度 / FOV / 仰角
 * - 点击「一键拆分」 → 前端 three.js 渲染 N 帧 → 上传 → 后端批量保存
 * - 已拆出的面以网格形式展示，每张 hover 可删除
 */
export function Panorama360Slicer({
  projectId,
  scene,
  panorama,
  onChanged,
}: Panorama360SlicerProps) {
  const [count, setCount] = useState<number>(12);
  const [startAzimuth, setStartAzimuth] = useState<number>(0);
  const [fov, setFov] = useState<number>(60);
  const [elevation, setElevation] = useState<number>(0);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; current: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  // 已存在的拆分面（按 azimuth 升序）
  const existingSlices = useMemo(() => {
    return scene.assets
      .filter((a) => a.viewType?.startsWith("pano-slice-") && a.imageUrl)
      .map((a) => {
        const az = parseInt(a.viewType!.replace("pano-slice-", ""), 10) || 0;
        return { ...a, azimuth: az };
      })
      .sort((a, b) => a.azimuth - b.azimuth);
  }, [scene.assets]);

  const handleSlice = async () => {
    if (!panorama.imageUrl) {
      setError("全景图还没生成");
      return;
    }
    if (count < 1 || count > 36) {
      setError("张数须在 1-36 之间");
      return;
    }
    setError("");
    setRunning(true);
    setProgress({ stage: "渲染中", current: 0, total: count });

    try {
      // 1) 前端 three.js 渲染 N 帧
      const slices = await slicePanorama({
        imageUrl: panorama.imageUrl,
        count,
        startAzimuth,
        elevation,
        fov,
        outputSize: 1024,
        onProgress: (cur, total) => setProgress({ stage: "渲染中", current: cur, total }),
      });

      // 2) 上传 N 个 blob 到 file 模块
      setProgress({ stage: "上传中", current: 0, total: slices.length });
      const uploaded = await uploadSlices(
        slices,
        (blob, folder, filename) => api.uploadFile(blob, folder, filename),
        `scenes/${scene.id}/pano-slices`,
        (cur, total) => setProgress({ stage: "上传中", current: cur, total }),
      );

      // 3) 一次性提交后端批量保存
      setProgress({ stage: "保存中", current: slices.length, total: slices.length });
      await api.savePanoramaSlices(projectId, scene.id, {
        slices: uploaded.map((u) => ({
          imageUrl: u.url,
          azimuth: u.azimuth,
          elevation: u.elevation,
          fov: u.fov,
        })),
        panoramaAssetId: panorama.id,
        replace: true,  // 替换旧的所有 pano-slice-*
      });

      onChanged();
      setProgress(null);
    } catch (err: any) {
      console.error("[Panorama360Slicer]", err);
      setError(err?.message || "拆分失败");
      setProgress(null);
    } finally {
      setRunning(false);
    }
  };

  const handleDelete = async (assetId: string, label: string) => {
    if (!confirm(`确定删除「${label}」这张面吗？`)) return;
    try {
      await api.deleteSceneAsset(projectId, assetId);
      onChanged();
    } catch (err: any) {
      alert(err?.message || "删除失败");
    }
  };

  return (
    <div className="rounded-xl bg-gray-50/60 border border-gray-200 p-4 space-y-4">
      {/* 标题 */}
      <div className="flex items-center gap-2">
        <Compass className="h-4 w-4 text-blue-500" />
        <h4 className="text-sm font-semibold text-gray-800">360° 拆分为多张透视图</h4>
        <span className="text-[10px] text-gray-400">
          基于全景图，按方位均匀生成无畸变的透视图，可作为分镜参考
        </span>
      </div>

      {/* 表单 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="text-[11px] text-gray-600 block mb-1">张数</label>
          <div className="flex flex-wrap gap-1 mb-1">
            {PRESET_COUNTS.map((n) => (
              <button
                key={n}
                onClick={() => setCount(n)}
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px]",
                  count === n
                    ? "bg-blue-600 text-white"
                    : "bg-white border border-gray-200 text-gray-600 hover:border-blue-300",
                )}
              >
                {n}
              </button>
            ))}
          </div>
          <input
            type="number"
            value={count}
            min={1}
            max={36}
            onChange={(e) => setCount(Math.max(1, Math.min(36, Number(e.target.value) || 12)))}
            className="w-full rounded-md border border-gray-200 px-2 py-1 text-xs"
          />
        </div>

        <div>
          <label className="text-[11px] text-gray-600 block mb-1">起始方位 (°)</label>
          <input
            type="number"
            value={startAzimuth}
            min={0}
            max={359}
            onChange={(e) => setStartAzimuth(Number(e.target.value) || 0)}
            className="w-full rounded-md border border-gray-200 px-2 py-1 text-xs"
          />
          <p className="text-[10px] text-gray-400 mt-0.5">0=正前 / 90=右</p>
        </div>

        <div>
          <label className="text-[11px] text-gray-600 block mb-1">视野 FOV (°)</label>
          <input
            type="number"
            value={fov}
            min={30}
            max={120}
            onChange={(e) => setFov(Math.max(30, Math.min(120, Number(e.target.value) || 60)))}
            className="w-full rounded-md border border-gray-200 px-2 py-1 text-xs"
          />
          <p className="text-[10px] text-gray-400 mt-0.5">越大越广，60° 自然</p>
        </div>

        <div>
          <label className="text-[11px] text-gray-600 block mb-1">仰角 (°)</label>
          <input
            type="number"
            value={elevation}
            min={-60}
            max={60}
            onChange={(e) => setElevation(Math.max(-60, Math.min(60, Number(e.target.value) || 0)))}
            className="w-full rounded-md border border-gray-200 px-2 py-1 text-xs"
          />
          <p className="text-[10px] text-gray-400 mt-0.5">±60，0=平视</p>
        </div>
      </div>

      {/* 操作按钮 */}
      <div className="flex items-center gap-3">
        <Button
          onClick={handleSlice}
          disabled={running}
          className="rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs"
        >
          {running ? (
            <Loader2 className="mr-1 h-3 w-3 animate-spin" />
          ) : existingSlices.length > 0 ? (
            <RefreshCw className="mr-1 h-3 w-3" />
          ) : (
            <Sparkles className="mr-1 h-3 w-3" />
          )}
          {existingSlices.length > 0 ? "重新拆分" : "一键拆分"}
        </Button>
        {progress && (
          <span className="text-xs text-gray-500">
            {progress.stage} {progress.current}/{progress.total}
          </span>
        )}
        {existingSlices.length > 0 && !running && (
          <span className="text-xs text-gray-400">已生成 {existingSlices.length} 张面</span>
        )}
      </div>

      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
          {error}
        </div>
      )}

      {/* 已拆出的面网格 */}
      {existingSlices.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2 pt-2 border-t border-gray-200">
          {existingSlices.map((s, idx) => (
            <div
              key={s.id}
              className="group relative aspect-square rounded-lg overflow-hidden border border-gray-200 bg-gray-100"
            >
              {s.imageUrl ? (
                <img
                  src={s.imageUrl}
                  alt={`${s.azimuth}°`}
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover cursor-zoom-in"
                  onClick={() => setLightboxIdx(idx)}
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-gray-300">
                  <ImageIcon className="h-6 w-6" />
                </div>
              )}
              {/* 角度标签 */}
              <div className="absolute top-1 left-1 rounded-full bg-black/60 text-white text-[9px] px-1.5 py-0.5 font-mono pointer-events-none">
                {s.azimuth}°
              </div>
              {/* hover 工具条 */}
              <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                <button
                  onClick={() => setLightboxIdx(idx)}
                  className="pointer-events-auto rounded-md bg-white/90 hover:bg-white text-gray-800 text-[10px] px-2 py-1 inline-flex items-center gap-1"
                >
                  <ZoomIn className="h-3 w-3" />
                  放大
                </button>
                <button
                  onClick={() => handleDelete(s.id, `${s.azimuth}°`)}
                  className="pointer-events-auto rounded-md bg-red-500/90 hover:bg-red-600 text-white text-[10px] px-2 py-1 inline-flex items-center gap-1"
                >
                  <Trash2 className="h-3 w-3" />
                  删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 大图查看器 */}
      {lightboxIdx !== null && existingSlices.length > 0 && (
        <ImageLightbox
          images={existingSlices.map((s) => ({
            url: s.imageUrl!,
            label: `${s.azimuth}° · ${scene.name}`,
          }))}
          initialIndex={lightboxIdx}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </div>
  );
}
