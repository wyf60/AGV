import { api } from "@/lib/api";

export interface VideoEditResult {
  resultFiles: string[];
  metadata?: Record<string, any>;
}

interface RunOptions {
  /** Called with each polled status (processing/pending) for progress UI. */
  onStatus?: (status: string) => void;
  /** Poll interval, ms. */
  intervalMs?: number;
  /** Max wait before giving up, ms. */
  timeoutMs?: number;
}

/** A media URL the platform cannot fetch (localhost / private) will fail. */
export function isPubliclyReachable(url: string | null | undefined): boolean {
  if (!url) return false;
  if (/^https?:\/\//i.test(url) === false) return false;
  return !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(url);
}

/**
 * Submit a Volcengine media-edit op and poll until it completes.
 * Throws an Error (Chinese message) on failure/timeout.
 */
export async function runVideoEditOp(
  operation: string,
  params: Record<string, any>,
  opts: RunOptions = {},
): Promise<VideoEditResult> {
  const intervalMs = opts.intervalMs ?? 5000;
  const timeoutMs = opts.timeoutMs ?? 10 * 60 * 1000;

  const submit = await api.canvasVideoEditSubmit(operation, params);
  const taskId = submit.taskId;
  const started = Date.now();

  // Fast-path: some ops may already be COMPLETED on submit.
  if ((submit.status || "").toUpperCase() === "COMPLETED") {
    const poll = await api.canvasVideoEditPoll(taskId);
    return { resultFiles: poll.resultFiles, metadata: poll.metadata };
  }

  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("处理超时，请稍后在历史中查看或重试");
    }
    await new Promise((r) => setTimeout(r, intervalMs));
    const poll = await api.canvasVideoEditPoll(taskId);
    opts.onStatus?.(poll.status);
    if (poll.status === "completed") {
      return { resultFiles: poll.resultFiles, metadata: poll.metadata };
    }
    if (poll.status === "failed" || poll.status === "cancelled") {
      throw new Error(poll.error || "媒体处理失败");
    }
  }
}

/**
 * One-click subtitle: ASR (speech→subtitles) then burn them onto the video.
 * Returns the final subtitled video URL.
 */
export async function autoSubtitle(
  videoUrl: string,
  opts: RunOptions = {},
): Promise<VideoEditResult> {
  opts.onStatus?.("asr");
  const asr = await runVideoEditOp("media.asr-subtitles", { video_url: videoUrl }, opts);
  const subtitles = asr.metadata?.subtitles;
  if (!Array.isArray(subtitles) || subtitles.length === 0) {
    throw new Error("未识别到语音字幕");
  }
  opts.onStatus?.("burn");
  return runVideoEditOp("video.add-subtitle", { video_url: videoUrl, subtitles }, opts);
}
