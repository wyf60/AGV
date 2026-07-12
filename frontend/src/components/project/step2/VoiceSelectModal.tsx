"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import type { VoiceConfig } from "@/types/project";
import { Button } from "@/components/ui/button";
import { X, Upload, Search, Volume2, Mic, Play, Square, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { emitSttStart, emitSttChunk, emitSttStop, onSttPartial, onSttFinal, onSttError } from "@/lib/socket";

interface VoiceSelectModalProps {
  currentVoice: VoiceConfig | null;
  onClose: () => void;
  onSelect?: (voice: VoiceConfig) => void;
}

type VoiceTab = "my" | "clone" | "public";
type TtsProvider = "doubao" | "minimax" | "mimo" | "apeman";

interface UnifiedVoice {
  id: string;
  name: string;
  provider: string;
  gender?: string;
  genderLabel?: string;
  age?: string;
  language?: string;
  previewUrl?: string;
  tags?: string[];
}

const PROVIDER_LABELS: Record<TtsProvider, string> = {
  doubao: "豆包",
  minimax: "MiniMax",
  mimo: "MiMo",
  apeman: "猿辅导",
};

type CloneEngine = "minimax" | "apeman" | "indextts";

export function VoiceSelectModal({ currentVoice, onClose, onSelect }: VoiceSelectModalProps) {
  const [activeTab, setActiveTab] = useState<VoiceTab>("public");

  // --- Public tab state ---
  const [provider, setProvider] = useState<TtsProvider>("doubao");
  const [voices, setVoices] = useState<UnifiedVoice[]>([]);
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [genderFilter, setGenderFilter] = useState<string>("");
  const [ageFilter, setAgeFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedVoice, setSelectedVoice] = useState<string | null>(currentVoice?.voiceId || null);
  const [selectedProvider, setSelectedProvider] = useState<string>(currentVoice?.type === "public" ? "doubao" : "doubao");

  // --- Preview audio state ---
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // --- Clone tab state ---
  const [cloneEngine, setCloneEngine] = useState<CloneEngine>("indextts");
  const [cloneName, setCloneName] = useState(`我的音色${Date.now().toString().slice(-6)}`);
  const [clonePrompt, setClonePrompt] = useState("");
  const [clonePreviewText, setClonePreviewText] = useState("你好，这是我的声音。");
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [cloneRefText, setCloneRefText] = useState("");
  const [cloning, setCloning] = useState(false);

  // --- IndexTTS-2 specific state ---
  const [idxEmoMode, setIdxEmoMode] = useState<"none" | "audio" | "text">("none");
  const [idxEmoFile, setIdxEmoFile] = useState<File | null>(null);
  const [idxEmoAlpha, setIdxEmoAlpha] = useState(1.0);
  const [idxEmoText, setIdxEmoText] = useState("");
  const [idxResultUrl, setIdxResultUrl] = useState<string | null>(null);
  const [idxPlaying, setIdxPlaying] = useState(false);
  const [idxRefTranscript, setIdxRefTranscript] = useState("");
  const cloneEngineRef = useRef<CloneEngine>(cloneEngine);
  cloneEngineRef.current = cloneEngine;

  // --- My voices tab state ---
  const [myVoices, setMyVoices] = useState<any[]>([]);
  const [loadingMyVoices, setLoadingMyVoices] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // --- Recording state ---
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const sttUnsubsRef = useRef<Array<() => void>>([]);

  // Load voices from local static JSON (instant), fallback to backend API
  useEffect(() => {
    if (activeTab !== "public") return;
    let cancelled = false;
    setLoadingVoices(true);

    const loadVoices = async () => {
      try {
        const res = await fetch(`/voices/${provider}.json`);
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) {
            setVoices(data.voices || []);
            setGenderFilter("");
            setAgeFilter("");
            setSearchQuery("");
          }
          return;
        }
      } catch {}
      // Fallback to backend API if local file unavailable
      try {
        const data = await api.getVoices(provider);
        if (!cancelled) {
          setVoices(data.voices || []);
          setGenderFilter("");
          setAgeFilter("");
          setSearchQuery("");
        }
      } catch {
        if (!cancelled) setVoices([]);
      }
    };

    loadVoices().finally(() => { if (!cancelled) setLoadingVoices(false); });
    return () => { cancelled = true; };
  }, [provider, activeTab]);

  // Fetch my voices (from all providers)
  useEffect(() => {
    if (activeTab !== "my") return;
    let cancelled = false;
    setLoadingMyVoices(true);
    Promise.all([
      api.getMyVoices("minimax").then((d) => d.voices).catch(() => []),
      api.getMyVoices("indextts").then((d) => d.voices).catch(() => []),
    ]).then(([minimax, indextts]) => {
      if (!cancelled) setMyVoices([...indextts, ...minimax]);
    }).finally(() => { if (!cancelled) setLoadingMyVoices(false); });
    return () => { cancelled = true; };
  }, [activeTab]);

  // Compute filter options dynamically
  const genderOptions = [...new Set(voices.map((v) => v.genderLabel).filter(Boolean))] as string[];
  const ageOptions = [...new Set(voices.map((v) => v.age).filter(Boolean))] as string[];

  const filteredVoices = voices.filter((v) => {
    if (genderFilter && v.genderLabel !== genderFilter) return false;
    if (ageFilter && v.age !== ageFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const matches = v.name.toLowerCase().includes(q)
        || v.tags?.some((t) => t.toLowerCase().includes(q))
        || v.id.toLowerCase().includes(q);
      if (!matches) return false;
    }
    return true;
  });

  // Refresh voices from external API
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const result = await api.refreshVoices(provider);
      if (result.data?.[provider]?.voices) {
        setVoices(result.data[provider].voices);
      }
    } catch { /* ignore */ }
    finally { setRefreshing(false); }
  };

  // Audio preview
  const handlePlay = useCallback(async (voice: UnifiedVoice) => {
    if (playingId === voice.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }

    setPreviewLoading(voice.id);
    try {
      let url = voice.previewUrl;
      if (!url) {
        const result = await api.previewVoice(voice.provider, voice.id);
        url = result.audioUrl;
      }
      if (audioRef.current) {
        audioRef.current.pause();
      }
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => setPlayingId(null);
      await audio.play();
      setPlayingId(voice.id);
    } catch {
      setPlayingId(null);
    } finally {
      setPreviewLoading(null);
    }
  }, [playingId]);

  // Clone handlers
  const handleCloneMinimax = async () => {
    if (!cloneName || !clonePrompt || !clonePreviewText) return;
    setCloning(true);
    try {
      const result = await api.cloneVoiceMinimax(cloneName, clonePrompt, clonePreviewText);
      if (result.previewAudioUrl) {
        const audio = new Audio(result.previewAudioUrl);
        audioRef.current = audio;
        audio.play();
      }
      setActiveTab("my");
    } catch (err: any) {
      alert(err.message || "克隆失败");
    } finally {
      setCloning(false);
    }
  };

  const [cloneResultUrl, setCloneResultUrl] = useState<string | null>(null);

  const handleCloneApeman = async () => {
    if (!cloneFile || !cloneRefText || !clonePreviewText) return;
    setCloning(true);
    setCloneResultUrl(null);
    try {
      const formData = new FormData();
      formData.append("audio", cloneFile);
      formData.append("text", clonePreviewText);
      formData.append("referenceText", cloneRefText);
      formData.append("voiceName", cloneName);
      const result = await api.cloneVoiceApeman(formData);
      if (result.audioUrl) {
        setCloneResultUrl(result.audioUrl);
        const audio = new Audio(result.audioUrl);
        audioRef.current = audio;
        audio.play();
      }
    } catch (err: any) {
      alert(err.message || "克隆失败");
    } finally {
      setCloning(false);
    }
  };

  const handleCloneIndextts = async () => {
    if (!cloneFile || !clonePreviewText) return;
    setCloning(true);
    setIdxResultUrl(null);
    try {
      const formData = new FormData();
      formData.append("audio", cloneFile);
      formData.append("text", clonePreviewText);
      formData.append("voiceName", cloneName);

      if (idxEmoMode === "audio" && idxEmoFile) {
        formData.append("emoAudio", idxEmoFile);
        formData.append("emoAlpha", String(idxEmoAlpha));
      } else if (idxEmoMode === "text") {
        formData.append("useEmoText", "true");
        if (idxEmoText) formData.append("emoText", idxEmoText);
        formData.append("emoAlpha", String(idxEmoAlpha));
      }

      const result = await api.cloneVoiceIndextts(formData);
      if (result.audioUrl) {
        setIdxResultUrl(result.audioUrl);
        const audio = new Audio(result.audioUrl);
        audioRef.current = audio;
        setIdxPlaying(true);
        audio.onended = () => setIdxPlaying(false);
        audio.onerror = () => setIdxPlaying(false);
        audio.play().catch(() => setIdxPlaying(false));
      }
      // Refresh my voices list so the new voice appears
      api.getMyVoices("indextts").then((d) => {
        setMyVoices((prev) => [...d.voices, ...prev.filter((v: any) => v.provider !== "indextts")]);
      }).catch(() => {});
    } catch (err: any) {
      alert(err.message || "IndexTTS 克隆失败");
    } finally {
      setCloning(false);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      setRecordedAudioUrl(null);
      setCloneRefText("");
      setIdxRefTranscript("");
      setTranscribing(true);

      // Start WebSocket STT session
      await emitSttStart();

      // Listen for streaming transcription results
      const cleanup = () => {
        sttUnsubsRef.current.forEach((unsub) => unsub());
        sttUnsubsRef.current = [];
      };
      const unsubPartial = onSttPartial(({ text }) => {
        if (text) {
          setCloneRefText(text);
          if (cloneEngineRef.current === "indextts") setIdxRefTranscript(text);
        }
      });
      const unsubFinal = onSttFinal(({ text }) => {
        if (text) {
          setCloneRefText(text);
          if (cloneEngineRef.current === "indextts") setIdxRefTranscript(text);
        }
        setTranscribing(false);
        cleanup();
      });
      const unsubError = onSttError(({ message }) => {
        console.warn("[STT] Error:", message);
        setTranscribing(false);
        cleanup();
      });
      sttUnsubsRef.current = [unsubPartial, unsubFinal, unsubError];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          chunksRef.current.push(e.data);
          // Send chunk to backend for streaming STT
          e.data.arrayBuffer().then((buf) => emitSttChunk(buf));
        }
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        const file = new File([blob], `recording-${Date.now()}.webm`, { type: 'audio/webm' });
        setCloneFile(file);
        setRecordedAudioUrl(URL.createObjectURL(blob));
        // Signal end of STT session for final result
        emitSttStop();
      };

      // Send chunks every 250ms for streaming
      mediaRecorder.start(250);
      setRecording(true);
    } catch {
      alert("无法访问麦克风，请检查权限设置");
      setTranscribing(false);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
    // Keep transcribing=true, it will be set to false by stt:final or stt:error
    // Safety timeout: force end transcribing if no response in 15s
    setTimeout(() => {
      setTranscribing((prev) => {
        if (prev) {
          sttUnsubsRef.current.forEach((unsub) => unsub());
          sttUnsubsRef.current = [];
        }
        return false;
      });
    }, 15000);
  };

  const tabs = [
    { id: "my" as const, label: "我的音色" },
    { id: "clone" as const, label: "音色克隆" },
    { id: "public" as const, label: "公共音色" },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

      <div className="relative w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold text-gray-800">切换音色</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-6 border-b border-gray-100 mb-4">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "pb-2 text-sm font-medium transition-colors",
                activeTab === tab.id
                  ? "text-indigo-600 border-b-2 border-indigo-600"
                  : "text-gray-500 hover:text-gray-700"
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* ==================== My Voices Tab ==================== */}
        {activeTab === "my" && (
          <div className="min-h-[300px]">
            {loadingMyVoices ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              </div>
            ) : myVoices.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                <Mic className="h-10 w-10 mb-3 text-gray-300" />
                <p className="text-sm">暂无克隆音色</p>
                <p className="text-xs mt-1">前往「音色克隆」Tab 创建</p>
              </div>
            ) : (
              <>
                {/* IndexTTS-2 voices */}
                {(() => {
                  const idxGroup = myVoices.filter((v: any) => v.provider === "indextts");
                  if (idxGroup.length === 0) return null;
                  return (
                    <div className="mb-4">
                      <h4 className="text-[11px] font-medium text-emerald-600 mb-2">
                        IndexTTS-2 克隆音色
                        <span className="ml-1 text-gray-400">({idxGroup.length})</span>
                      </h4>
                      <div className="grid grid-cols-3 gap-3 max-h-[240px] overflow-y-auto">
                        {idxGroup.map((voice: any) => (
                          <div
                            key={voice.id}
                            onClick={() => { setSelectedVoice(voice.id); setSelectedProvider(voice.provider); }}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-all cursor-pointer group relative",
                              selectedVoice === voice.id
                                ? "border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200"
                                : "border-gray-200 hover:border-emerald-200 hover:bg-gray-50"
                            )}
                          >
                            <div
                              className="h-8 w-8 rounded-full bg-emerald-100 flex items-center justify-center shrink-0 hover:bg-emerald-200 transition-colors"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlay({ id: voice.id, name: voice.name, provider: voice.provider, previewUrl: voice.previewUrl });
                              }}
                            >
                              {previewLoading === voice.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                              ) : playingId === voice.id ? (
                                <Square className="h-3 w-3 text-emerald-600 fill-emerald-600" />
                              ) : (
                                <Play className="h-3.5 w-3.5 text-emerald-500" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-gray-800 truncate">{voice.name}</p>
                              <p className="text-[9px] text-emerald-500">IndexTTS-2</p>
                            </div>
                            <button
                              className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-all"
                              title="删除音色"
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (!confirm(`确定删除音色「${voice.name}」？`)) return;
                                try {
                                  await api.deleteMyVoice(voice.id, voice.provider);
                                  setMyVoices((prev) => prev.filter((v: any) => v.id !== voice.id));
                                } catch (err: any) {
                                  alert(err.message || "删除失败");
                                }
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                {/* MiniMax voices - Group by source */}
                {(["voice_design", "voice_clone"] as const).map((source) => {
                  const group = myVoices.filter((v: any) => v.provider !== "indextts" && v.source === source);
                  if (group.length === 0) return null;
                  return (
                    <div key={source} className="mb-4">
                      <h4 className="text-[11px] font-medium text-gray-500 mb-2">
                        {source === "voice_design" ? "MiniMax 文字设计" : "MiniMax 音频克隆"}
                        <span className="ml-1 text-gray-400">({group.length})</span>
                      </h4>
                      <div className="grid grid-cols-3 gap-3 max-h-[240px] overflow-y-auto">
                        {group.map((voice: any) => (
                          <div
                            key={voice.id}
                            onClick={() => { setSelectedVoice(voice.id); setSelectedProvider(voice.provider); }}
                            className={cn(
                              "flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-all cursor-pointer group relative",
                              selectedVoice === voice.id
                                ? "border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200"
                                : "border-gray-200 hover:border-indigo-200 hover:bg-gray-50"
                            )}
                          >
                            {/* Play button */}
                            <div
                              className="h-8 w-8 rounded-full bg-indigo-100 flex items-center justify-center shrink-0 hover:bg-indigo-200 transition-colors"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePlay({ id: voice.id, name: voice.name, provider: voice.provider, previewUrl: voice.previewUrl });
                              }}
                            >
                              {previewLoading === voice.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                              ) : playingId === voice.id ? (
                                <Square className="h-3 w-3 text-indigo-600 fill-indigo-600" />
                              ) : (
                                <Play className="h-3.5 w-3.5 text-indigo-500" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-gray-800 truncate">{voice.name}</p>
                              <p className="text-[9px] text-gray-400">{voice.provider}</p>
                            </div>
                            {/* Delete button */}
                            <button
                              className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-all"
                              title="删除音色"
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (!confirm(`确定删除音色「${voice.name}」？`)) return;
                                try {
                                  await api.deleteMyVoice(voice.id, voice.provider);
                                  setMyVoices((prev) => prev.filter((v: any) => v.id !== voice.id));
                                } catch (err: any) {
                                  alert(err.message || "删除失败");
                                }
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {/* Voices without a recognized source (exclude indextts) */}
                {myVoices.filter((v: any) => v.provider !== "indextts" && !["voice_design", "voice_clone"].includes(v.source)).length > 0 && (
                  <div className="mb-4">
                    <h4 className="text-[11px] font-medium text-gray-500 mb-2">其他</h4>
                    <div className="grid grid-cols-3 gap-3">
                      {myVoices.filter((v: any) => v.provider !== "indextts" && !["voice_design", "voice_clone"].includes(v.source)).map((voice: any) => (
                        <div
                          key={voice.id}
                          onClick={() => { setSelectedVoice(voice.id); setSelectedProvider(voice.provider); }}
                          className={cn(
                            "flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-all cursor-pointer group relative",
                            selectedVoice === voice.id
                              ? "border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200"
                              : "border-gray-200 hover:border-indigo-200 hover:bg-gray-50"
                          )}
                        >
                          <div
                            className="h-8 w-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0 hover:bg-indigo-100 transition-colors"
                            onClick={(e) => {
                              e.stopPropagation();
                              handlePlay({ id: voice.id, name: voice.name, provider: voice.provider, previewUrl: voice.previewUrl });
                            }}
                          >
                            {previewLoading === voice.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                            ) : playingId === voice.id ? (
                              <Square className="h-3 w-3 text-indigo-600 fill-indigo-600" />
                            ) : (
                              <Play className="h-3.5 w-3.5 text-gray-500" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-gray-800 truncate">{voice.name}</p>
                          </div>
                          <button
                            className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 p-1 rounded text-gray-300 hover:text-red-500 hover:bg-red-50 transition-all"
                            title="删除音色"
                            onClick={async (e) => {
                              e.stopPropagation();
                              if (!confirm(`确定删除音色「${voice.name}」？`)) return;
                              try {
                                await api.deleteMyVoice(voice.id, voice.provider);
                                setMyVoices((prev) => prev.filter((v: any) => v.id !== voice.id));
                              } catch (err: any) {
                                alert(err.message || "删除失败");
                              }
                            }}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ==================== Clone Tab ==================== */}
        {activeTab === "clone" && (
          <div className="space-y-4 min-h-[300px]">
            {/* Engine selector */}
            <div className="flex gap-2 mb-3">
              <button
                onClick={() => setCloneEngine("minimax")}
                className={cn("px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
                  cloneEngine === "minimax" ? "bg-indigo-100 text-indigo-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200")}
              >
                MiniMax 文字设计
              </button>
              <button
                onClick={() => setCloneEngine("apeman")}
                className={cn("px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
                  cloneEngine === "apeman" ? "bg-indigo-100 text-indigo-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200")}
              >
                猿辅导 音频克隆
              </button>
              <button
                onClick={() => setCloneEngine("indextts")}
                className={cn("px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
                  cloneEngine === "indextts" ? "bg-indigo-100 text-indigo-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200")}
              >
                IndexTTS-2 克隆
              </button>
            </div>

            {cloneEngine === "minimax" && (
              <>
                <div className="rounded-lg bg-blue-50 px-4 py-2.5 text-xs text-blue-700">
                  通过文字描述生成 MiniMax 音色，适合描述一个理想中的声音特征。
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">音色名称</label>
                  <input type="text" value={cloneName} onChange={(e) => setCloneName(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">音色描述</label>
                  <textarea value={clonePrompt} onChange={(e) => setClonePrompt(e.target.value)}
                    placeholder="例如：一个温柔的女性声音，语速较慢，带有治愈感"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300 h-20 resize-none" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">试听文本</label>
                  <input type="text" value={clonePreviewText} onChange={(e) => setClonePreviewText(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300" />
                </div>
                <Button className="w-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-600"
                  disabled={cloning || !cloneName || !clonePrompt || !clonePreviewText}
                  onClick={handleCloneMinimax}>
                  {cloning ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  生成音色
                </Button>
              </>
            )}

            {cloneEngine === "apeman" && (
              <>
                <div className="rounded-lg bg-blue-50 px-4 py-2.5 text-xs text-blue-700">
                  上传一段 5-30s 的真人音频，系统将模仿该音色进行合成（One-Shot 克隆）。
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">音色名称</label>
                  <input type="text" value={cloneName} onChange={(e) => setCloneName(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">参考音频 <span className="text-xs text-gray-400 font-normal">（上传文件或直接录音）</span></label>
                  <div className="flex gap-3">
                    {/* Upload area */}
                    <div className="relative flex-1">
                      <input type="file" accept="audio/*"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          setCloneFile(file);
                          setTranscribing(true);
                          try {
                            const { text } = await api.transcribeAudio(file);
                            if (text) setCloneRefText(text);
                          } catch {}
                          finally { setTranscribing(false); }
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer" />
                      <div className="flex items-center justify-center rounded-xl border-2 border-dashed border-gray-200 py-6 hover:border-indigo-300 transition-colors cursor-pointer">
                        <div className="text-center">
                          <Upload className="h-5 w-5 text-gray-400 mx-auto mb-1" />
                          <p className="text-xs text-gray-500">{cloneFile ? cloneFile.name : "上传音频"}</p>
                        </div>
                      </div>
                    </div>
                    {/* Record button */}
                    <button
                      type="button"
                      onClick={recording ? stopRecording : startRecording}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-xl border-2 px-4 py-6 transition-all shrink-0",
                        recording
                          ? "border-red-400 bg-red-50 text-red-600"
                          : "border-gray-200 hover:border-indigo-300 text-gray-500 hover:text-indigo-600"
                      )}
                    >
                      <Mic className={cn("h-5 w-5 mb-1", recording && "animate-pulse")} />
                      <span className="text-xs font-medium">{recording ? "停止" : "录音"}</span>
                    </button>
                  </div>
                  {/* Playback recorded audio */}
                  {recordedAudioUrl && !recording && (
                    <div className="flex items-center gap-2 mt-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          const btn = e.currentTarget;
                          const audio = new Audio(recordedAudioUrl);
                          btn.classList.add("text-green-600");
                          btn.querySelector("span")!.textContent = "播放中...";
                          audio.onended = () => {
                            btn.classList.remove("text-green-600");
                            btn.querySelector("span")!.textContent = "试听录音";
                          };
                          audio.play();
                        }}
                        className="flex items-center gap-1.5 text-xs text-indigo-600 hover:text-indigo-700 transition-colors"
                      >
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>试听录音</span>
                      </button>
                      <span className="text-[10px] text-gray-400">{cloneFile?.name}</span>
                    </div>
                  )}
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">
                    参考音频对应文本
                    {recording && <span className="ml-2 text-xs text-green-500 font-normal"><Loader2 className="inline h-3 w-3 animate-spin mr-1" />实时识别中...</span>}
                    {!recording && transcribing && <span className="ml-2 text-xs text-indigo-500 font-normal"><Loader2 className="inline h-3 w-3 animate-spin mr-1" />转录中...</span>}
                  </label>
                  <input type="text" value={cloneRefText} onChange={(e) => setCloneRefText(e.target.value)}
                    placeholder={recording ? "正在边说边识别..." : transcribing ? "正在识别音频内容..." : "请输入参考音频中说的内容（上传或录音后自动填写）"}
                    className={cn(
                      "w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-indigo-300",
                      recording ? "border-green-300 bg-green-50" : "border-gray-200"
                    )} />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">试听文本</label>
                  <input type="text" value={clonePreviewText} onChange={(e) => setClonePreviewText(e.target.value)}
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300" />
                </div>
                <Button className="w-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-600"
                  disabled={cloning || !cloneFile || !cloneRefText || !clonePreviewText}
                  onClick={handleCloneApeman}>
                  {cloning ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  克隆并试听
                </Button>
                {cloneResultUrl && (
                  <div className="flex items-center gap-3 mt-3 p-3 rounded-lg bg-green-50 border border-green-200">
                    <Volume2 className="h-4 w-4 text-green-600 flex-shrink-0" />
                    <span className="text-sm text-green-700 flex-1">克隆成功！</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        const btn = e.currentTarget;
                        if (audioRef.current) { audioRef.current.pause(); }
                        const audio = new Audio(cloneResultUrl);
                        audioRef.current = audio;
                        btn.textContent = "播放中...";
                        audio.onended = () => { btn.textContent = "重新播放"; };
                        audio.onerror = () => { btn.textContent = "播放失败"; };
                        audio.play().catch(() => { btn.textContent = "播放失败"; });
                      }}
                      className="px-3 py-1 text-xs bg-green-600 text-white rounded-full hover:bg-green-700 transition-colors"
                    >
                      重新播放
                    </button>
                  </div>
                )}
              </>
            )}

            {cloneEngine === "indextts" && (
              <>
                <div className="rounded-lg bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700">
                  使用本地 IndexTTS-2 模型进行 Zero-Shot 语音克隆，支持情感控制。上传 5-30s 参考音频即可。克隆成功后将保存到「我的音色」。
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">音色名称</label>
                  <input type="text" value={cloneName} onChange={(e) => setCloneName(e.target.value)}
                    placeholder="给这个音色起个名字"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-emerald-300" />
                </div>
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">参考音频 <span className="text-xs text-gray-400 font-normal">（上传音色参考文件或直接录音）</span></label>
                  <div className="flex gap-3">
                    <div className="relative flex-1">
                      <input type="file" accept="audio/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) setCloneFile(file);
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer" />
                      <div className="flex items-center justify-center rounded-xl border-2 border-dashed border-gray-200 py-6 hover:border-emerald-300 transition-colors cursor-pointer">
                        <div className="text-center">
                          <Upload className="h-5 w-5 text-gray-400 mx-auto mb-1" />
                          <p className="text-xs text-gray-500">{cloneFile ? cloneFile.name : "上传参考音频"}</p>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={recording ? stopRecording : startRecording}
                      className={cn(
                        "flex flex-col items-center justify-center rounded-xl border-2 px-4 py-6 transition-all shrink-0",
                        recording
                          ? "border-red-400 bg-red-50 text-red-600"
                          : "border-gray-200 hover:border-emerald-300 text-gray-500 hover:text-emerald-600"
                      )}
                    >
                      <Mic className={cn("h-5 w-5 mb-1", recording && "animate-pulse")} />
                      <span className="text-xs font-medium">{recording ? "停止" : "录音"}</span>
                    </button>
                  </div>
                  {recordedAudioUrl && !recording && (
                    <div className="flex items-center gap-2 mt-2">
                      <button type="button"
                        onClick={() => { const a = new Audio(recordedAudioUrl); a.play(); }}
                        className="flex items-center gap-1.5 text-xs text-emerald-600 hover:text-emerald-700 transition-colors">
                        <Volume2 className="h-3.5 w-3.5" /><span>试听录音</span>
                      </button>
                    </div>
                  )}
                </div>
                {/* Transcript from recording (read-only) */}
                {(idxRefTranscript || recording) && (
                  <div>
                    <label className="text-sm font-medium text-gray-700 mb-1 block">
                      录音转录文本
                      {recording && <span className="ml-2 text-xs text-green-500 font-normal"><Loader2 className="inline h-3 w-3 animate-spin mr-1" />实时识别中...</span>}
                    </label>
                    <div className={cn(
                      "w-full rounded-lg border px-3 py-2 text-sm min-h-[36px] bg-gray-50 text-gray-600",
                      recording ? "border-green-300 bg-green-50" : "border-gray-200"
                    )}>
                      {idxRefTranscript || (recording ? "正在识别..." : "")}
                    </div>
                  </div>
                )}
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">试听文本 <span className="text-xs text-gray-400 font-normal">（克隆后用此文本试听效果）</span></label>
                  <textarea value={clonePreviewText} onChange={(e) => setClonePreviewText(e.target.value)}
                    placeholder="输入要试听的文本内容"
                    className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-emerald-300 h-16 resize-none" />
                </div>

                {/* Emotion control */}
                <div>
                  <label className="text-sm font-medium text-gray-700 mb-1 block">情感控制 <span className="text-xs text-gray-400 font-normal">（可选）</span></label>
                  <div className="flex gap-2 mb-2">
                    <button onClick={() => setIdxEmoMode("none")}
                      className={cn("px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors",
                        idxEmoMode === "none" ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>
                      无情感
                    </button>
                    <button onClick={() => setIdxEmoMode("audio")}
                      className={cn("px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors",
                        idxEmoMode === "audio" ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>
                      情感参考音频
                    </button>
                    <button onClick={() => setIdxEmoMode("text")}
                      className={cn("px-2.5 py-1 rounded-full text-[11px] font-medium transition-colors",
                        idxEmoMode === "text" ? "bg-emerald-100 text-emerald-700" : "bg-gray-100 text-gray-500 hover:bg-gray-200")}>
                      文本情感引导
                    </button>
                  </div>

                  {idxEmoMode === "audio" && (
                    <div className="space-y-2">
                      <div className="relative">
                        <input type="file" accept="audio/*"
                          onChange={(e) => { const f = e.target.files?.[0]; if (f) setIdxEmoFile(f); }}
                          className="absolute inset-0 opacity-0 cursor-pointer" />
                        <div className="flex items-center rounded-lg border border-dashed border-gray-200 px-3 py-2.5 hover:border-emerald-300 transition-colors cursor-pointer">
                          <Upload className="h-4 w-4 text-gray-400 mr-2" />
                          <span className="text-xs text-gray-500">{idxEmoFile ? idxEmoFile.name : "上传情感参考音频"}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-500 shrink-0">情感强度</span>
                        <input type="range" min="0" max="1" step="0.05" value={idxEmoAlpha}
                          onChange={(e) => setIdxEmoAlpha(parseFloat(e.target.value))}
                          className="flex-1 h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-emerald-500" />
                        <span className="text-xs text-gray-600 w-8 text-right">{idxEmoAlpha.toFixed(2)}</span>
                      </div>
                    </div>
                  )}

                  {idxEmoMode === "text" && (
                    <div className="space-y-2">
                      <textarea value={idxEmoText} onChange={(e) => setIdxEmoText(e.target.value)}
                        placeholder="输入情感描述文本，如：愤怒地说、温柔地低语、激动地大喊（留空则自动从合成文本推断情感）"
                        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-emerald-300 h-14 resize-none" />
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-500 shrink-0">情感强度</span>
                        <input type="range" min="0" max="1" step="0.05" value={idxEmoAlpha}
                          onChange={(e) => setIdxEmoAlpha(parseFloat(e.target.value))}
                          className="flex-1 h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer accent-emerald-500" />
                        <span className="text-xs text-gray-600 w-8 text-right">{idxEmoAlpha.toFixed(2)}</span>
                      </div>
                      <p className="text-[10px] text-gray-400">建议情感强度设为 0.6 左右，效果更自然</p>
                    </div>
                  )}
                </div>

                <Button className="w-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700"
                  disabled={cloning || !cloneFile || !clonePreviewText}
                  onClick={handleCloneIndextts}>
                  {cloning ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  克隆并试听
                </Button>

                {idxResultUrl && (
                  <div className="flex items-center gap-3 mt-3 p-3 rounded-lg bg-emerald-50 border border-emerald-200">
                    <Volume2 className="h-4 w-4 text-emerald-600 flex-shrink-0" />
                    <span className="text-sm text-emerald-700 flex-1">克隆成功！</span>
                    <button type="button"
                      onClick={() => {
                        try { if (audioRef.current) audioRef.current.pause(); } catch {}
                        const url = idxResultUrl;
                        if (!url) return;
                        const audio = new Audio(url);
                        audioRef.current = audio;
                        setIdxPlaying(true);
                        audio.onended = () => setIdxPlaying(false);
                        audio.onerror = () => { setIdxPlaying(false); alert("播放失败，请重新克隆"); };
                        audio.play().catch((e) => { setIdxPlaying(false); console.error("Play error:", e); });
                      }}
                      className="px-3 py-1 text-xs bg-emerald-600 text-white rounded-full hover:bg-emerald-700 transition-colors">
                      {idxPlaying ? "播放中..." : "播放试听"}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ==================== Public Voices Tab ==================== */}
        {activeTab === "public" && (
          <div className="min-h-[300px]">
            {/* Provider tabs + refresh */}
            <div className="flex items-center gap-2 mb-3">
              {(Object.keys(PROVIDER_LABELS) as TtsProvider[]).map((p) => (
                <button key={p} onClick={() => setProvider(p)}
                  className={cn("px-3 py-1.5 rounded-full text-xs font-medium transition-colors",
                    provider === p ? "bg-indigo-100 text-indigo-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200")}>
                  {PROVIDER_LABELS[p]}
                </button>
              ))}
              <button
                onClick={handleRefresh}
                disabled={refreshing || provider === "apeman"}
                title="从远程 API 刷新音色库"
                className="ml-auto p-1.5 rounded-lg text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-40 transition-colors"
              >
                <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} />
              </button>
            </div>

            {/* Search + Filters */}
            <div className="flex gap-2 mb-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索音色"
                  className="w-full rounded-lg border border-gray-200 pl-9 pr-3 py-2 text-sm outline-none focus:border-indigo-300" />
              </div>
              {genderOptions.length > 0 && (
                <select value={genderFilter} onChange={(e) => setGenderFilter(e.target.value)}
                  className="rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300">
                  <option value="">性别</option>
                  {genderOptions.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              )}
              {ageOptions.length > 0 && (
                <select value={ageFilter} onChange={(e) => setAgeFilter(e.target.value)}
                  className="rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-indigo-300">
                  <option value="">年龄/分类</option>
                  {ageOptions.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
              )}
            </div>

            {/* Voice grid */}
            {loadingVoices ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="h-6 w-6 animate-spin text-indigo-500" />
              </div>
            ) : filteredVoices.length === 0 ? (
              <div className="flex items-center justify-center py-16 text-gray-400 text-sm">
                暂无匹配的音色
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3 max-h-[320px] overflow-y-auto">
                {filteredVoices.map((voice) => (
                  <button
                    key={`${voice.provider}-${voice.id}`}
                    onClick={() => { setSelectedVoice(voice.id); setSelectedProvider(voice.provider); }}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-all group relative",
                      selectedVoice === voice.id && selectedProvider === voice.provider
                        ? "border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200"
                        : "border-gray-200 hover:border-indigo-200 hover:bg-gray-50"
                    )}
                  >
                    {/* Play button */}
                    <div
                      className="h-8 w-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0 hover:bg-indigo-100 transition-colors"
                      onClick={(e) => { e.stopPropagation(); handlePlay(voice); }}
                    >
                      {previewLoading === voice.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-500" />
                      ) : playingId === voice.id ? (
                        <Square className="h-3 w-3 text-indigo-600 fill-indigo-600" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-gray-500 group-hover:text-indigo-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-gray-800 truncate">{voice.name}</p>
                      <div className="flex gap-1 mt-0.5 flex-wrap">
                        {voice.genderLabel && <span className="text-[9px] text-gray-500">{voice.genderLabel}</span>}
                        {voice.age && <span className="text-[9px] text-gray-400">{voice.age}</span>}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex justify-end gap-3 mt-6 pt-4 border-t border-gray-100">
          <Button variant="outline" onClick={onClose} className="rounded-full px-6">
            取消
          </Button>
          <Button
            disabled={!selectedVoice}
            onClick={() => {
              if (!selectedVoice) return;
              const voice = voices.find((v) => v.id === selectedVoice && v.provider === selectedProvider)
                || myVoices.find((v: any) => v.id === selectedVoice);
              if (voice && onSelect) {
                const isMyVoice = myVoices.find((v: any) => v.id === selectedVoice);
                onSelect({
                  type: isMyVoice ? 'cloned' : 'public',
                  voiceId: voice.id,
                  voiceName: voice.name,
                  gender: (voice.genderLabel === "男声" ? "男" : voice.genderLabel === "女声" ? "女" : "男") as "男" | "女",
                  tags: voice.tags || [],
                  provider: voice.provider || selectedProvider,
                });
              }
              onClose();
            }}
            className="rounded-full bg-indigo-600 px-6 hover:bg-indigo-700"
          >
            确认
          </Button>
        </div>
      </div>
    </div>
  );
}
