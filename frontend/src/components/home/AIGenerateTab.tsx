"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  ChevronDown,
  Loader2,
  Mic,
  MicOff,
  Square,
  X,
  Palette,
} from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { VisualStylePicker, PRESET_STYLES, type VisualStyle } from "./VisualStylePicker";
import { DirectorReadoutButton } from "./DirectorReadout";
import { ModelSelector } from "@/components/project/ModelSelector";
import { useDraft } from "@/hooks/useDraft";

const RATIO_OPTIONS = [
  { id: "9:16", name: "9:16 竖屏" },
  { id: "16:9", name: "16:9 横屏" },
];

const DURATION_OPTIONS = [
  { id: "1min", name: "单集1分钟" },
  { id: "7min", name: "单集7分钟" },
];

function SimpleDropdown({
  options,
  value,
  onChange,
}: {
  options: { id: string; name: string }[];
  value: { id: string; name: string };
  onChange: (opt: { id: string; name: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.09] bg-black/18 px-3 text-xs font-medium text-white/58 backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/78"
      >
        <span>{value.name}</span>
        <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-20 mt-2 min-w-[132px] rounded-xl border border-white/10 bg-[#111418]/95 py-1 shadow-2xl shadow-black/40 backdrop-blur-xl">
          {options.map((opt) => (
            <button
              key={opt.id}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              className={cn(
                "w-full px-4 py-2 text-left text-sm text-white/58 transition-colors hover:bg-white/[0.07] hover:text-white/78",
                value.id === opt.id && "bg-cyan-200/8 text-cyan-100/78 font-medium"
              )}
            >
              {opt.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function useVoiceInput(onPartialText: (text: string) => void, onFinalText: (text: string) => void) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [partialText, setPartialText] = useState("");
  const [error, setError] = useState("");
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopFnRef = useRef<(() => void) | null>(null);

  const isSupported = typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia;

  const doStop = useCallback(async () => {
    if (mediaRecorderRef.current?.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    setIsRecording(false);
    setIsTranscribing(true);

    const { emitSttStop } = await import("@/lib/socket");
    emitSttStop();
  }, []);

  stopFnRef.current = doStop;

  const startRecording = useCallback(async () => {
    setError("");
    setPartialText("");
    try {
      const { connectSocket, emitSttStart, emitSttChunk, onSttPartial, onSttFinal, onSttError } = await import("@/lib/socket");
      connectSocket();

      const cleanupPartial = onSttPartial((data) => {
        setPartialText(data.text);
        onPartialText(data.text);
      });

      const cleanupFinal = onSttFinal((data) => {
        setPartialText("");
        setIsTranscribing(false);
        if (data.text) {
          onFinalText(data.text);
        }
        cleanupRef.current?.();
      });

      const cleanupError = onSttError((data) => {
        setError("stt:" + (data.message || "语音识别失败"));
        setIsTranscribing(false);
        cleanupRef.current?.();
      });

      cleanupRef.current = () => {
        cleanupPartial();
        cleanupFinal();
        cleanupError();
        cleanupRef.current = null;
      };

      await emitSttStart();

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      // Silence detection via Web Audio API
      const SILENCE_THRESHOLD = 0.01;
      const SILENCE_TIMEOUT_MS = 3000;
      try {
        const audioCtx = new AudioContext();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const dataArray = new Float32Array(analyser.fftSize);
        let silenceStart: number | null = null;

        const checkSilence = () => {
          if (!audioCtxRef.current) return;
          analyser.getFloatTimeDomainData(dataArray);
          let rms = 0;
          for (let i = 0; i < dataArray.length; i++) rms += dataArray[i] * dataArray[i];
          rms = Math.sqrt(rms / dataArray.length);

          if (rms < SILENCE_THRESHOLD) {
            if (silenceStart === null) silenceStart = Date.now();
            else if (Date.now() - silenceStart > SILENCE_TIMEOUT_MS) {
              stopFnRef.current?.();
              return;
            }
          } else {
            silenceStart = null;
          }
          silenceTimerRef.current = setTimeout(checkSilence, 200);
        };
        silenceTimerRef.current = setTimeout(checkSilence, 1000);
      } catch {
        // AudioContext not available, skip silence detection
      }

      const mediaRecorder = new MediaRecorder(stream, {
        mimeType: MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : "audio/webm",
      });

      mediaRecorder.ondataavailable = async (e) => {
        if (e.data.size > 0) {
          const buffer = await e.data.arrayBuffer();
          emitSttChunk(buffer);
        }
      };

      mediaRecorder.start(500);
      mediaRecorderRef.current = mediaRecorder;
      setIsRecording(true);
    } catch (err: any) {
      if (err.name === "NotAllowedError") {
        setError("请允许麦克风权限");
      } else {
        setError("无法启动录音: " + err.message);
      }
    }
  }, [onPartialText, onFinalText]);

  return { isRecording, isTranscribing, isSupported, partialText, error, startRecording, stopRecording: doStop };
}

interface GenerateDraft {
  prompt: string;
  styleId: string;
  ratioId: string;
  durationId: string;
  episodes: number;
}

const GENERATE_DRAFT_DEFAULT: GenerateDraft = {
  prompt: "",
  styleId: PRESET_STYLES[3].id,
  ratioId: RATIO_OPTIONS[0].id,
  durationId: DURATION_OPTIONS[0].id,
  episodes: 1,
};

export function AIGenerateTab() {
  const router = useRouter();
  const [draft, setDraft, clearDraft, hasDraft] = useDraft<GenerateDraft>("generate", GENERATE_DRAFT_DEFAULT);

  const [prompt, setPromptRaw] = useState(draft.prompt);
  const setPrompt = useCallback((v: string | ((p: string) => string)) => {
    setPromptRaw((prev) => {
      const next = typeof v === "function" ? v(prev) : v;
      setDraft((d) => ({ ...d, prompt: next }));
      return next;
    });
  }, [setDraft]);

  const [selectedStyle, setSelectedStyleRaw] = useState<VisualStyle>(
    () => PRESET_STYLES.find((s) => s.id === draft.styleId) || PRESET_STYLES[3],
  );
  const setSelectedStyle = useCallback((s: VisualStyle) => {
    setSelectedStyleRaw(s);
    setDraft((d) => ({ ...d, styleId: s.id }));
  }, [setDraft]);

  const [selectedRatio, setSelectedRatioRaw] = useState(
    () => RATIO_OPTIONS.find((r) => r.id === draft.ratioId) || RATIO_OPTIONS[0],
  );
  const setSelectedRatio = useCallback((r: { id: string; name: string }) => {
    setSelectedRatioRaw(r);
    setDraft((d) => ({ ...d, ratioId: r.id }));
  }, [setDraft]);

  const [selectedDuration, setSelectedDurationRaw] = useState(
    () => DURATION_OPTIONS.find((d) => d.id === draft.durationId) || DURATION_OPTIONS[0],
  );
  const setSelectedDuration = useCallback((d: { id: string; name: string }) => {
    setSelectedDurationRaw(d);
    setDraft((prev) => ({ ...prev, durationId: d.id }));
  }, [setDraft]);

  const [episodes, setEpisodesRaw] = useState(draft.episodes);
  const setEpisodes = useCallback((n: number) => {
    setEpisodesRaw(n);
    setDraft((d) => ({ ...d, episodes: n }));
  }, [setDraft]);

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [showStylePicker, setShowStylePicker] = useState(false);
  const [showDraftHint, setShowDraftHint] = useState(hasDraft && !!draft.prompt);

  const [streamingText, setStreamingText] = useState("");

  const handlePartialText = useCallback((text: string) => {
    setStreamingText(text);
  }, []);

  const handleFinalText = useCallback((text: string) => {
    setStreamingText("");
    setPrompt((prev) => (prev ? prev + "\n" + text : text));
  }, []);

  const {
    isRecording,
    isTranscribing,
    isSupported: voiceSupported,
    partialText,
    error: voiceError,
    startRecording,
    stopRecording,
  } = useVoiceInput(handlePartialText, handleFinalText);

  function handleVoiceToggle() {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  }

  async function handleGenerate() {
    if (!prompt.trim()) return;

    setCreating(true);
    setError("");

    try {
      const project = await api.createProject({
        name: prompt.slice(0, 20) + (prompt.length > 20 ? "..." : ""),
        visualStyle: selectedStyle.id,
        aspectRatio: selectedRatio.id,
        episodeDuration: selectedDuration.id,
        episodeCount: episodes,
        userPrompt: prompt,
      });

      await api.startPipeline(project.id);
      clearDraft();
      router.push(`/project/${project.id}`);
    } catch (err: any) {
      setError(err.message || "创建失败，请重试");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 text-left">
      {showDraftHint && (
        <div className="flex items-center justify-between rounded-2xl border border-cyan-200/15 bg-cyan-200/10 px-3 py-2">
          <p className="text-xs text-cyan-100/80">已自动恢复上次未完成的创意内容</p>
          <button
            onClick={() => { clearDraft(); setShowDraftHint(false); setPromptRaw(""); }}
            className="flex items-center gap-1 text-xs text-cyan-100/55 transition-colors hover:text-white"
          >
            <X className="h-3 w-3" />
            清除草稿
          </button>
        </div>
      )}

      {/* 文本输入 + 语音按钮 */}
      <div className="relative">
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="告诉我，今天想创作一点什么？"
          className={cn(
            "min-h-[88px] resize-none rounded-[1.45rem] border border-white/[0.085] bg-black/18 p-4 pr-16 text-sm leading-6 text-white/78 shadow-[inset_0_1px_0_rgba(255,255,255,0.055)] placeholder:text-white/30 backdrop-blur-xl transition-all focus-visible:border-cyan-100/26 focus-visible:ring-1 focus-visible:ring-cyan-100/18",
            isRecording && "border-red-300/60 ring-2 ring-red-300/35"
          )}
        />

        {/* 实时识别文字 */}
        {streamingText && (
          <div className="absolute left-4 right-14 bottom-10 pointer-events-none">
            <p className="text-sm text-indigo-400 italic animate-pulse truncate">
              {streamingText}
            </p>
          </div>
        )}

        {/* 右上角提示 */}
        <div className="absolute bottom-3 right-3 flex items-center gap-2">
          {isRecording && (
              <span className="flex items-center gap-1 text-xs text-red-300 animate-pulse">
              <span className="h-2 w-2 rounded-full bg-red-500" />
              录音中...
            </span>
          )}
          {isTranscribing && (
            <span className="flex items-center gap-1 text-xs text-cyan-100/75">
              <Loader2 className="h-3 w-3 animate-spin" />
              识别中...
            </span>
          )}

          {voiceSupported && (
            <button
              type="button"
              onClick={handleVoiceToggle}
              disabled={isTranscribing && !isRecording}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full transition-all",
                isRecording
                  ? "bg-red-500 text-white shadow-lg shadow-red-200 hover:bg-red-600"
                  : isTranscribing
                  ? "bg-cyan-200/8 text-cyan-100/50 cursor-wait"
                  : "border border-white/[0.08] bg-white/[0.065] text-white/52 shadow-sm hover:bg-white/[0.1] hover:text-white/74"
              )}
              title={isRecording ? "停止录音（3秒无声自动停止）" : isTranscribing ? "正在识别..." : "语音输入"}
            >
              {isRecording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-4 w-4" />}
            </button>
          )}
        </div>

        {!voiceSupported && (
          <div className="absolute bottom-3 right-3">
            <span className="flex items-center gap-1 text-xs text-gray-400" title="当前浏览器不支持录音">
              <MicOff className="h-3.5 w-3.5 text-white/35" />
            </span>
          </div>
        )}
      </div>

      {/* 字数/语音提示 */}
      <div className="flex min-h-4 items-center justify-between px-1">
        <p className="text-xs text-white/32">
          {prompt.length > 0 ? `${prompt.length} 字` : ""}
          {voiceSupported && !isRecording && !isTranscribing && prompt.length === 0 && (
            <span>支持语音输入</span>
          )}
          {voiceError && (
            <span className="ml-2 text-red-300">
              {voiceError === "请允许麦克风权限"
                ? "请在浏览器中允许麦克风权限"
                : voiceError.startsWith("stt:")
                  ? "语音识别服务暂时不可用，请稍后再试"
                  : "语音功能异常，请检查网络连接"}
            </span>
          )}
        </p>
      </div>

      {error && (
        <p className="rounded-lg border border-red-300/20 bg-red-500/10 px-3 py-2 text-sm text-red-200">{error}</p>
      )}

      {/* 底部参数栏 */}
      <div className="flex flex-wrap items-center gap-2">
        {/* 风格选择触发按钮 */}
        <button
          type="button"
          onClick={() => setShowStylePicker(true)}
          className="flex h-9 items-center gap-2 rounded-full border border-white/[0.09] bg-black/18 px-3 text-xs font-medium text-white/58 backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/78"
        >
          <Palette className="h-3.5 w-3.5" />
          {selectedStyle.preview ? (
            <img
              src={selectedStyle.preview}
              alt={selectedStyle.name}
              className="h-5 w-5 rounded object-cover"
            />
          ) : (
            <div className={cn("h-4 w-4 rounded bg-gradient-to-br", selectedStyle.color)} />
          )}
          <span>{selectedStyle.name}</span>
          <ChevronDown className="h-3 w-3" />
        </button>

        <SimpleDropdown options={RATIO_OPTIONS} value={selectedRatio} onChange={setSelectedRatio} />
        <SimpleDropdown options={DURATION_OPTIONS} value={selectedDuration} onChange={setSelectedDuration} />

        <div className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.09] bg-black/18 px-3 text-xs font-medium text-white/58 backdrop-blur-xl">
          <span>集数</span>
          <input
            type="number"
            value={episodes}
            onChange={(e) => setEpisodes(Math.max(1, Math.min(100, Number(e.target.value))))}
            min={1}
            max={100}
            className="w-9 border-none bg-transparent text-center text-xs font-semibold text-white/76 outline-none"
          />
          <span className="text-xs text-white/35">✏</span>
        </div>

        <ModelSelector variant="glass" />

        <div className="ml-auto flex items-center gap-2">
          <DirectorReadoutButton getInput={() => prompt} />

          <button
            disabled={!prompt.trim() || creating}
            onClick={handleGenerate}
            className="flex h-10 items-center gap-2 rounded-full border border-cyan-100/20 bg-cyan-100/[0.105] px-5 text-sm font-medium text-white/82 shadow-[0_0_22px_rgba(103,232,249,0.10),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl transition-all hover:-translate-y-0.5 hover:bg-cyan-100/16 hover:text-white disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.065] disabled:text-white/32 disabled:shadow-none"
          >
            {creating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{creating ? "创建中..." : "AI 生成剧本"}</span>
          </button>
        </div>
      </div>

      {/* 风格选择弹窗 */}
      {showStylePicker && (
        <VisualStylePicker
          selected={selectedStyle}
          onSelect={(style) => {
            setSelectedStyle(style);
            setShowStylePicker(false);
          }}
          onClose={() => setShowStylePicker(false)}
        />
      )}
    </div>
  );
}
