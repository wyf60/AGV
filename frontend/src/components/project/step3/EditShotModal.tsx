"use client";

import { useMemo, useState } from "react";
import type { StoryboardShot, ShotType, CameraMovement, ColorMood, Project, CameraSetup, CharacterOverlay, Character } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { X, Sparkles, ImageIcon, Plus, Trash2, Loader2, Compass } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { ReferenceImagePicker } from "../shared/ReferenceImagePicker";
import { PanoramaCameraControl } from "./PanoramaCameraControl";
import { CharacterOverlayLayer } from "./CharacterOverlayLayer";
import {
  cameraToPromptFragment,
  distanceToShotType,
  shotTypeToCamera,
} from "@/lib/camera-utils";

interface EditShotModalProps {
  shot: StoryboardShot;
  project: Project;
  onClose: () => void;
  onSave: (shot: StoryboardShot) => void;
}

const SHOT_TYPES: ShotType[] = ["特写", "近景", "中景", "全景", "远景", "俯拍", "仰拍"];
const CAMERA_MOVEMENTS: CameraMovement[] = ["固定", "推进", "拉远", "左摇", "右摇", "跟踪", "环绕", "手持"];
const COLOR_MOODS: ColorMood[] = ["暖调", "冷调", "暗调", "明亮", "柔光", "高对比", "复古", "梦幻"];
const TRANSITIONS = ["硬切", "淡入淡出", "溶解", "划像", "黑场"] as const;

export function EditShotModal({ shot, project, onClose, onSave }: EditShotModalProps) {
  const [editedShot, setEditedShot] = useState<StoryboardShot>({ ...shot });
  const [newSoundEffect, setNewSoundEffect] = useState("");
  const [generatingImage, setGeneratingImage] = useState(false);
  const [referenceImages, setReferenceImages] = useState<string[]>(shot.referenceImages || []);

  // Panorama camera control state
  const [showCameraControl, setShowCameraControl] = useState(false);
  const [overlays, setOverlays] = useState<CharacterOverlay[]>(shot.characterOverlays || []);
  const [savingCamera, setSavingCamera] = useState(false);

  // 找到该 shot 关联场景的全景图 URL
  const panoramaUrl = useMemo(() => {
    if (!editedShot.sceneId) return null;
    const scene = project.scenes.find((s) => s.id === editedShot.sceneId);
    if (!scene) return null;
    const pano = scene.assets.find(
      (a) => (a.viewType === "panorama-720" || a.viewType === "panoramic") && a.imageUrl,
    );
    return pano?.imageUrl || null;
  }, [editedShot.sceneId, project.scenes]);

  // 该 shot 涉及的角色（带外观）
  const shotCharacters = useMemo<Character[]>(() => {
    return editedShot.characterIds
      .map((cid) => project.characters.find((c) => c.id === cid))
      .filter((c): c is Character => Boolean(c));
  }, [editedShot.characterIds, project.characters]);

  const update = <K extends keyof StoryboardShot>(key: K, value: StoryboardShot[K]) => {
    setEditedShot((prev) => ({ ...prev, [key]: value }));
  };

  const addSoundEffect = () => {
    if (newSoundEffect.trim()) {
      update("soundEffects", [...editedShot.soundEffects, newSoundEffect.trim()]);
      setNewSoundEffect("");
    }
  };

  const removeSoundEffect = (idx: number) => {
    update("soundEffects", editedShot.soundEffects.filter((_, i) => i !== idx));
  };

  /** 取景器确认：合成 three.js 画面 + 角色叠加 → 上传 → 写回 shot */
  const handleCameraConfirm = async ({
    setup,
    canvas: threeCanvas,
  }: {
    setup: CameraSetup;
    canvas: HTMLCanvasElement;
  }) => {
    setSavingCamera(true);
    try {
      // 输出尺寸跟随项目比例，与分镜画面 size 一致
      const isVertical = project.settings.aspectRatio === "9:16";
      const outW = isVertical ? 1024 : 1536;
      const outH = isVertical ? 1536 : 1024;

      const out = document.createElement("canvas");
      out.width = outW;
      out.height = outH;
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D context unavailable");

      // 1) 背景：three.js 透视画面
      ctx.drawImage(threeCanvas, 0, 0, outW, outH);

      // 2) 按摆位绘制每个角色
      for (const ov of overlays) {
        const char = project.characters.find((c) => c.id === ov.characterId);
        if (!char) continue;
        const app = ov.appearanceId
          ? char.appearances.find((a) => a.id === ov.appearanceId) || char.appearances[0]
          : char.appearances[0];
        if (!app?.imageUrl) continue;

        try {
          const img = await loadImage(app.imageUrl);
          // CharacterOverlayLayer 中 scale 1 = 容器高度 50%
          const heightPx = (ov.scale * 0.5) * outH;
          const widthPx = (heightPx / img.height) * img.width;
          const cx = ov.x * outW;
          const cy = ov.y * outH;

          ctx.save();
          if (ov.flipX) {
            ctx.translate(cx + widthPx / 2, cy - heightPx / 2);
            ctx.scale(-1, 1);
            ctx.drawImage(img, 0, 0, widthPx, heightPx);
          } else {
            ctx.drawImage(img, cx - widthPx / 2, cy - heightPx / 2, widthPx, heightPx);
          }
          ctx.restore();
        } catch (e) {
          console.warn("[EditShotModal] failed to load overlay character image:", e);
        }
      }

      // 3) 输出 blob 并上传
      const blob = await new Promise<Blob | null>((r) =>
        out.toBlob((b) => r(b), "image/png"),
      );
      if (!blob) throw new Error("生成截图失败");

      const { url } = await api.uploadFile(blob, `shots/${shot.id}/bg-crop`);

      // 4) 反推中文 shotType + 英文 promptFragment 并清理 description 末尾的旧片段
      const newShotType = distanceToShotType(setup.distance);
      const fragment = cameraToPromptFragment(setup);
      const cleanedDesc = stripTrailingPromptFragment(editedShot.description);
      const newDesc = `${cleanedDesc}\n\n${fragment}`.trim();

      // 5) 持久化
      await api.updateShot(project.id, shot.id, {
        cameraSetup: setup,
        characterOverlays: overlays,
        backgroundCropUrl: url,
        shotType: newShotType,
        description: newDesc,
      });

      // 6) 更新本地编辑态
      setEditedShot((prev) => ({
        ...prev,
        cameraSetup: setup,
        characterOverlays: overlays,
        backgroundCropUrl: url,
        shotType: newShotType,
        description: newDesc,
      }));

      setShowCameraControl(false);
    } catch (err: any) {
      console.error("[EditShotModal] camera confirm failed:", err);
      alert(err?.message || "保存机位失败");
    } finally {
      setSavingCamera(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      <div className="relative w-full max-w-3xl max-h-[90vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-3">
            <h3 className="text-lg font-bold text-gray-800">编辑镜头 #{editedShot.order}</h3>
            <Badge className="bg-indigo-100 text-indigo-700 text-xs">
              {editedShot.shotType} · {editedShot.cameraMovement}
            </Badge>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Preview + Description */}
          <div className="flex gap-5">
            <div className="w-32 shrink-0">
              <div className="aspect-[9/16] rounded-xl bg-gradient-to-br from-gray-100 to-gray-200 border border-gray-200 flex items-center justify-center">
                {editedShot.imageUrl ? (
                  <div className="w-full h-full rounded-xl bg-gradient-to-br from-indigo-200 to-purple-300 flex items-center justify-center">
                    <span className="text-2xl text-white/60">#{editedShot.order}</span>
                  </div>
                ) : (
                  <ImageIcon className="h-8 w-8 text-gray-300" />
                )}
              </div>
            </div>
            <div className="flex-1">
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">画面描述</label>
              <Textarea
                value={editedShot.description}
                onChange={(e) => update("description", e.target.value)}
                className="min-h-[100px] resize-none rounded-xl text-sm"
              />
            </div>
          </div>

          {/* Shot parameters grid */}
          <div className="grid grid-cols-2 gap-4">
            {/* Shot type */}
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">镜头类型</label>
              <div className="flex flex-wrap gap-1.5">
                {SHOT_TYPES.map((type) => (
                  <button
                    key={type}
                    onClick={() => update("shotType", type)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs transition-all",
                      editedShot.shotType === type
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-gray-100 text-gray-600 hover:bg-indigo-50 hover:text-indigo-600"
                    )}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            {/* Camera movement */}
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">运镜方式</label>
              <div className="flex flex-wrap gap-1.5">
                {CAMERA_MOVEMENTS.map((move) => (
                  <button
                    key={move}
                    onClick={() => update("cameraMovement", move)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs transition-all",
                      editedShot.cameraMovement === move
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-gray-100 text-gray-600 hover:bg-indigo-50 hover:text-indigo-600"
                    )}
                  >
                    {move}
                  </button>
                ))}
              </div>
            </div>

            {/* Color mood */}
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">色彩/光感</label>
              <div className="flex flex-wrap gap-1.5">
                {COLOR_MOODS.map((mood) => (
                  <button
                    key={mood}
                    onClick={() => update("colorMood", mood)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs transition-all",
                      editedShot.colorMood === mood
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-gray-100 text-gray-600 hover:bg-indigo-50 hover:text-indigo-600"
                    )}
                  >
                    {mood}
                  </button>
                ))}
              </div>
            </div>

            {/* Transition */}
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">转场方式</label>
              <div className="flex flex-wrap gap-1.5">
                {TRANSITIONS.map((t) => (
                  <button
                    key={t}
                    onClick={() => update("transition", t)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs transition-all",
                      editedShot.transition === t
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "bg-gray-100 text-gray-600 hover:bg-indigo-50 hover:text-indigo-600"
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Duration */}
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">时长 (秒)</label>
              <input
                type="number"
                value={editedShot.duration}
                onChange={(e) => update("duration", Number(e.target.value))}
                min={1}
                max={30}
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">角色</label>
              <div className="flex flex-wrap gap-1">
                {editedShot.characterIds.map((charId) => {
                  const char = project.characters.find((c) => c.id === charId);
                  return char ? (
                    <Badge key={charId} variant="secondary" className="text-[10px]">{char.name}</Badge>
                  ) : null;
                })}
              </div>
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">场景</label>
              <select
                value={editedShot.sceneId}
                onChange={(e) => update("sceneId", e.target.value)}
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
              >
                {project.scenes.map((scene) => (
                  <option key={scene.id} value={scene.id}>{scene.name}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Dialogue + Narration */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">对白</label>
              <Textarea
                value={editedShot.dialogue || ""}
                onChange={(e) => update("dialogue", e.target.value || null)}
                placeholder="角色台词..."
                className="min-h-[60px] resize-none rounded-xl text-sm"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-gray-700 mb-1.5 block">旁白/内心独白</label>
              <Textarea
                value={editedShot.narration || ""}
                onChange={(e) => update("narration", e.target.value || null)}
                placeholder="画外音..."
                className="min-h-[60px] resize-none rounded-xl text-sm"
              />
            </div>
          </div>

          {/* Sound effects */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1.5 block">音效</label>
            <div className="flex flex-wrap gap-2 mb-2">
              {editedShot.soundEffects.map((sfx, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-3 py-1 text-xs text-purple-700"
                >
                  {sfx}
                  <button onClick={() => removeSoundEffect(idx)} className="text-purple-400 hover:text-purple-600">
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newSoundEffect}
                onChange={(e) => setNewSoundEffect(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addSoundEffect()}
                placeholder="添加音效..."
                className="flex-1 rounded-lg border border-gray-200 px-3 py-1.5 text-sm outline-none focus:border-indigo-300"
              />
              <Button size="sm" variant="outline" onClick={addSoundEffect} className="rounded-lg">
                <Plus className="h-3 w-3" />
              </Button>
            </div>
          </div>

          {/* BGM */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1.5 block">BGM标注</label>
            <input
              type="text"
              value={editedShot.bgmNote}
              onChange={(e) => update("bgmNote", e.target.value)}
              placeholder="背景音乐情绪描述..."
              className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300"
            />
          </div>

          {/* 全景取景器入口 */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1.5 block">机位与背景</label>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCameraControl(true)}
                disabled={!panoramaUrl}
                className="rounded-full border-indigo-200 text-indigo-600 hover:bg-indigo-50"
              >
                <Compass className="mr-1.5 h-4 w-4" />
                {editedShot.backgroundCropUrl ? "重新调整机位" : "从全景图取景"}
              </Button>
              {!panoramaUrl && (
                <span className="text-xs text-gray-400">该镜头未关联场景全景图</span>
              )}
              {editedShot.cameraSetup && (
                <Badge className="bg-indigo-50 text-indigo-700 text-[10px] font-mono">
                  Az {Math.round(editedShot.cameraSetup.azimuth)}° · El {Math.round(editedShot.cameraSetup.elevation)}° · D {editedShot.cameraSetup.distance.toFixed(2)}
                </Badge>
              )}
            </div>
            {editedShot.backgroundCropUrl && (
              <div className="mt-2 inline-block">
                <img
                  src={editedShot.backgroundCropUrl}
                  alt="取景器截图"
                  className="h-32 rounded-lg border border-gray-200 object-cover"
                />
              </div>
            )}
          </div>

          {/* Reference images */}
          <div>
            <label className="text-sm font-medium text-gray-700 mb-1.5 block">生图参考</label>
            <ReferenceImagePicker
              images={referenceImages}
              onChange={(imgs) => {
                setReferenceImages(imgs);
                api.updateShotReferenceImages(project.id, shot.id, imgs).catch(() => {});
              }}
              projectId={project.id}
              uploadFolder={`shots/${shot.id}/ref`}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-gray-100 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            className="text-red-500 hover:text-red-600 hover:bg-red-50"
            onClick={() => {
              if (confirm('确定要删除该镜头吗？')) {
                // TODO: 需要后端 API 支持删除单个镜头
                alert('功能开发中');
              }
            }}
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" />
            删除镜头
          </Button>
          <div className="flex gap-3">
            <Button variant="outline" onClick={onClose} className="rounded-full px-6">
              取消
            </Button>
            <Button
              onClick={() => { onSave(editedShot); onClose(); }}
              className="rounded-full bg-indigo-600 px-6 hover:bg-indigo-700"
            >
              保存修改
            </Button>
            <Button
              className="rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 px-6"
              disabled={generatingImage}
              onClick={async () => {
                setGeneratingImage(true);
                try {
                  await api.regenerateAsset(project.id, 'shot', editedShot.id);
                  onClose();
                } catch (err: any) {
                  alert(err.message || '生成失败');
                } finally {
                  setGeneratingImage(false);
                }
              }}
            >
              {generatingImage ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Sparkles className="mr-1 h-3.5 w-3.5" />}
              生成画面 ⚡20
            </Button>
          </div>
        </div>
      </div>

      {/* 全景取景器（点入口后弹出） */}
      {showCameraControl && (
        <PanoramaCameraControl
          panoramaUrl={panoramaUrl}
          initial={editedShot.cameraSetup || shotTypeToCamera(editedShot.shotType)}
          onCancel={() => !savingCamera && setShowCameraControl(false)}
          onConfirm={handleCameraConfirm}
          overlayLayer={
            <CharacterOverlayLayer
              availableCharacters={shotCharacters}
              overlays={overlays}
              onChange={setOverlays}
            />
          }
        />
      )}
    </div>
  );
}

/** 加载图片为 HTMLImageElement，支持后端 file proxy 绕开 CORS */
function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const API_BASE =
      process.env.NEXT_PUBLIC_API_URL ||
      `${window.location.protocol}//${window.location.hostname}:4000`;
    const proxyUrl = `${API_BASE}/api/files/proxy?url=${encodeURIComponent(url)}`;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error(`Image load failed: ${url}`));
    img.src = proxyUrl;
  });
}

/** 移除 description 末尾形如 "front view eye-level medium shot" 的旧 prompt 片段 */
function stripTrailingPromptFragment(desc: string): string {
  return desc.replace(/\n+\s*(front|back|left-side|right-side)\s+view\s+(low\s+angle|high\s+angle|eye-level)\s+(close-up\s+shot|medium\s+close-up|medium\s+shot|wide\s+shot|extreme\s+wide\s+shot)\s*$/i, "").trimEnd();
}
