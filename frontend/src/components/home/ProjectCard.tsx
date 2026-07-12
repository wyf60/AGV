"use client";

import { useState } from "react";
import Link from "next/link";
import { Trash2, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface Project {
  id: string;
  name: string;
  status?: string;
  coverImages: string[];
  episodes: number;
  genre: string;
  style: string;
  createdAt: string;
  coreConflict?: string;
  complexityScore?: number;
  warningCount?: number;
  highWarningCount?: number;
}

interface ProjectCardProps {
  project: Project;
  onDeleted?: (id: string) => void;
}

const PLACEHOLDER_GRADIENTS = [
  "from-slate-700 via-slate-900 to-black",
  "from-cyan-950 via-slate-900 to-black",
  "from-emerald-950 via-zinc-900 to-black",
  "from-stone-800 via-neutral-950 to-black",
  "from-rose-950 via-zinc-950 to-black",
  "from-blue-950 via-slate-950 to-black",
];

function getGradient(id: string, idx: number) {
  const hash = (id.charCodeAt(0) + idx) % PLACEHOLDER_GRADIENTS.length;
  return PLACEHOLDER_GRADIENTS[hash];
}

export function ProjectCard({ project, onDeleted }: ProjectCardProps) {
  const [deleting, setDeleting] = useState(false);

  async function handleDelete(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();

    const stableStatuses = ["draft", "script_ready", "assets_ready", "storyboard_ready", "completed"];
    const isProcessing = project.status && !stableStatuses.includes(project.status);

    const msg = isProcessing
      ? `项目「${project.name}」正在 AI 处理中，删除将终止所有进行中的任务。确定要删除吗？`
      : `确定要删除项目「${project.name}」吗？此操作不可恢复。`;

    if (!confirm(msg)) return;

    setDeleting(true);
    try {
      await api.deleteProject(project.id);
      onDeleted?.(project.id);
    } catch {
      alert("删除失败，请重试");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Link href={`/project/${project.id}`} className="group relative block cursor-pointer rounded-2xl border border-white/10 bg-white/[0.055] p-3 shadow-[0_18px_54px_rgba(0,0,0,0.26)] backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:border-cyan-200/28 hover:bg-white/[0.08]">
      <button
        onClick={handleDelete}
        disabled={deleting}
        className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-black/45 text-white/45 opacity-0 shadow-sm backdrop-blur transition-all hover:bg-red-500/15 hover:text-red-200 group-hover:opacity-100 disabled:opacity-50"
        title="删除项目"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>

      <div className="flex gap-2 overflow-hidden rounded-xl">
        {[0, 1].map((idx) => (
          <div
            key={idx}
            className={`relative aspect-video flex-1 overflow-hidden rounded-xl bg-gradient-to-br ${getGradient(project.id, idx)}`}
          >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,rgba(255,255,255,0.18),transparent_28%),linear-gradient(135deg,rgba(255,255,255,0.12),transparent_40%)]" />
            <div className="absolute inset-x-3 bottom-3 h-1 overflow-hidden rounded-full bg-white/12">
              <div className="h-full w-1/2 rounded-full bg-cyan-200/80 transition-all duration-500 group-hover:w-4/5" />
            </div>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-white/12 bg-black/20 backdrop-blur-sm">
                <span className="text-xl text-white/80">
                  {project.name.charAt(idx)}
                </span>
              </div>
            </div>
            {idx === 0 && (
              <div className="absolute left-2 top-2 rounded bg-black/45 px-1.5 py-0.5 text-[10px] text-white/75 backdrop-blur">
                草稿
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-3">
        <h3 className="font-medium text-white/82 transition-colors group-hover:text-cyan-100">
          {project.name}
        </h3>

        {project.coreConflict && (
          <p
            className="mt-1.5 line-clamp-2 text-xs text-white/42"
            title={`老赵：${project.coreConflict}`}
          >
            <span className="mr-1 font-medium text-white/62">老赵：</span>
            {project.coreConflict}
          </p>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-1.5 [&_[data-slot=badge]]:border-white/10 [&_[data-slot=badge]]:bg-white/10 [&_[data-slot=badge]]:text-white/55">
          <Badge variant="secondary" className="rounded-full text-[11px] font-normal">
            {project.episodes}集
          </Badge>
          <Badge variant="secondary" className="rounded-full text-[11px] font-normal">
            {project.genre}
          </Badge>
          <Badge variant="secondary" className="rounded-full text-[11px] font-normal">
            {project.style}
          </Badge>

          {typeof project.warningCount === "number" && project.warningCount > 0 && (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                project.highWarningCount && project.highWarningCount > 0
                  ? "bg-red-500/15 text-red-200"
                  : "bg-amber-400/15 text-amber-100",
              )}
              title="老赵的提醒数量"
            >
              <AlertTriangle className="h-2.5 w-2.5" />
              {project.warningCount}
            </span>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between">
          <p className="text-xs text-white/32">{project.createdAt}</p>
          {typeof project.complexityScore === "number" && project.complexityScore > 0 && (
            <div className="flex items-center gap-1" title={`复杂度 ${Math.round(project.complexityScore * 100)}%`}>
              <div className="h-1 w-12 overflow-hidden rounded-full bg-white/10">
                <div
                  className={cn(
                    "h-full rounded-full",
                    project.complexityScore < 0.3
                      ? "bg-emerald-300"
                      : project.complexityScore < 0.6
                        ? "bg-amber-300"
                        : "bg-red-300",
                  )}
                  style={{ width: `${Math.round(project.complexityScore * 100)}%` }}
                />
              </div>
              <span className="text-[10px] text-white/32">复杂度</span>
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
