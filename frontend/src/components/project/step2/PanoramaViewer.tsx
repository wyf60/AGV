"use client";

import { useRef, useEffect, useState, useCallback } from "react";
import type * as THREE from "three";
import { Camera, Download, RotateCcw, Maximize2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface PanoramaViewerProps {
  imageUrl: string;
  imageUrls?: string[];
  mode: "equirect" | "cubemap";
  title?: string;
  onScreenshot?: (dataUrl: string) => void;
  onClose?: () => void;
}

export function PanoramaViewer({
  imageUrl,
  imageUrls,
  mode,
  title,
  onScreenshot,
  onClose,
}: PanoramaViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<any>(null);
  const sceneRef = useRef<any>(null);
  const cameraRef = useRef<any>(null);
  const controlsRef = useRef<any>(null);
  const frameRef = useRef<number>(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fov, setFov] = useState(70);  // 70° 在 panorama 内视感最自然，避免边缘鱼眼感

  const init = useCallback(async () => {
    if (!containerRef.current) return;

    const THREE = await import("three");
    const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");

    const container = containerRef.current;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 1000);
    camera.position.set(0, 0, 0.1);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.rotateSpeed = -0.3;
    // 限制俯仰角避开极地畸变：phi 范围 30°~150° = 仰角 ±60°
    // OrbitControls 的 polarAngle 0 是天顶、PI 是天底，限制成 [PI*0.17, PI*0.83]
    controls.minPolarAngle = Math.PI * 0.17;  // ~31°，看不到天顶
    controls.maxPolarAngle = Math.PI * 0.83;  // ~149°，看不到地极

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const newFov = camera.fov + e.deltaY * 0.05;
      camera.fov = Math.max(20, Math.min(120, newFov));
      camera.updateProjectionMatrix();
    };
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });

    let lastPinchDist = 0;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        lastPinchDist = Math.sqrt(dx * dx + dy * dy);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const delta = lastPinchDist - dist;
        camera.fov = Math.max(20, Math.min(120, camera.fov + delta * 0.1));
        camera.updateProjectionMatrix();
        lastPinchDist = dist;
      }
    };
    renderer.domElement.addEventListener("touchstart", onTouchStart, { passive: true });
    renderer.domElement.addEventListener("touchmove", onTouchMove, { passive: false });

    const API_BASE =
      process.env.NEXT_PUBLIC_API_URL ||
      `${window.location.protocol}//${window.location.hostname}:4000`;
    const proxyUrl = (url: string) =>
      `${API_BASE}/api/files/proxy?url=${encodeURIComponent(url)}`;

    const loadImageAsTexture = async (url: string): Promise<THREE.Texture> => {
      const resp = await fetch(proxyUrl(url));
      if (!resp.ok) throw new Error(`Proxy fetch failed: ${resp.status}`);
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const tex = new THREE.Texture(img);
          tex.needsUpdate = true;
          tex.colorSpace = THREE.SRGBColorSpace;
          URL.revokeObjectURL(blobUrl);
          resolve(tex);
        };
        img.onerror = reject;
        img.src = blobUrl;
      });
    };

    if (mode === "equirect") {
      loadImageAsTexture(imageUrl).then((texture) => {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        // 球面分段提升：经线 128 / 纬线 64，纬线方向重点加密以缓解极地三角形稀疏
        const geometry = new THREE.SphereGeometry(500, 128, 64);
        geometry.scale(-1, 1, 1);
        const material = new THREE.MeshBasicMaterial({ map: texture });
        const mesh = new THREE.Mesh(geometry, material);
        scene.add(mesh);
      }).catch((err) => {
        console.error("Panorama texture load failed:", err);
      });
    } else if (mode === "cubemap" && imageUrls?.length === 6) {
      Promise.all(imageUrls.map(loadImageAsTexture)).then((textures) => {
        const cubeTexture = new THREE.CubeTexture(textures.map(t => t.image));
        cubeTexture.needsUpdate = true;
        cubeTexture.colorSpace = THREE.SRGBColorSpace;
        scene.background = cubeTexture;
      }).catch((err) => {
        console.error("Cubemap textures load failed:", err);
      });
    }

    sceneRef.current = scene;
    cameraRef.current = camera;
    rendererRef.current = renderer;
    controlsRef.current = controls;

    const animate = () => {
      frameRef.current = requestAnimationFrame(animate);
      controls.update();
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

    return () => {
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("touchstart", onTouchStart);
      renderer.domElement.removeEventListener("touchmove", onTouchMove);
      cancelAnimationFrame(frameRef.current);
      renderer.dispose();
      controls.dispose();
    };
  }, [imageUrl, imageUrls, mode, fov]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    init().then((fn) => { cleanup = fn; });
    return () => { cleanup?.(); };
  }, [init]);

  const handleScreenshot = () => {
    if (!rendererRef.current) return;
    const dataUrl = rendererRef.current.domElement.toDataURL("image/png");
    if (onScreenshot) {
      onScreenshot(dataUrl);
    } else {
      const link = document.createElement("a");
      link.download = `panorama-screenshot-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    }
  };

  const handleReset = () => {
    const cam = cameraRef.current;
    const ctrls = controlsRef.current;
    if (!cam || !ctrls) return;
    // 相机回到球心默认朝向（+Z 方向）
    cam.position.set(0, 0, 0.1);
    cam.fov = 70;
    cam.updateProjectionMatrix();
    // OrbitControls 的 target 与朝向归位
    if (ctrls.target?.set) ctrls.target.set(0, 0, 0);
    if (ctrls.update) ctrls.update();
    setFov(70);
  };

  const toggleFullscreen = () => {
    if (!containerRef.current?.parentElement) return;
    const wrapper = containerRef.current.parentElement;
    if (!document.fullscreenElement) {
      wrapper.requestFullscreen().then(() => setIsFullscreen(true));
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false));
    }
  };

  return (
    <div className="relative w-full h-full min-h-[400px] rounded-xl overflow-hidden bg-black group">
      {/* Toolbar */}
      <div className="absolute top-3 left-3 right-3 z-10 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
        <div className="flex items-center gap-2">
          {title && (
            <span className="text-xs text-white bg-black/50 rounded-lg px-2.5 py-1 backdrop-blur-sm">
              {title}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 text-white bg-black/50 backdrop-blur-sm hover:bg-black/70 rounded-lg"
            onClick={handleScreenshot}
            title="截图取机位"
          >
            <Camera className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 text-white bg-black/50 backdrop-blur-sm hover:bg-black/70 rounded-lg"
            onClick={handleReset}
            title="重置视角"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-7 w-7 p-0 text-white bg-black/50 backdrop-blur-sm hover:bg-black/70 rounded-lg"
            onClick={toggleFullscreen}
            title="全屏"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </Button>
          {onClose && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0 text-white bg-black/50 backdrop-blur-sm hover:bg-black/70 rounded-lg"
              onClick={onClose}
              title="关闭"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Hint */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 text-[10px] text-white/60 bg-black/40 rounded-full px-3 py-1 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity">
        拖拽旋转 · 滚轮缩放 · 点击截图保存机位
      </div>

      {/* Three.js container */}
      <div ref={containerRef} className="w-full h-full" />
    </div>
  );
}
