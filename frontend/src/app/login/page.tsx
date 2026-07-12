"use client";

import { Suspense, useState, useRef, useCallback, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Loader2,
  Film,
  Sparkles,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

const SHOWCASE_VIDEOS = [
  "/videos/login-bg.mp4",
  "/videos/login-bg-1.mp4",
];

function LoginPageContent() {
  const { login, setupInitialAdmin, initializationRequired, authMode, isAuthenticated } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  useEffect(() => {
    if (authMode === "dev" || isAuthenticated) {
      router.replace(nextPath);
    }
  }, [authMode, isAuthenticated, nextPath, router]);
  const [emailOrPhone, setEmailOrPhone] = useState("");
  const [password, setPassword] = useState("");
  const [nickname, setNickname] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [isMuted, setIsMuted] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);
  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);

  const totalVideos = SHOWCASE_VIDEOS.length;

  const switchTo = useCallback(
    (idx: number) => {
      if (idx === activeIdx || totalVideos <= 1) return;
      setActiveIdx(idx);
    },
    [activeIdx, totalVideos],
  );

  const goPrev = useCallback(() => {
    switchTo((activeIdx - 1 + totalVideos) % totalVideos);
  }, [activeIdx, totalVideos, switchTo]);

  const goNext = useCallback(() => {
    switchTo((activeIdx + 1) % totalVideos);
  }, [activeIdx, totalVideos, switchTo]);

  useEffect(() => {
    videoRefs.current.forEach((v, i) => {
      if (!v) return;
      if (i === activeIdx) {
        v.play().catch(() => {});
      } else {
        v.pause();
      }
    });
  }, [activeIdx]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (initializationRequired) {
        await setupInitialAdmin({ phone: emailOrPhone, password, nickname: nickname || undefined });
      } else {
        await login(emailOrPhone, password);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "操作失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#050607] text-white">
      {/* Left: video showcase */}
      <div className="hidden lg:block lg:w-[55%] relative overflow-hidden group">
        {/* Sliding video track */}
        <div
          className="absolute inset-0 flex transition-transform duration-500 ease-in-out"
          style={{ transform: `translateX(-${activeIdx * 100}%)` }}
        >
          {SHOWCASE_VIDEOS.map((src, i) => (
            <video
              key={src}
              ref={(el) => { videoRefs.current[i] = el; }}
              autoPlay={i === 0}
              loop
              muted={isMuted}
              playsInline
              className="h-full w-full object-cover flex-shrink-0"
              style={{ minWidth: "100%" }}
            >
              <source src={src} type="video/mp4" />
            </video>
          ))}
        </div>

        {/* Gradient overlay */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-black/40" />

        {/* Top-right controls: sound toggle */}
        <button
          onClick={() => {
            const next = !isMuted;
            setIsMuted(next);
            videoRefs.current.forEach((v) => { if (v) v.muted = next; });
          }}
          className="absolute top-5 right-5 z-20 flex items-center justify-center w-9 h-9 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-white/80 hover:bg-white/25 hover:text-white transition-colors"
          title={isMuted ? "开启声音" : "静音"}
        >
          {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>

        {/* Left/Right navigation arrows (only show when multiple videos) */}
        {totalVideos > 1 && (
          <>
            <button
              onClick={goPrev}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center w-11 h-11 rounded-full bg-black/30 backdrop-blur-md border border-white/20 text-white hover:bg-black/50 transition-all"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              onClick={goNext}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-20 flex items-center justify-center w-11 h-11 rounded-full bg-black/30 backdrop-blur-md border border-white/20 text-white hover:bg-black/50 transition-all"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}

        {/* Branding content at the bottom */}
        <div className="absolute inset-x-0 bottom-0 z-10 p-12">
          <div className="flex items-center gap-3 mb-5">
            <div className="flex items-center justify-center w-11 h-11 rounded-xl bg-white/15 backdrop-blur-md border border-white/20">
              <Film className="h-6 w-6 text-white" />
            </div>
            <span className="text-2xl font-bold text-white tracking-tight">AGV</span>
          </div>
          <h1 className="text-3xl font-bold text-white leading-tight mb-3">
            AI 自动生成视频
          </h1>
          <p className="text-base text-white/75 leading-relaxed max-w-lg">
            上传剧本或输入灵感，AI 自动提取角色、场景，生成形象设计与分镜视频。从创意到成片，一站式完成。
          </p>

          <div className="flex items-center gap-2 mt-5 text-sm text-white/50">
            <Sparkles className="h-3.5 w-3.5" />
            <span>支持 GPT Image · 豆包 · Gemini 多模型生图</span>
          </div>

          {/* Dot indicators */}
          {totalVideos > 1 && (
            <div className="flex items-center justify-center gap-2.5 mt-5">
              {SHOWCASE_VIDEOS.map((_, i) => (
                <button
                  key={i}
                  onClick={() => switchTo(i)}
                  className={cn(
                    "rounded-full transition-all duration-300",
                    i === activeIdx
                      ? "w-8 h-2.5 bg-white"
                      : "w-2.5 h-2.5 bg-white/40 hover:bg-white/70",
                  )}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: form panel */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden border-l border-white/[0.06] bg-[#050607] px-6 py-12">
        <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(103,232,249,0.055),transparent_38%,rgba(255,255,255,0.025)_70%,transparent)]" />
        <div className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-transparent via-cyan-100/18 to-transparent" />

        <div className="relative w-full max-w-[420px]">
          {/* Mobile logo */}
          <div className="flex items-center gap-2 mb-8 lg:hidden">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl border border-white/15 bg-white/10 text-cyan-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
              <Film className="h-5 w-5" />
            </div>
            <span className="text-2xl font-semibold text-white/88">AGV</span>
          </div>

          <div className="rounded-[1.75rem] border border-white/[0.105] bg-white/[0.055] p-7 shadow-[0_28px_110px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl backdrop-saturate-150">
            <div className="mb-7 flex items-start justify-between gap-6">
              <div>
                <p className="mb-3 text-xs font-medium uppercase tracking-[0.26em] text-cyan-200/45">
                  AGV Access
                </p>
                <h2 className="text-2xl font-semibold tracking-normal text-white/88">
                  个人版登录
                </h2>
              </div>
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-cyan-100/18 bg-cyan-100/[0.08] text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.11),inset_0_1px_0_rgba(255,255,255,0.14)]">
                <ShieldCheck className="h-5 w-5" />
              </div>
            </div>

            <p className="mb-8 text-sm leading-6 text-white/46">
              {initializationRequired
                ? "首次运行，请用手机号注册本地管理员。初始化完成后此入口会自动关闭。"
                : "使用本地账号进入个人创作工作台。"}
            </p>

            <div className="border-t border-white/[0.08] pt-5">
                <form onSubmit={handleSubmit} className="space-y-4">
                  {initializationRequired && (
                    <div>
                      <label className="mb-1.5 block text-sm font-medium text-white/62">显示名称</label>
                      <Input
                        type="text"
                        placeholder="例如：我的工作室"
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        className="h-11 rounded-xl border-white/10 bg-black/25 text-white placeholder:text-white/25 focus-visible:ring-cyan-200/25"
                        autoComplete="name"
                      />
                    </div>
                  )}
                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-white/62">
                      {initializationRequired ? "管理员手机号" : "手机号"}
                    </label>
                    <Input
                      type="text"
                      placeholder={initializationRequired ? "请输入11位管理员手机号" : "请输入11位手机号"}
                      value={emailOrPhone}
                      onChange={(e) => setEmailOrPhone(e.target.value)}
                      required
                      className="h-11 rounded-xl border-white/10 bg-black/25 text-white placeholder:text-white/25 focus-visible:ring-cyan-200/25"
                      autoComplete="username"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-sm font-medium text-white/62">
                      密码
                    </label>
                    <Input
                      type="password"
                      placeholder="请输入密码"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={initializationRequired ? 10 : 6}
                      className="h-11 rounded-xl border-white/10 bg-black/25 text-white placeholder:text-white/25 focus-visible:ring-cyan-200/25"
                      autoComplete="current-password"
                    />
                  </div>

                  {error && (
                    <p className="rounded-xl border border-red-300/15 bg-red-500/10 px-3 py-2 text-sm text-red-200">
                      {error}
                    </p>
                  )}

                  <Button
                    type="submit"
                    disabled={loading || !emailOrPhone || !password}
                    variant="outline"
                    className="h-11 w-full rounded-full border-white/12 bg-white/[0.04] text-sm font-medium text-white/70 hover:border-cyan-100/22 hover:bg-cyan-100/[0.08] hover:text-white"
                  >
                    {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    {initializationRequired ? "手机号注册并进入" : "手机号登录"}
                  </Button>
                </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#050607]" />}>
      <LoginPageContent />
    </Suspense>
  );
}
