"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Loader2, X, Camera as CameraIcon, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CameraSetup } from "@/types/project";
import {
  AZIMUTH_RANGE,
  ELEVATION_RANGE,
  DISTANCE_RANGE,
  DEFAULT_CAMERA_SETUP,
  clamp,
  wrapAzimuth,
  distanceToFov,
  cameraToPromptFragment,
  cameraToChineseLabel,
  distanceToShotType,
} from "@/lib/camera-utils";

interface PanoramaCameraControlProps {
  panoramaUrl: string | null;
  initial?: CameraSetup | null;
  onCancel: () => void;
  onConfirm: (result: { setup: CameraSetup; canvas: HTMLCanvasElement }) => Promise<void> | void;
  /** 角色叠加层 — 由父组件提供，下一阶段接入；本阶段允许传 undefined */
  overlayLayer?: React.ReactNode;
}

/**
 * 全景取景器 — 3D 相机控制 + 双向同步参数
 *
 * 三个交互入口同步修改同一个 cameraSetup state：
 *   1. 鼠标拖主画面  → azimuth/elevation
 *   2. 滚轮          → distance
 *   3. 滑块/数字框   → 任意参数
 *
 * 任一变化都会触发 useEffect 同步：
 *   - three.js camera.fov + camera.lookAt
 *   - 主画面 HUD 文本
 *   - 滑块/数字框值
 *   - Generated Prompt 文本
 *
 * 「使用此机位」: 渲染当前帧 → 把 three.js canvas 暴露给父组件，
 * 由父组件合成角色叠加层后调用 onConfirm。
 */
export function PanoramaCameraControl({
  panoramaUrl,
  initial,
  onCancel,
  onConfirm,
  overlayLayer,
}: PanoramaCameraControlProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<any>(null);
  const sceneRef = useRef<any>(null);
  const cameraRef = useRef<any>(null);
  const frameRef = useRef<number>(0);
  const threeRef = useRef<any>(null);

  const [setup, setSetupRaw] = useState<CameraSetup>(() => ({
    ...DEFAULT_CAMERA_SETUP,
    ...(initial || {}),
  }));
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [textureReady, setTextureReady] = useState(false);

  // 包装 setSetup 自动钳制
  const setSetup = useCallback((next: CameraSetup | ((s: CameraSetup) => CameraSetup)) => {
    setSetupRaw((prev: CameraSetup) => {
      const v = typeof next === "function" ? (next as (s: CameraSetup) => CameraSetup)(prev) : next;
      return {
        ...v,
        azimuth: wrapAzimuth(v.azimuth),
        elevation: clamp(v.elevation, ELEVATION_RANGE.min, ELEVATION_RANGE.max),
        distance: clamp(v.distance, DISTANCE_RANGE.min, DISTANCE_RANGE.max),
      };
    });
  }, []);

  // 初始化 three.js
  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;

    (async () => {
      if (!containerRef.current || !panoramaUrl) return;
      const THREE = await import("three");
      if (cancelled) return;
      threeRef.current = THREE;

      const container = containerRef.current;
      const width = container.clientWidth || 800;
      const height = container.clientHeight || 600;

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000);
      camera.position.set(0, 0, 0);

      const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      container.innerHTML = "";
      container.appendChild(renderer.domElement);
      renderer.domElement.style.cursor = "grab";

      sceneRef.current = scene;
      cameraRef.current = camera;
      rendererRef.current = renderer;

      // 用 file proxy 加载（与 PanoramaViewer 一致，绕开 CORS）
      const API_BASE =
        process.env.NEXT_PUBLIC_API_URL ||
        `${window.location.protocol}//${window.location.hostname}:4000`;
      const proxyUrl = `${API_BASE}/api/files/proxy?url=${encodeURIComponent(panoramaUrl)}`;

      try {
        const resp = await fetch(proxyUrl);
        if (!resp.ok) throw new Error(`Proxy fetch failed: ${resp.status}`);
        const blob = await resp.blob();
        const blobUrl = URL.createObjectURL(blob);
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = blobUrl;
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = reject;
        });
        const tex = new THREE.Texture(img);
        tex.needsUpdate = true;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        URL.revokeObjectURL(blobUrl);

        const geo = new THREE.SphereGeometry(500, 60, 40);
        geo.scale(-1, 1, 1);
        const mat = new THREE.MeshBasicMaterial({ map: tex });
        const mesh = new THREE.Mesh(geo, mat);
        scene.add(mesh);
        if (cancelled) return;
        setTextureReady(true);
      } catch (err) {
        console.error("[PanoramaCameraControl] texture load failed:", err);
      } finally {
        if (!cancelled) setLoading(false);
      }

      const animate = () => {
        frameRef.current = requestAnimationFrame(animate);
        renderer.render(scene, camera);
      };
      animate();

      const onResize = () => {
        if (!container) return;
        const w = container.clientWidth;
        const h = container.clientHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      };
      window.addEventListener("resize", onResize);

      cleanup = () => {
        window.removeEventListener("resize", onResize);
        cancelAnimationFrame(frameRef.current);
        try { renderer.dispose(); } catch {}
      };
    })();

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [panoramaUrl]);

  // 同步 cameraSetup → three.js
  useEffect(() => {
    const cam = cameraRef.current;
    const THREE = threeRef.current;
    if (!cam || !THREE) return;
    cam.fov = distanceToFov(setup.distance);
    cam.updateProjectionMatrix();

    // azimuth=0 看 +Z，elevation 0=水平
    // 用球坐标转笛卡尔：phi 是从 +Y 向下的极角
    const phi = THREE.MathUtils.degToRad(90 - setup.elevation);
    const theta = THREE.MathUtils.degToRad(setup.azimuth);
    const x = Math.sin(phi) * Math.sin(theta);
    const y = Math.cos(phi);
    const z = Math.sin(phi) * Math.cos(theta);
    cam.lookAt(x, y, z);
  }, [setup]);

  // 鼠标拖动主画面
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !textureReady) return;
    const dom = renderer.domElement as HTMLCanvasElement;

    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e: PointerEvent) => {
      // 角色叠加层会自己处理 pointerdown 并阻止冒泡，到这里就是空白处
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
      dom.style.cursor = "grabbing";
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      // dx>0 视角右移 → azimuth 减小（看的方向向左旋转，等同 360°-）
      setSetup((s: CameraSetup) => ({
        ...s,
        azimuth: wrapAzimuth(s.azimuth - dx * 0.3),
        elevation: s.elevation + dy * 0.2,
      }));
    };
    const onUp = (e: PointerEvent) => {
      dragging = false;
      try { dom.releasePointerCapture(e.pointerId); } catch {}
      dom.style.cursor = "grab";
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // 向下滚 deltaY>0 → distance 增大 → 视野更广
      setSetup((s: CameraSetup) => ({ ...s, distance: s.distance + e.deltaY * 0.001 }));
    };

    dom.addEventListener("pointerdown", onDown);
    dom.addEventListener("pointermove", onMove);
    dom.addEventListener("pointerup", onUp);
    dom.addEventListener("pointercancel", onUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      dom.removeEventListener("pointerdown", onDown);
      dom.removeEventListener("pointermove", onMove);
      dom.removeEventListener("pointerup", onUp);
      dom.removeEventListener("pointercancel", onUp);
      dom.removeEventListener("wheel", onWheel);
    };
  }, [textureReady, setSetup]);

  const handleConfirm = async () => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    setSubmitting(true);
    try {
      // 强制渲染一帧确保 buffer 是最新的
      renderer.render(sceneRef.current, cameraRef.current);
      await onConfirm({ setup, canvas: renderer.domElement });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    setSetup(initial ? { ...DEFAULT_CAMERA_SETUP, ...initial } : DEFAULT_CAMERA_SETUP);
  };

  if (!panoramaUrl) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
        <div className="rounded-2xl bg-white p-8 text-center max-w-md">
          <p className="text-gray-700 mb-4">该镜头关联的场景没有全景图，无法使用取景器</p>
          <Button onClick={onCancel}>关闭</Button>
        </div>
      </div>
    );
  }

  const promptFragment = cameraToPromptFragment(setup);
  const cnLabel = cameraToChineseLabel(setup);

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gray-50">
      {/* Top bar */}
      <div className="flex items-center justify-between px-6 py-3 bg-white border-b border-gray-100 shrink-0">
        <div className="flex items-center gap-3">
          <h3 className="text-base font-bold text-gray-800">📐 全景取景器</h3>
          <span className="text-xs text-gray-500">拖动主画面旋转 · 滚轮缩放 · 调滑块精细控制</span>
        </div>
        <button onClick={onCancel} className="text-gray-400 hover:text-gray-700 transition-colors">
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Main split: viewport + side panel */}
      <div className="flex-1 flex overflow-hidden">
        {/* Viewport */}
        <div className="flex-1 relative bg-black">
          <div ref={containerRef} className="absolute inset-0" />

          {/* 角色叠加层（外部传入，下一阶段实现） */}
          {overlayLayer && (
            <div className="absolute inset-0 pointer-events-none">
              <div className="relative w-full h-full pointer-events-auto">
                {overlayLayer}
              </div>
            </div>
          )}

          {/* Loading overlay */}
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
              <div className="flex flex-col items-center gap-2 text-white">
                <Loader2 className="h-6 w-6 animate-spin" />
                <span className="text-sm">加载全景图中…</span>
              </div>
            </div>
          )}

          {/* HUD：左下角相机图标 + 参数 */}
          <div className="absolute bottom-3 left-3 z-10 rounded-lg bg-black/55 backdrop-blur-sm px-3 py-2 text-xs text-white/90 font-mono pointer-events-none flex items-center gap-2.5">
            <CameraIcon className="h-3.5 w-3.5 shrink-0 text-indigo-300" />
            <div className="flex flex-col leading-tight">
              <span>Az {Math.round(setup.azimuth)}° · El {Math.round(setup.elevation)}° · D {setup.distance.toFixed(2)}</span>
              <span className="text-[10px] text-white/70">{cnLabel}</span>
            </div>
          </div>
        </div>

        {/* Side panel */}
        <div className="w-[340px] shrink-0 bg-white border-l border-gray-100 overflow-y-auto p-5 flex flex-col gap-5">
          {/* Sliders */}
          <SliderRow
            label="Azimuth (水平旋转)"
            hint="0=正面 · 90=右 · 180=背 · 270=左"
            min={AZIMUTH_RANGE.min}
            max={AZIMUTH_RANGE.max}
            step={1}
            value={Math.round(setup.azimuth)}
            onChange={(v) => setSetup((s: CameraSetup) => ({ ...s, azimuth: v }))}
          />
          <SliderRow
            label="Elevation (俯仰角)"
            hint="-30=仰拍 · 0=平视 · 60=俯拍"
            min={ELEVATION_RANGE.min}
            max={ELEVATION_RANGE.max}
            step={1}
            value={Math.round(setup.elevation)}
            onChange={(v) => setSetup((s: CameraSetup) => ({ ...s, elevation: v }))}
          />
          <SliderRow
            label="Distance (景别远近)"
            hint="0.6=特写 · 1.0=中景 · 1.4=远景"
            min={DISTANCE_RANGE.min}
            max={DISTANCE_RANGE.max}
            step={0.05}
            decimals={2}
            value={Number(setup.distance.toFixed(2))}
            onChange={(v) => setSetup((s: CameraSetup) => ({ ...s, distance: v }))}
          />

          {/* 推断的 shotType */}
          <div className="rounded-lg bg-indigo-50 border border-indigo-100 px-3 py-2 text-xs">
            <span className="text-indigo-600 font-semibold">推断景别：</span>
            <span className="text-indigo-800 font-mono ml-1">{distanceToShotType(setup.distance)}</span>
          </div>

          {/* Generated Prompt */}
          <div>
            <div className="text-xs font-semibold text-gray-700 mb-1.5">Generated Prompt</div>
            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs font-mono text-gray-800 leading-relaxed">
              {promptFragment}
            </div>
            <p className="text-[10px] text-gray-400 mt-1">截图后会追加到分镜 description</p>
          </div>

          {/* Reset */}
          <button
            onClick={handleReset}
            className="self-start text-xs text-gray-500 hover:text-indigo-600 inline-flex items-center gap-1"
          >
            <RotateCcw className="h-3 w-3" /> 重置参数
          </button>

          <div className="flex-1" />

          {/* Footer buttons */}
          <div className="flex flex-col gap-2 pt-2 border-t border-gray-100">
            <Button
              onClick={handleConfirm}
              disabled={loading || submitting || !textureReady}
              className="w-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-600 hover:opacity-90"
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  保存中…
                </>
              ) : (
                <>📸 使用此机位作为分镜参考</>
              )}
            </Button>
            <Button variant="outline" onClick={onCancel} className="w-full rounded-full">
              取消
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SliderRow({
  label, hint, min, max, step, value, decimals = 0, onChange,
}: {
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  value: number;
  decimals?: number;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold text-gray-700">{label}</span>
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (!Number.isNaN(v)) onChange(v);
          }}
          className="w-16 rounded-md border border-gray-200 px-2 py-0.5 text-xs text-right font-mono outline-none focus:border-indigo-300"
        />
      </div>
      <p className="text-[10px] text-gray-400 mb-1.5">{hint}</p>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1.5 rounded-full bg-gray-200 appearance-none cursor-pointer accent-indigo-500"
      />
      <div className="flex justify-between text-[9px] text-gray-400 mt-0.5 font-mono">
        <span>{decimals ? min.toFixed(decimals) : min}</span>
        <span>{decimals ? max.toFixed(decimals) : max}</span>
      </div>
    </div>
  );
}
