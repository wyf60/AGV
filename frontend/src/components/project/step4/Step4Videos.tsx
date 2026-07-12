"use client";

import { useState } from "react";
import type { Project } from "@/types/project";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ChevronLeft,
  Download,
  Play,
  CheckCircle2,
  Clock,
  Loader2,
  Film,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";

interface Step4Props {
  project: Project;
  onPrev: () => void;
}

export function Step4Videos({ project, onPrev }: Step4Props) {
  const [playingEpisode, setPlayingEpisode] = useState<string | null>(null);
  const [generatingVideos, setGeneratingVideos] = useState(false);

  const completedEpisodes = project.episodes.filter((e) => e.videoUrl || e.status === "completed");

  const handleBatchDownload = () => {
    const videoEpisodes = project.episodes.filter((e) => e.videoUrl);
    if (videoEpisodes.length === 0) {
      alert('暂无可下载的视频');
      return;
    }
    videoEpisodes.forEach((ep) => {
      window.open(ep.videoUrl!, '_blank');
    });
  };

  const handleGenerateVideos = async () => {
    setGeneratingVideos(true);
    try {
      await api.startStep4Videos(project.id);
    } catch (err: any) {
      alert(err.message || '生成失败');
    } finally {
      setGeneratingVideos(false);
    }
  };

  return (
    <div className="pb-24">
      {/* Status bar */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600">
            已合成完成 <span className="font-medium text-indigo-600">{completedEpisodes.length}/{project.episodes.length}</span> 集
          </span>
        </div>
        <Button
          className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] text-sm text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] hover:bg-cyan-100/[0.18]"
          onClick={handleBatchDownload}
        >
          <Download className="mr-1.5 h-3.5 w-3.5" />
          批量下载
        </Button>
      </div>

      {/* Episode video cards */}
      <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-4">
        {project.episodes.map((episode) => (
          <div
            key={episode.id}
            className={cn(
              "group cursor-pointer rounded-xl border bg-white p-3 shadow-sm transition-all",
              playingEpisode === episode.id
                ? "border-indigo-400 ring-2 ring-indigo-100"
                : "border-gray-100 hover:border-indigo-200 hover:shadow-md"
            )}
            onClick={() => setPlayingEpisode(episode.id)}
          >
            {/* Video thumbnail */}
            <div className="relative aspect-[9/16] overflow-hidden rounded-lg bg-gradient-to-br from-gray-700 to-gray-900">
              {episode.status === "completed" && episode.storyboard[0]?.imageUrl && (
                <img src={episode.storyboard[0].imageUrl} alt={`第${episode.number}集`} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
              )}
              <Badge className="absolute top-2 left-2 z-10 bg-black/60 text-[10px]">
                第{episode.number}集
              </Badge>

              {episode.status === "completed" ? (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm group-hover:bg-white/30 transition-colors">
                    <Play className="h-5 w-5 text-white" />
                  </div>
                </div>
              ) : episode.status === "generating" ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-white/80" />
                  <span className="text-xs text-white/70">生成中...</span>
                </div>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Film className="h-8 w-8 text-white/30" />
                </div>
              )}
            </div>

            {/* Info */}
            <div className="mt-3">
              <p className="text-sm font-medium text-gray-800 truncate">
                第{episode.number}集: {episode.title}
              </p>
              <div className="mt-1.5 flex items-center gap-3 text-xs text-gray-500">
                {episode.status === "completed" ? (
                  <>
                    <span className="flex items-center gap-1 text-green-600">
                      <CheckCircle2 className="h-3 w-3" />
                      完成
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {episode.duration > 0
                        ? `${Math.floor(episode.duration / 60)}:${String(episode.duration % 60).padStart(2, "0")}`
                        : "--:--"}
                    </span>
                  </>
                ) : (
                  <span className="text-gray-400">
                    {episode.storyboard.length} 个分镜
                  </span>
                )}
              </div>
            </div>

            {/* Download button */}
            {episode.status === "completed" && (
              <Button
                variant="outline"
                size="sm"
                className="mt-3 w-full rounded-full text-xs"
                onClick={(e) => {
                  e.stopPropagation();
                  if (episode.videoUrl) {
                    window.open(episode.videoUrl, '_blank');
                  } else {
                    alert('视频文件暂不可用');
                  }
                }}
              >
                <Download className="mr-1 h-3 w-3" />
                下载
              </Button>
            )}
          </div>
        ))}
      </div>

      {/* Video preview modal */}
      {playingEpisode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setPlayingEpisode(null)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div className="relative w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setPlayingEpisode(null)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"
            >
              ✕
            </button>
            <h3 className="text-lg font-medium mb-4">
              第{project.episodes.find((e) => e.id === playingEpisode)?.number}集:{" "}
              {project.episodes.find((e) => e.id === playingEpisode)?.title}
            </h3>
            <div className="aspect-[9/16] max-h-[60vh] mx-auto rounded-lg bg-black flex items-center justify-center overflow-hidden">
              {(() => {
                const ep = project.episodes.find((e) => e.id === playingEpisode);
                if (ep?.videoUrl) {
                  return (
                    <video
                      src={ep.videoUrl}
                      controls
                      autoPlay
                      className="h-full w-full object-contain"
                    />
                  );
                }
                return (
                  <div className="text-center text-white/50">
                    <Play className="h-12 w-12 mx-auto mb-2" />
                    <p className="text-sm">视频预览区域</p>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Navigation */}
      <div className="fixed bottom-0 left-0 right-0 flex items-center justify-center gap-4 border-t border-white/10 bg-black/35 py-4 backdrop-blur-2xl">
        <Button variant="outline" onClick={onPrev} className="rounded-full border-white/10 bg-white/[0.055] px-8 text-white/68 hover:bg-white/[0.085] hover:text-white">
          <ChevronLeft className="mr-1 h-4 w-4" />
          上一步
        </Button>
        {completedEpisodes.length < project.episodes.length && (
          <Button
            className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-8 text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] hover:bg-cyan-100/[0.18]"
            disabled={generatingVideos}
            onClick={handleGenerateVideos}
          >
            {generatingVideos ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}
            生成所有视频
          </Button>
        )}
        <Button
          className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-8 text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] hover:bg-cyan-100/[0.18]"
          onClick={handleBatchDownload}
        >
          <Download className="mr-1.5 h-4 w-4" />
          批量下载
        </Button>
      </div>
    </div>
  );
}
