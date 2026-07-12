"use client";

import { useState, useEffect, useCallback } from "react";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { ScriptUploadTab } from "@/components/home/ScriptUploadTab";
import { AIGenerateTab } from "@/components/home/AIGenerateTab";
import { ProjectCard, type Project } from "@/components/home/ProjectCard";
import { AIProgressPanel } from "@/components/home/AIProgressPanel";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plus, FolderOpen, Play, Clock3, ArrowRight } from "lucide-react";
import { api } from "@/lib/api";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { idbCache } from "@/lib/idb-cache";

const TAB_KEY = "agv-activeTab";

function mapRawProjects(rawProjects: any[]): Project[] {
  return rawProjects.map((p: any) => {
    const intake = p.intakeAnalysis || null;
    const warnings: any[] = intake?.warnings || [];
    return {
      id: p.id,
      name: p.name,
      coverImages: [],
      episodes: p.episodeCount || 10,
      genre: p.scriptSummary?.storyType || intake?.inferredContentDef?.genres?.[0] || "剧情",
      style: styleLabel(p.visualStyle),
      createdAt: p.createdAt?.split("T")[0] || "",
      coreConflict: intake?.firstImpression?.coreConflict || "",
      complexityScore: typeof p.complexityScore === "number" ? p.complexityScore : 0,
      warningCount: warnings.length,
      highWarningCount: warnings.filter((w: any) => w.severity === "high").length,
    };
  });
}

export default function HomePage() {
  const [activeTab, setActiveTab] = useState("upload");
  const [composerOpen, setComposerOpen] = useState(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    try {
      const saved = localStorage.getItem(TAB_KEY);
      if (saved === "upload" || saved === "ai-generate") setActiveTab(saved);
    } catch {}
  }, []);

  const handleTabChange = useCallback((value: string) => {
    setActiveTab(value);
    try { localStorage.setItem(TAB_KEY, value); } catch {}
  }, []);

  // React Query + IndexedDB for projects list
  const { data: projects = [], isLoading: loadingProjects } = useQuery<Project[]>({
    queryKey: ["projects"],
    queryFn: async () => {
      const rawProjects = await api.getProjects();
      if (rawProjects && Array.isArray(rawProjects)) {
        return mapRawProjects(rawProjects);
      }
      return [];
    },
    staleTime: 30_000,
  });

  // Hydrate from IndexedDB on first mount
  useEffect(() => {
    const existing = queryClient.getQueryData(["projects"]);
    if (existing) return;
    idbCache.get<Project[]>("projects").then((cached) => {
      if (cached && cached.length > 0) {
        queryClient.setQueryData(["projects"], cached);
      }
    });
  }, [queryClient]);

  // Persist to IndexedDB whenever projects update
  useEffect(() => {
    if (projects.length > 0) {
      idbCache.set("projects", projects);
    }
  }, [projects]);

  const handleProjectDeleted = useCallback(async (id: string) => {
    // Optimistic update: remove from cache immediately
    queryClient.setQueryData<Project[]>(["projects"], (old) =>
      old ? old.filter((p) => p.id !== id) : []
    );
    // Clean up project detail cache
    queryClient.removeQueries({ queryKey: ["project", id] });
    idbCache.delete(`project:${id}`);
    // Update IndexedDB projects list
    const updated = queryClient.getQueryData<Project[]>(["projects"]);
    if (updated) idbCache.set("projects", updated);
  }, [queryClient]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#050607] text-white">
      <div className="fixed inset-0 z-0">
        <video
          className="h-full w-full object-cover opacity-65 blur-[1px] animate-cinematic-drift"
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
        >
          <source src="/videos/login-bg.mp4" type="video/mp4" />
          <source src="/videos/login-bg-1.mp4" type="video/mp4" />
        </video>
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_32%,rgba(34,211,238,0.06),rgba(3,7,18,0.68)_45%,rgba(0,0,0,0.92)_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-[62vh] bg-gradient-to-t from-[#050607] via-[#050607]/95 to-transparent" />
        <div className="absolute inset-x-0 top-0 h-44 bg-gradient-to-b from-black/55 to-transparent" />
      </div>
      <AppSidebar />

      <main className="relative z-10 ml-24 min-h-screen px-6">
        {/* Script Input Area */}
        <div className="mx-auto flex min-h-[56vh] w-full max-w-[880px] flex-col items-center justify-center pt-8 text-center animate-fade-in-up">
          <div className="mb-5 h-[3px] w-14 rounded-full bg-cyan-100/18 shadow-[0_0_18px_rgba(103,232,249,0.16)]" />
          <h1 className="text-3xl font-semibold leading-tight text-white/72 drop-shadow-[0_8px_26px_rgba(0,0,0,0.62)] sm:text-[2.65rem]">
            一念成卷
          </h1>
          <p className="mx-auto mb-7 mt-3 max-w-md text-sm text-white/34">
            由灵感入笔，成剧本、角色与分镜。
          </p>
          {!composerOpen ? (
            <button
              type="button"
              onClick={() => setComposerOpen(true)}
              className="group relative flex h-16 w-full max-w-[760px] items-center rounded-full border border-white/[0.14] bg-white/[0.075] px-5 text-left shadow-[0_24px_90px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl backdrop-saturate-150 transition-all duration-300 hover:-translate-y-0.5 hover:border-cyan-100/28 hover:bg-white/[0.095] hover:shadow-[0_26px_100px_rgba(0,0,0,0.46),0_0_32px_rgba(103,232,249,0.12)]"
            >
              <span className="whitespace-nowrap text-xs font-medium text-cyan-100/72">
                短剧 / 故事
              </span>
              <span className="mx-5 h-5 w-px bg-white/16" />
              <span className="min-w-0 flex-1 text-center text-base font-semibold tracking-[0.18em] text-white/70 drop-shadow-[0_8px_24px_rgba(0,0,0,0.55)]">
                一念成卷
              </span>
              <span className="ml-5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.13),inset_0_1px_0_rgba(255,255,255,0.18)] transition-all duration-300 group-hover:scale-105 group-hover:bg-cyan-100/[0.14]">
                <ArrowRight className="h-5 w-5" />
              </span>
            </button>
          ) : (
            <div className="w-full rounded-[1.75rem] border border-white/[0.105] bg-[#080b10]/42 p-3 shadow-[0_28px_110px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.07)] backdrop-blur-2xl animate-cyan-breathe">
              <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
                <TabsList className="mx-auto mb-3 grid h-8 w-48 grid-cols-2 rounded-full border border-white/[0.08] bg-black/32 p-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-xl">
                  <TabsTrigger
                    value="upload"
                    className="rounded-full text-xs text-white/38 data-active:border data-active:border-white/10 data-active:!bg-white/[0.075] data-active:!text-white/72 data-active:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_18px_rgba(103,232,249,0.08)]"
                  >
                    上传剧本
                  </TabsTrigger>
                  <TabsTrigger
                    value="ai-generate"
                    className="rounded-full text-xs text-white/38 data-active:border data-active:border-white/10 data-active:!bg-white/[0.075] data-active:!text-white/72 data-active:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_0_18px_rgba(103,232,249,0.08)]"
                  >
                    AI生成剧本
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="upload">
                  <ScriptUploadTab />
                </TabsContent>

                <TabsContent value="ai-generate">
                  <AIGenerateTab />
                </TabsContent>
              </Tabs>
            </div>
          )}
        </div>

        {/* My Projects Section */}
        <section id="projects" className="relative -mx-6 min-h-[42vh] scroll-mt-8 px-6 pb-12 pt-8">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/12 to-transparent" />
          <div className="mb-6 flex items-center justify-between">
            <div>
              <p className="mb-1 flex items-center gap-2 text-xs uppercase tracking-[0.28em] text-cyan-200/45">
                <Play className="h-3 w-3" />
                Project gallery
              </p>
              <h2 className="text-lg font-semibold text-white/86">项目展示</h2>
              <p className="mt-1 text-xs text-white/32">项目卡片可作为快捷入口，直接进入创作工作台</p>
            </div>
            <button className="flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.06] px-4 py-2 text-sm text-white/62 backdrop-blur-xl transition-all hover:border-cyan-200/35 hover:bg-cyan-200/10 hover:text-white/88">
              <Plus className="h-4 w-4" />
              新建项目
            </button>
          </div>

          {loadingProjects && projects.length === 0 ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-48 animate-pulse rounded-2xl border border-white/10 bg-white/[0.06]" />
              ))}
            </div>
          ) : projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-[1.75rem] border border-white/10 bg-white/[0.04] py-16 text-center backdrop-blur-xl">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-white/[0.06]">
                <FolderOpen className="h-8 w-8 text-white/35" />
              </div>
              <p className="mb-1 text-white/65">暂无项目</p>
              <p className="text-sm text-white/35">上传剧本或输入创意，生成后的项目会展示在这里</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {projects.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  onDeleted={handleProjectDeleted}
                />
              ))}
            </div>
          )}
        </section>

        {/* Official Examples */}
        <section className="mb-12 mt-12">
          <div className="mb-6 flex items-center gap-2 text-white/78">
            <Clock3 className="h-4 w-4 text-cyan-200/55" />
            <h2 className="text-xl font-semibold">官方示例</h2>
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { name: "逆阵法春", genre: "盗墓", style: "真人实拍", gradient: "from-amber-600 to-orange-700", char: "古" },
              { name: "都市逆袭", genre: "都市", style: "高级质感", gradient: "from-slate-500 to-gray-700", char: "都" },
              { name: "仙途无尽", genre: "修仙", style: "玄幻", gradient: "from-indigo-500 to-purple-700", char: "仙" },
              { name: "工业革命", genre: "未来", style: "写实", gradient: "from-cyan-600 to-teal-700", char: "工" },
            ].map((example) => (
              <div
                key={example.name}
                className="group cursor-pointer overflow-hidden rounded-2xl border border-white/10 bg-white/[0.06] shadow-[0_16px_50px_rgba(0,0,0,0.25)] backdrop-blur-xl transition-all hover:-translate-y-1 hover:border-cyan-200/30"
              >
                <div className={`relative flex aspect-[3/4] items-end bg-gradient-to-br ${example.gradient}`}>
                  <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-5xl font-bold text-white/20 select-none">
                    {example.char}
                  </span>
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                  <div className="relative z-10 w-full px-3 pb-3">
                    <div className="flex items-center gap-1.5 mb-1">
                      <span className="rounded bg-white/20 backdrop-blur-sm px-1.5 py-0.5 text-[10px] text-white/90">{example.genre}</span>
                      <span className="rounded bg-white/20 backdrop-blur-sm px-1.5 py-0.5 text-[10px] text-white/90">{example.style}</span>
                    </div>
                  </div>
                  <div className="absolute inset-0 bg-black/25 transition-colors group-hover:bg-black/10" />
                </div>
                <p className="px-3 py-2.5 text-sm font-medium text-white/75">
                  {example.name}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* AI Progress Panel */}
      <AIProgressPanel />
    </div>
  );
}

function styleLabel(style: string): string {
  const map: Record<string, string> = {
    realistic: "真人实拍",
    anime: "动漫",
    "anime-2d": "2D动漫",
    "3d-beautiful": "3D欧美",
    "3d-realistic": "3D真实",
    "3d-fantasy": "3D玄幻",
    cyberpunk: "赛博朋克",
    versatile: "多元风格",
  };
  return map[style] || style || "3D真实";
}
