import type { CameraSetup, ShotType } from "@/types/project";

export const AZIMUTH_RANGE = { min: 0, max: 360 };       // 循环
export const ELEVATION_RANGE = { min: -30, max: 60 };
export const DISTANCE_RANGE = { min: 0.6, max: 1.4 };

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function wrapAzimuth(a: number): number {
  return ((a % 360) + 360) % 360;
}

/** Distance（0.6~1.4） → three.js camera.fov 度数 */
export function distanceToFov(d: number): number {
  if (d < 0.75) return 35;
  if (d < 0.95) return 50;
  if (d < 1.15) return 60;
  if (d < 1.30) return 75;
  return 90;
}

/** fov 度数 → distance（用于初始化时反向映射） */
export function fovToDistance(fov: number): number {
  if (fov <= 40) return 0.65;
  if (fov <= 55) return 0.85;
  if (fov <= 65) return 1.0;
  if (fov <= 80) return 1.2;
  return 1.35;
}

/** distance → 中文景别（写回 shot.shotType） */
export function distanceToShotType(d: number): ShotType {
  if (d < 0.75) return "特写";
  if (d < 0.95) return "近景";
  if (d < 1.15) return "中景";
  if (d < 1.30) return "全景";
  return "远景";
}

/** ShotType → 建议 distance（用于 LLM 拆分时给出初始机位） */
export function shotTypeToDistance(t: ShotType): number {
  const map: Partial<Record<ShotType, number>> = {
    "特写": 0.65,
    "近景": 0.85,
    "中景": 1.0,
    "全景": 1.2,
    "远景": 1.35,
    "俯拍": 1.0,
    "仰拍": 1.0,
  };
  return map[t] ?? 1.0;
}

export function shotTypeToCamera(t: ShotType): CameraSetup {
  const elev = t === "俯拍" ? 35 : t === "仰拍" ? -25 : 0;
  return {
    azimuth: 0,
    elevation: elev,
    distance: shotTypeToDistance(t),
  };
}

/** 由相机机位反推英文 prompt 片段 */
export function cameraToPromptFragment(s: CameraSetup): string {
  const a = wrapAzimuth(s.azimuth);
  const direction =
    a < 45 || a >= 315 ? "front view"
      : a < 135 ? "right-side view"
      : a < 225 ? "back view"
      : "left-side view";
  const angle =
    s.elevation < -15 ? "low angle"
      : s.elevation > 15 ? "high angle"
      : "eye-level";
  const shotSize =
    s.distance < 0.75 ? "close-up shot"
      : s.distance < 0.95 ? "medium close-up"
      : s.distance < 1.15 ? "medium shot"
      : s.distance < 1.30 ? "wide shot"
      : "extreme wide shot";
  return `${direction} ${angle} ${shotSize}`;
}

/** 中文显示文案（HUD / Generated Prompt 中文部分） */
export function cameraToChineseLabel(s: CameraSetup): string {
  const a = wrapAzimuth(s.azimuth);
  const direction =
    a < 45 || a >= 315 ? "正面"
      : a < 135 ? "右侧"
      : a < 225 ? "背面"
      : "左侧";
  const angle =
    s.elevation < -15 ? "仰拍"
      : s.elevation > 15 ? "俯拍"
      : "平视";
  const size = distanceToShotType(s.distance);
  return `${direction}·${angle}·${size}`;
}

export const DEFAULT_CAMERA_SETUP: CameraSetup = {
  azimuth: 0,
  elevation: 0,
  distance: 1.0,
};
