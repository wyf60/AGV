/**
 * 全景图拆分工具：在内存中用 three.js 渲染等距柱状全景图，
 * 按指定参数批量截取 N 个方位角的透视图
 *
 * 用法：
 *   const slices = await slicePanorama({
 *     imageUrl: 'https://.../panorama.png',
 *     count: 12,
 *     startAzimuth: 0,
 *     elevation: 0,
 *     fov: 60,
 *     outputSize: 1024,
 *     onProgress: (i, total) => console.log(`${i}/${total}`),
 *   });
 *   // slices: Array<{ azimuth, elevation, fov, blob }>
 */

export interface SliceParams {
  imageUrl: string;
  count: number;
  startAzimuth?: number;  // 默认 0
  elevation?: number;     // 默认 0
  fov?: number;           // 默认 60
  outputSize?: number;    // 输出方形边长，默认 1024
  onProgress?: (current: number, total: number) => void;
}

export interface SliceResult {
  azimuth: number;
  elevation: number;
  fov: number;
  blob: Blob;
}

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined"
    ? `${window.location.protocol}//${window.location.hostname}:4000`
    : "http://localhost:4000");

/**
 * 通过 file proxy 加载全景图（绕过 CORS）
 */
async function loadPanoramaImage(url: string): Promise<HTMLImageElement> {
  const proxyUrl = `${API_BASE}/api/files/proxy?url=${encodeURIComponent(url)}`;
  const resp = await fetch(proxyUrl);
  if (!resp.ok) throw new Error(`Panorama load failed: ${resp.status}`);
  const blob = await resp.blob();
  const blobUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = blobUrl;
    });
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export async function slicePanorama(params: SliceParams): Promise<SliceResult[]> {
  const {
    imageUrl,
    count,
    startAzimuth = 0,
    elevation = 0,
    fov = 60,
    outputSize = 1024,
    onProgress,
  } = params;

  if (count < 1 || count > 36) {
    throw new Error("拆分张数必须在 1-36 之间");
  }

  // 1) 加载全景图
  const img = await loadPanoramaImage(imageUrl);

  // 2) 动态导入 three.js（避免首屏加载）
  const THREE = await import("three");

  // 3) 创建离屏渲染环境
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,  // 必需，不然 toBlob 会拿到空图
  });
  renderer.setSize(outputSize, outputSize, false);
  renderer.setPixelRatio(1);  // 离屏渲染不需要 DPR

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.1, 1000);
  camera.position.set(0, 0, 0);

  // 4) 把全景图贴到球内表面
  const texture = new THREE.Texture(img);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;

  const geometry = new THREE.SphereGeometry(500, 128, 64);
  geometry.scale(-1, 1, 1);  // 翻转法线，从内部看
  const material = new THREE.MeshBasicMaterial({ map: texture });
  const mesh = new THREE.Mesh(geometry, material);
  scene.add(mesh);

  // 5) 循环渲染 N 个方位角
  const results: SliceResult[] = [];
  const azStep = 360 / count;

  try {
    for (let i = 0; i < count; i++) {
      const az = (startAzimuth + i * azStep) % 360;

      // 球坐标 → 笛卡尔，让相机看向该方位
      const phi = THREE.MathUtils.degToRad(90 - elevation);
      const theta = THREE.MathUtils.degToRad(az);
      const target = new THREE.Vector3(
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.cos(theta),
      );
      camera.lookAt(target);

      renderer.render(scene, camera);

      // toBlob
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => {
          if (b) resolve(b);
          else reject(new Error("toBlob failed"));
        }, "image/png");
      });

      results.push({ azimuth: az, elevation, fov, blob });
      onProgress?.(i + 1, count);

      // 让出主线程，避免 UI 卡死
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }
  } finally {
    // 清理资源
    geometry.dispose();
    material.dispose();
    texture.dispose();
    renderer.dispose();
  }

  return results;
}

/**
 * 把拆分结果上传到 file 模块，返回 url 列表（保持顺序）
 */
export async function uploadSlices(
  slices: SliceResult[],
  uploadFn: (file: Blob, folder: string, filename?: string) => Promise<{ url: string }>,
  folder: string,
  onProgress?: (current: number, total: number) => void,
): Promise<Array<SliceResult & { url: string }>> {
  const out: Array<SliceResult & { url: string }> = [];
  for (let i = 0; i < slices.length; i++) {
    const s = slices[i];
    const filename = `pano-slice-${Math.round(s.azimuth)}.png`;
    const { url } = await uploadFn(s.blob, folder, filename);
    out.push({ ...s, url });
    onProgress?.(i + 1, slices.length);
  }
  return out;
}
