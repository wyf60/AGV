export interface UploadResult {
  url: string;
  key: string;
  originalName: string;
  size: number;
}

/** Backend API origin (NestJS runs on :4000 in dev). */
export function getApiBase(): string {
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:4000`;
  }
  return "http://localhost:4000";
}

export function isImageFile(f: File): boolean {
  return f.type.startsWith("image/");
}

export function isVideoFile(f: File): boolean {
  return f.type.startsWith("video/");
}

/**
 * Upload a local file to the backend and return its public URL.
 * Throws an Error with a human-readable Chinese message on failure so callers
 * can surface it via toast (instead of the previous silent swallow).
 */
export async function uploadFile(file: File, folder = "canvas"): Promise<UploadResult> {
  const formData = new FormData();
  formData.append("file", file);

  let resp: Response;
  try {
    resp = await fetch(`${getApiBase()}/api/files/upload?folder=${folder}`, {
      method: "POST",
      body: formData,
    });
  } catch {
    throw new Error("无法连接后端服务（请确认后端已启动）");
  }

  const raw = await resp.text();
  let json: Record<string, any> = {};
  try {
    json = raw ? JSON.parse(raw) : {};
  } catch {
    /* non-JSON response */
  }

  if (!resp.ok || !json.url) {
    const msg = json.message || json.error || `上传失败 (${resp.status})`;
    throw new Error(Array.isArray(msg) ? msg.join("；") : String(msg));
  }

  return json as UploadResult;
}
