"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  FolderOpen,
  Layers3,
  Paintbrush2,
  Plus,
  UsersRound,
} from "lucide-react";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { api, type CanvasFolderApiItem, type CanvasProjectApiItem } from "@/lib/api";

type TeamFolder = CanvasFolderApiItem;
type TeamCanvas = CanvasProjectApiItem;

function formatDate(value?: string | null) {
  if (!value) return "未知";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未知";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getFolderPath(folders: TeamFolder[], folderId: string | null) {
  const path: TeamFolder[] = [];
  const visited = new Set<string>();
  let currentId = folderId;
  while (currentId && !visited.has(currentId)) {
    visited.add(currentId);
    const folder = folders.find((item) => item.id === currentId);
    if (!folder) break;
    path.unshift(folder);
    currentId = folder.parentId;
  }
  return path;
}

export default function TeamFolderDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const folderId = params.id;
  const [folders, setFolders] = useState<TeamFolder[]>([]);
  const [canvases, setCanvases] = useState<TeamCanvas[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingCanvas, setCreatingCanvas] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    Promise.all([
      api.listCanvasFolders({ scope: "team" }),
      api.listCanvasProjects({ scope: "team" }),
    ])
      .then(([folderItems, canvasItems]) => {
        if (cancelled) return;
        setFolders(folderItems);
        setCanvases(canvasItems);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "团队文件夹加载失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const folder = folders.find((item) => item.id === folderId) || null;
  const folderPath = useMemo(() => getFolderPath(folders, folderId), [folders, folderId]);
  const childFolders = folders.filter((item) => item.parentId === folderId);
  const folderCanvases = canvases.filter((item) => item.folderId === folderId);

  async function handleCreateCanvas() {
    if (!folder || creatingCanvas) return;
    setCreatingCanvas(true);
    setError("");
    try {
      const canvas = await api.createCanvasProject({
        name: `${folder.name} 画布`,
        scope: "team",
        folderId: folder.id,
      });
      router.push(`/creative/${canvas.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建画布失败");
    } finally {
      setCreatingCanvas(false);
    }
  }

  return (
    <div className="agv-cinematic-page min-h-screen">
      <AppSidebar />
      <main className="agv-workbench-main text-white">
        <div className="agv-workbench-shell">
          <header className="mb-4">
            <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.36em] text-cyan-100/48">
              <FolderOpen className="h-3.5 w-3.5" />
              Team Folder
            </div>
            <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
              <Link
                href="/team"
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-3.5 text-xs font-medium text-white/52 backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-cyan-100/[0.06] hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                返回团队空间
              </Link>
              <div className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-xs font-medium text-white/64">
                {folder?.name || (loading ? "文件夹加载中" : "团队文件夹")}
                <span className="rounded-full border border-white/10 bg-black/18 px-1.5 py-0.5 text-[10px] text-white/46">
                  {childFolders.length + folderCanvases.length}
                </span>
              </div>
              {folderPath.length > 0 ? (
                <div className="inline-flex h-9 shrink-0 items-center rounded-full border border-white/10 bg-white/[0.035] px-3.5 text-xs text-white/38">
                  {folderPath.map((item) => item.name).join(" / ")}
                </div>
              ) : null}
              {folder ? (
                <>
                  <span className="inline-flex h-9 shrink-0 items-center rounded-full border border-white/10 bg-white/[0.035] px-3 text-[11px] text-white/38">
                    <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
                    {formatDate(folder.updatedAt)}
                  </span>
                  <span className="inline-flex h-9 shrink-0 items-center rounded-full border border-white/10 bg-white/[0.035] px-3 text-[11px] text-white/38">
                    {childFolders.length} 文件夹
                  </span>
                  <span className="inline-flex h-9 shrink-0 items-center rounded-full border border-white/10 bg-white/[0.035] px-3 text-[11px] text-white/38">
                    {folderCanvases.length} 画布
                  </span>
                </>
              ) : null}
              <button
                type="button"
                onClick={handleCreateCanvas}
                disabled={!folder || creatingCanvas}
                className="ml-auto inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-3.5 text-xs font-semibold text-cyan-50 shadow-[0_0_28px_rgba(103,232,249,0.14),inset_0_1px_0_rgba(255,255,255,0.16)] transition-all hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
                {creatingCanvas ? "创建中..." : "新建画布"}
              </button>
            </div>
          </header>

          {error ? (
            <div className="rounded-2xl border border-rose-200/16 bg-rose-200/[0.06] px-4 py-3 text-sm text-rose-50/76">
              {error}
            </div>
          ) : null}

          <section className="grid gap-5 lg:grid-cols-3">
            <DetailPanel icon={FolderOpen} title="子文件夹" text={`${childFolders.length} 个子文件夹，可在团队空间主页继续进入和创建。`} />
            <DetailPanel icon={Paintbrush2} title="团队画布" text={`${folderCanvases.length} 个画布归属在当前团队文件夹。`} />
            <DetailPanel icon={UsersRound} title="协作范围" text="当前阶段团队文件夹全员可见，后续再补更细权限。" />
          </section>

          <section className="flex min-h-[260px] flex-col items-center justify-center rounded-[1.75rem] border border-dashed border-white/12 bg-white/[0.035] px-6 text-center backdrop-blur-xl">
            <Layers3 className="mb-4 h-10 w-10 text-cyan-100/36" />
            <p className="text-base font-medium text-white/68">团队文件夹详情空壳</p>
            <p className="mt-2 max-w-lg text-sm leading-6 text-white/34">
              当前先保证团队空间与个人空间共用文件夹模型，后续再在这里扩展目录权限、镜像资产目录和协作记录。
            </p>
          </section>
        </div>
      </main>
    </div>
  );
}

function DetailPanel({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof Layers3;
  title: string;
  text: string;
}) {
  return (
    <div className="rounded-2xl border border-white/[0.095] bg-white/[0.045] p-5 shadow-[0_18px_58px_rgba(0,0,0,0.24),inset_0_1px_0_rgba(255,255,255,0.07)] backdrop-blur-2xl">
      <span className="mb-4 flex h-10 w-10 items-center justify-center rounded-full border border-cyan-100/16 bg-cyan-100/[0.07] text-cyan-100/72">
        <Icon className="h-5 w-5" />
      </span>
      <h2 className="text-base font-semibold text-white/76">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-white/36">{text}</p>
    </div>
  );
}
