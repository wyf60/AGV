"use client";

import { useEffect, useMemo, useState, useCallback, type DragEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Plus,
  Sparkles,
  Trash2,
  Clock,
  Layers,
  Loader2,
  FolderOpen,
  FolderPlus,
  ArrowLeft,
  MoreHorizontal,
  Pencil,
  MoveRight,
  Upload,
} from "lucide-react";
import { api, type CanvasFolderApiItem, type CanvasProjectApiItem } from "@/lib/api";
import { AppSidebar } from "@/components/layout/AppSidebar";
import {
  FOLDER_COLOR_TAGS,
  getFolderColorDotClass,
  getFolderColorLabel,
} from "@/components/workspace/folderVisuals";
import { ScaledWorkspaceCard } from "@/components/workspace/ScaledWorkspaceCard";
import {
  WORKSPACE_SORT_OPTIONS,
  sortWorkspaceCanvases,
  sortWorkspaceFolders,
  type WorkspaceSortMode,
} from "@/components/workspace/workspaceSort";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

type CanvasProjectItem = CanvasProjectApiItem;
type CanvasFolderItem = CanvasFolderApiItem;

function getFolderPath(folders: CanvasFolderItem[], folderId: string | null) {
  const path: CanvasFolderItem[] = [];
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

function getFolderPathLabel(folders: CanvasFolderItem[], folder: CanvasFolderItem) {
  return getFolderPath(folders, folder.id)
    .map((item) => item.name)
    .join(" / ");
}

function isFolderDescendant(
  folders: CanvasFolderItem[],
  candidateFolderId: string | null,
  folderId: string,
) {
  const visited = new Set<string>();
  let currentId = candidateFolderId;
  while (currentId && !visited.has(currentId)) {
    if (currentId === folderId) return true;
    visited.add(currentId);
    currentId = folders.find((item) => item.id === currentId)?.parentId || null;
  }
  return false;
}

export default function CreativeSpacePage() {
  const router = useRouter();
  const [projects, setProjects] = useState<CanvasProjectItem[]>([]);
  const [folders, setFolders] = useState<CanvasFolderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [renameFolderOpen, setRenameFolderOpen] = useState(false);
  const [moveCanvasOpen, setMoveCanvasOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderDescription, setFolderDescription] = useState("");
  const [folderCoverUrl, setFolderCoverUrl] = useState("");
  const [folderColorTag, setFolderColorTag] = useState<string | null>(null);
  const [uploadingFolderCover, setUploadingFolderCover] = useState(false);
  const [renamingFolder, setRenamingFolder] = useState<CanvasFolderItem | null>(null);
  const [movingProject, setMovingProject] = useState<CanvasProjectItem | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  const [folderMenuId, setFolderMenuId] = useState<string | null>(null);
  const [projectMenuId, setProjectMenuId] = useState<string | null>(null);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [pathTailIds, setPathTailIds] = useState<string[]>([]);
  const [folderColumns, setFolderColumns] = useState(8);
  const [sortMode, setSortMode] = useState<WorkspaceSortMode>("updatedDesc");
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null);
  const [draggingProjectId, setDraggingProjectId] = useState<string | null>(null);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [p, f] = await Promise.all([
        api.listCanvasProjects({ scope: "personal" }),
        api.listCanvasFolders({ scope: "personal" }),
      ]);
      setProjects(p);
      setFolders(f);
    } catch (err) {
      console.error("Failed to load creative space data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const resetFolderForm = () => {
    setFolderName("");
    setFolderDescription("");
    setFolderCoverUrl("");
    setFolderColorTag(null);
  };

  const handleFolderCoverFile = async (file?: File | null) => {
    if (!file || uploadingFolderCover) return;
    if (!file.type.startsWith("image/")) {
      alert("封面只支持图片文件");
      return;
    }
    setUploadingFolderCover(true);
    try {
      const result = await api.uploadFile(file, "folder-covers");
      setFolderCoverUrl(result.url);
    } catch (err) {
      console.error("Failed to upload folder cover:", err);
      alert(err instanceof Error ? err.message : "封面上传失败");
    } finally {
      setUploadingFolderCover(false);
    }
  };

  const handleCreateProject = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const project = await api.createCanvasProject({
        name: `创作 ${new Date().toLocaleDateString("zh-CN", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}`,
        scope: "personal",
        folderId: selectedFolderId || undefined,
      });
      router.push(`/creative/${project.id}`);
    } catch (err) {
      console.error("Failed to create project:", err);
    } finally {
      setCreating(false);
    }
  };

  const handleCreateFolder = async () => {
    const name = folderName.trim();
    if (!name || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const folder = await api.createCanvasFolder(name, {
        scope: "personal",
        parentId: selectedFolderId,
        description: folderDescription.trim() || null,
        coverUrl: folderCoverUrl.trim() || null,
        colorTag: folderColorTag,
      });
      setFolders((prev) => [folder, ...prev]);
      resetFolderForm();
      setFolderDialogOpen(false);
    } catch (err) {
      console.error("Failed to create folder:", err);
    } finally {
      setCreatingFolder(false);
    }
  };

  const openRenameFolder = (folder: CanvasFolderItem) => {
    setRenamingFolder(folder);
    setFolderName(folder.name);
    setFolderDescription(folder.description || "");
    setFolderCoverUrl(folder.coverUrl || "");
    setFolderColorTag(folder.colorTag || null);
    setRenameFolderOpen(true);
    setFolderMenuId(null);
  };

  const handleRenameFolder = async () => {
    const name = folderName.trim();
    if (!renamingFolder || !name || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const folder = await api.renameCanvasFolder(renamingFolder.id, {
        name,
        description: folderDescription.trim() || null,
        coverUrl: folderCoverUrl.trim() || null,
        colorTag: folderColorTag,
      });
      setFolders((prev) =>
        prev.map((item) => (item.id === folder.id ? { ...item, ...folder } : item)),
      );
      resetFolderForm();
      setRenamingFolder(null);
      setRenameFolderOpen(false);
    } catch (err) {
      console.error("Failed to rename folder:", err);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleDeleteFolder = async (folder: CanvasFolderItem) => {
    setFolderMenuId(null);
    const count = projects.filter((project) => project.folderId === folder.id).length;
    const childCount = folders.filter((item) => item.parentId === folder.id).length;
    const message =
      count > 0 || childCount > 0
        ? `确定删除「${folder.name}」？其中 ${childCount} 个子文件夹和 ${count} 个画布会回到上一级目录。`
        : `确定删除「${folder.name}」？`;
    if (!confirm(message)) return;
    try {
      await api.deleteCanvasFolder(folder.id);
      setFolders((prev) => prev.filter((item) => item.id !== folder.id));
      setFolders((prev) =>
        prev.map((item) =>
          item.parentId === folder.id ? { ...item, parentId: folder.parentId } : item,
        ),
      );
      setProjects((prev) =>
        prev.map((project) =>
          project.folderId === folder.id ? { ...project, folderId: folder.parentId } : project,
        ),
      );
      if (selectedFolderId === folder.id) setSelectedFolderId(folder.parentId);
    } catch (err) {
      console.error("Failed to delete folder:", err);
    }
  };

  const moveFolderToParent = async (folder: CanvasFolderItem, parentId: string | null) => {
    if (folder.parentId === parentId) return;
    if (parentId === folder.id || isFolderDescendant(folders, parentId, folder.id)) return;

    try {
      const updatedFolder = await api.renameCanvasFolder(folder.id, { parentId });
      setFolders((prev) =>
        prev.map((item) => (item.id === folder.id ? { ...item, ...updatedFolder } : item)),
      );
    } catch (err) {
      console.error("Failed to move folder:", err);
    }
  };

  const getDraggingFolder = () =>
    draggingFolderId ? folders.find((folder) => folder.id === draggingFolderId) || null : null;

  const resetDragState = () => {
    setDraggingFolderId(null);
    setDraggingProjectId(null);
    setDropTargetFolderId(null);
  };

  const handleFolderDragStart = (folder: CanvasFolderItem, event: DragEvent<HTMLElement>) => {
    setDraggingFolderId(folder.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-agv-folder-id", folder.id);
    event.dataTransfer.setData("text/plain", `folder:${folder.id}`);
  };

  const handleFolderDragEnd = () => {
    resetDragState();
  };

  const handleProjectDragStart = (project: CanvasProjectItem, event: DragEvent<HTMLElement>) => {
    setDraggingProjectId(project.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-agv-canvas-id", project.id);
    event.dataTransfer.setData("text/plain", `canvas:${project.id}`);
  };

  const handleProjectDragEnd = () => {
    resetDragState();
  };

  const handleFolderDragOver = (
    targetFolderId: string | null,
    event: DragEvent<HTMLElement>,
  ) => {
    const draggingFolder = getDraggingFolder();
    const draggingProject = draggingProjectId
      ? projects.find((project) => project.id === draggingProjectId) || null
      : null;
    if (!draggingFolder && !draggingProject) return;
    if (draggingFolder) {
      if (targetFolderId === draggingFolder.id) return;
      if (isFolderDescendant(folders, targetFolderId, draggingFolder.id)) return;
    }
    event.stopPropagation();
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTargetFolderId(targetFolderId);
  };

  const moveProjectToFolder = async (project: CanvasProjectItem, folderId: string | null) => {
    if (project.folderId === folderId) return;
    try {
      await api.updateCanvasProject(project.id, { folderId });
      setProjects((prev) =>
        prev.map((item) => (item.id === project.id ? { ...item, folderId } : item)),
      );
    } catch (err) {
      console.error("Failed to move canvas:", err);
    }
  };

  const handleFolderDrop = async (
    targetParentId: string | null,
    event: DragEvent<HTMLElement>,
  ) => {
    event.stopPropagation();
    event.preventDefault();
    const transferText = event.dataTransfer.getData("text/plain");
    const folderId =
      event.dataTransfer.getData("application/x-agv-folder-id") ||
      (transferText.startsWith("folder:") ? transferText.slice("folder:".length) : "") ||
      draggingFolderId;
    const projectId =
      event.dataTransfer.getData("application/x-agv-canvas-id") ||
      (transferText.startsWith("canvas:") ? transferText.slice("canvas:".length) : "") ||
      draggingProjectId;
    const folder = folderId ? folders.find((item) => item.id === folderId) : null;
    const project = !folder && projectId ? projects.find((item) => item.id === projectId) : null;
    if (folder) await moveFolderToParent(folder, targetParentId);
    if (project) await moveProjectToFolder(project, targetParentId);
    resetDragState();
  };

  const openMoveCanvas = (project: CanvasProjectItem, e: MouseEvent) => {
    e.stopPropagation();
    setMovingProject(project);
    setTargetFolderId(project.folderId);
    setMoveCanvasOpen(true);
    setProjectMenuId(null);
  };

  const handleMoveCanvas = async () => {
    if (!movingProject) return;
    try {
      await api.updateCanvasProject(movingProject.id, { folderId: targetFolderId });
      setProjects((prev) =>
        prev.map((project) =>
          project.id === movingProject.id
            ? { ...project, folderId: targetFolderId }
            : project,
        ),
      );
      setMovingProject(null);
      setTargetFolderId(null);
      setMoveCanvasOpen(false);
    } catch (err) {
      console.error("Failed to move canvas:", err);
    }
  };

  const handleDeleteProject = async (id: string, e: MouseEvent) => {
    e.stopPropagation();
    if (!confirm("确定删除这个画布项目？")) return;
    try {
      await api.deleteCanvasProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      console.error("Delete failed:", err);
    }
  };

  useEffect(() => {
    const closeMenus = () => {
      setFolderMenuId(null);
      setProjectMenuId(null);
    };
    document.addEventListener("pointerdown", closeMenus);
    return () => document.removeEventListener("pointerdown", closeMenus);
  }, []);

  const formatDate = (dateStr: string) => {
    const d = new Date(dateStr);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    if (diff < 60000) return "刚刚";
    if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
    if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
    return d.toLocaleDateString("zh-CN", { month: "short", day: "numeric" });
  };

  const selectedFolder = folders.find((folder) => folder.id === selectedFolderId) || null;
  const visibleFolders = useMemo(
    () =>
      sortWorkspaceFolders(
        folders.filter((folder) =>
          selectedFolderId ? folder.parentId === selectedFolderId : !folder.parentId,
        ),
        folders,
        projects,
        sortMode,
      ),
    [folders, projects, selectedFolderId, sortMode],
  );
  const visibleProjects = useMemo(
    () =>
      sortWorkspaceCanvases(
        projects.filter((project) =>
          selectedFolderId ? project.folderId === selectedFolderId : !project.folderId,
        ),
        sortMode,
      ),
    [projects, selectedFolderId, sortMode],
  );
  const selectedFolderPath = useMemo(
    () => getFolderPath(folders, selectedFolderId),
    [folders, selectedFolderId],
  );
  const pathTailFolders = useMemo(() => {
    const selectedPathIds = new Set(selectedFolderPath.map((folder) => folder.id));
    const tail: CanvasFolderItem[] = [];
    let expectedParentId = selectedFolderId;

    for (const folderId of pathTailIds) {
      const folder = folders.find((item) => item.id === folderId);
      if (!folder || selectedPathIds.has(folder.id)) continue;
      if ((folder.parentId || null) !== (expectedParentId || null)) break;
      tail.push(folder);
      expectedParentId = folder.id;
    }

    return tail;
  }, [folders, pathTailIds, selectedFolderId, selectedFolderPath]);
  const inlineContinuationFolders = pathTailFolders.length > 0 ? pathTailFolders : visibleFolders;
  const visibleItemCount = visibleFolders.length + visibleProjects.length;
  const folderScale = Number((4 / folderColumns).toFixed(3));
  const folderGridGap = folderColumns >= 12 ? "10px" : folderColumns >= 10 ? "12px" : "16px";
  const folderDropHint = useMemo(() => {
    if (dropTargetFolderId === null) return "个人空间";
    return folders.find((folder) => folder.id === dropTargetFolderId)?.name || "";
  }, [dropTargetFolderId, folders]);
  const navigateToFolder = useCallback(
    (folderId: string | null) => {
      const currentTrailIds = [
        ...selectedFolderPath.map((folder) => folder.id),
        ...pathTailFolders.map((folder) => folder.id),
      ];
      if (folderId === null) {
        setPathTailIds(currentTrailIds);
      } else {
        const folderIndex = currentTrailIds.indexOf(folderId);
        setPathTailIds(folderIndex >= 0 ? currentTrailIds.slice(folderIndex + 1) : []);
      }
      setSelectedFolderId(folderId);
    },
    [pathTailFolders, selectedFolderPath],
  );

  return (
    <div className="agv-cinematic-page">
      <AppSidebar />

      <main className="agv-workbench-main">
        <div className="agv-workbench-shell">
        <header className="mb-4">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.36em] text-cyan-100/48">
            <Sparkles className="h-3.5 w-3.5" />
            Personal Workspace
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 pb-0.5">
            <div className="flex min-w-[min(100%,22rem)] flex-1 items-center gap-1.5">
            {selectedFolder ? (
              <button
                type="button"
                onClick={() => navigateToFolder(selectedFolder.parentId)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-3.5 text-xs font-medium text-white/52 transition-all hover:border-cyan-100/22 hover:bg-cyan-100/[0.06] hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                返回上一级
              </button>
            ) : null}
            <div className="relative min-w-0 flex-1">
            <nav className="agv-scrollbar-none flex h-9 min-w-0 flex-1 items-center gap-1.5 overflow-x-auto overflow-y-hidden rounded-full border border-white/10 bg-white/[0.04] px-2.5 text-xs font-medium text-white/64">
              <button
                type="button"
                onClick={() => navigateToFolder(null)}
                onDragOver={(event) => handleFolderDragOver(null, event)}
                onDragLeave={() => setDropTargetFolderId(null)}
                onDrop={(event) => void handleFolderDrop(null, event)}
                className={`shrink-0 rounded-full px-2 py-1 transition ${
                  dropTargetFolderId === null && draggingFolderId
                    ? "bg-cyan-100/[0.14] text-cyan-50"
                    : "hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                个人空间
              </button>
              {selectedFolderPath.map((folder) => (
                <span key={folder.id} className="inline-flex shrink-0 items-center gap-1.5">
                  <span className="text-white/20">/</span>
                  <button
                    type="button"
                    onClick={() => navigateToFolder(folder.id)}
                    onDragOver={(event) => handleFolderDragOver(folder.id, event)}
                    onDragLeave={() => setDropTargetFolderId(null)}
                    onDrop={(event) => void handleFolderDrop(folder.id, event)}
                    className={`max-w-32 truncate rounded-full px-2 py-1 transition ${
                      dropTargetFolderId === folder.id
                        ? "bg-cyan-100/[0.14] text-cyan-50"
                        : "hover:bg-white/[0.06] hover:text-white"
                    }`}
                    title={folder.name}
                  >
                    {folder.name}
                  </button>
                </span>
              ))}
              {inlineContinuationFolders.map((folder) => (
                <span key={`continuation-${folder.id}`} className="inline-flex shrink-0 items-center gap-1.5">
                  <span className="text-white/20">/</span>
                  <button
                    type="button"
                    onClick={() => navigateToFolder(folder.id)}
                    onDragOver={(event) => handleFolderDragOver(folder.id, event)}
                    onDragLeave={() => setDropTargetFolderId(null)}
                    onDrop={(event) => void handleFolderDrop(folder.id, event)}
                    className={`max-w-32 truncate rounded-full px-2 py-1 transition ${
                      pathTailFolders.length > 0
                        ? "border border-cyan-100/14 bg-cyan-100/[0.045] text-cyan-50/62 hover:border-cyan-100/26 hover:bg-cyan-100/[0.09] hover:text-cyan-50"
                        : "border border-white/8 bg-white/[0.035] text-white/48 hover:bg-white/[0.07] hover:text-white"
                    }`}
                    title={folder.name}
                  >
                    {folder.name}
                  </button>
                </span>
              ))}
              {inlineContinuationFolders.length === 0 ? (
                <span className="shrink-0 rounded-full border border-white/10 bg-black/18 px-1.5 py-0.5 text-[10px] text-white/46">
                  {visibleItemCount}
                </span>
              ) : null}
          </nav>
            </div>
            </div>
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
            <label className="inline-flex h-9 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-white/46">
              <span>排序</span>
              <select
                value={sortMode}
                onChange={(event) => setSortMode(event.target.value as WorkspaceSortMode)}
                className="max-w-24 bg-transparent text-xs text-white/68 outline-none"
                aria-label="个人空间排序"
              >
                {WORKSPACE_SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value} className="bg-[#101319] text-slate-200">
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline-flex h-9 items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-white/46">
              <span>缩放</span>
              <input
                type="range"
                min={8}
                max={15}
                step={1}
                value={folderColumns}
                onChange={(event) => setFolderColumns(Number(event.target.value))}
                className="h-1 w-20 accent-cyan-200"
                aria-label="调整文件夹卡片列数"
              />
              <span className="min-w-7 text-right text-[11px] text-cyan-50/70">{folderColumns}列</span>
            </label>
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                resetFolderForm();
                setFolderDialogOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.055] px-3.5 text-xs font-medium text-white/62 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl transition-all hover:border-cyan-100/24 hover:bg-cyan-100/[0.075] hover:text-white"
            >
              <FolderPlus className="h-4 w-4" />
              新建文件夹
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={handleCreateProject}
              disabled={creating}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-cyan-100/30 bg-cyan-100/18 px-3.5 text-xs font-medium text-white shadow-[0_0_28px_rgba(103,232,249,0.14),inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl transition-all hover:bg-cyan-100/25 disabled:opacity-60"
            >
              {creating ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              新建画布
            </motion.button>
          </div>
          </div>
        </header>

        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-500/50" />
          </div>
        )}

        {/* Empty state */}
        {!loading && visibleFolders.length === 0 && visibleProjects.length === 0 && (
          <div
            className="flex flex-col items-center justify-center py-24 text-center"
          >
            <div className="relative mb-6">
              <div className="absolute inset-0 blur-2xl bg-indigo-500/10 rounded-full" />
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] backdrop-blur-xl">
                <Layers className="h-9 w-9 text-white/35" />
              </div>
            </div>
            <h3 className="text-lg font-medium text-slate-300 mb-2">还没有创作项目</h3>
            <p className="text-sm text-slate-600 mb-6 max-w-sm">
              {selectedFolder
                ? "当前文件夹还没有画布，点击上方「新建画布」开始创作"
                : "点击上方「新建文件夹」整理创作，或直接新建画布"}
            </p>
          </div>
        )}

        {/* Folder grid */}
        {!loading && visibleFolders.length > 0 && (
          <div className="mb-8">
            <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-cyan-200/42">
              <Sparkles className="h-3 w-3" />
              Folders
            </div>
            {draggingFolderId && dropTargetFolderId !== null ? (
              <div className="mb-2 text-xs text-cyan-100/58">松开后移动到「{folderDropHint}」</div>
            ) : null}
            <div
              className="grid"
              style={{
                gridTemplateColumns: `repeat(${folderColumns}, minmax(0, 1fr))`,
                gap: folderGridGap,
              }}
              onDragOver={(event) => handleFolderDragOver(selectedFolderId, event)}
              onDrop={(event) => void handleFolderDrop(selectedFolderId, event)}
            >
                {visibleFolders.map((folder) => {
                  const count = projects.filter((project) => project.folderId === folder.id).length;
                  const childCount = folders.filter((item) => item.parentId === folder.id).length;
                  return (
                    <ScaledWorkspaceCard key={folder.id} scale={folderScale}>
                    <motion.article
                      role="button"
                      tabIndex={0}
                      draggable
                      onDragStartCapture={(event) => handleFolderDragStart(folder, event)}
                      onDragEnd={handleFolderDragEnd}
                      onDragOver={(event) => handleFolderDragOver(folder.id, event)}
                      onDrop={(event) => void handleFolderDrop(folder.id, event)}
                      onClick={() => navigateToFolder(folder.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          navigateToFolder(folder.id);
                        }
                      }}
                      className={`agv-glass-panel group relative rounded-2xl border-cyan-100/14 p-4 text-left transition-all duration-300 hover:-translate-y-1 hover:border-cyan-200/28 hover:bg-white/[0.08] ${
                        dropTargetFolderId === folder.id
                          ? "border-cyan-100/42 bg-cyan-100/[0.09]"
                          : ""
                      } ${draggingFolderId === folder.id ? "opacity-55" : ""}`}
                    >
                      <span
                        className={`absolute left-3 top-3 z-10 h-3 w-3 rounded-full ring-4 ${getFolderColorDotClass(
                          folder.colorTag,
                        )}`}
                        title={getFolderColorLabel(folder.colorTag)}
                      />
                      <span
                        role="button"
                        tabIndex={0}
                        data-workspace-card-menu
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          setFolderMenuId((current) => (current === folder.id ? null : folder.id));
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            event.stopPropagation();
                            setFolderMenuId((current) => (current === folder.id ? null : folder.id));
                          }
                        }}
                        className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/30 text-slate-500 opacity-0 backdrop-blur-xl transition-all group-hover:opacity-100 hover:border-white/18 hover:text-white"
                        aria-label="文件夹更多操作"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </span>
                      {folderMenuId === folder.id ? (
                        <div
                          data-workspace-card-menu
                          className="absolute left-[calc(100%+8px)] top-3 z-20 w-32 overflow-hidden rounded-2xl border border-white/10 bg-[#080b10]/95 p-1 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-2xl"
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => event.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openRenameFolder(folder)}
                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-white/62 hover:bg-white/[0.07] hover:text-white"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            重命名
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteFolder(folder)}
                            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-rose-100/70 hover:bg-rose-200/[0.08] hover:text-rose-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </button>
                        </div>
                      ) : null}
                      <div className="mb-4 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[radial-gradient(circle_at_30%_20%,rgba(103,232,249,0.13),transparent_34%),linear-gradient(135deg,rgba(255,255,255,0.06),rgba(255,255,255,0.025))]">
                        {folder.coverUrl ? (
                          <img
                            src={folder.coverUrl}
                            alt={`${folder.name} 封面`}
                            className="h-full w-full object-cover opacity-90 transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <FolderOpen className="h-10 w-10 text-cyan-100/54 transition-transform group-hover:scale-105" />
                        )}
                      </div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-medium text-slate-200 transition-colors group-hover:text-white">
                            {folder.name}
                          </h3>
                          {folder.description ? (
                            <p className="mt-1 truncate text-[11px] text-white/36">{folder.description}</p>
                          ) : null}
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-600">
                            <Clock className="h-3 w-3" />
                            <span>{formatDate(folder.createdAt)}</span>
                            <span>·</span>
                            <span>{count} 画布</span>
                            {childCount > 0 ? (
                              <>
                                <span>·</span>
                                <span>{childCount} 文件夹</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </motion.article>
                    </ScaledWorkspaceCard>
                  );
                })}
            </div>
          </div>
        )}

        {/* Project grid */}
        {!loading && visibleProjects.length > 0 && (
          <div
            className="grid"
            style={{
              gridTemplateColumns: `repeat(${folderColumns}, minmax(0, 1fr))`,
              gap: folderGridGap,
            }}
          >
              {visibleProjects.map((project) => (
                <ScaledWorkspaceCard key={project.id} scale={folderScale}>
                <motion.div
                  draggable
                  onDragStartCapture={(event) => handleProjectDragStart(project, event)}
                  onDragEnd={handleProjectDragEnd}
                  onClick={() => router.push(`/creative/${project.id}`)}
                  className={`agv-glass-panel group relative cursor-pointer rounded-2xl border-violet-200/14 p-4 transition-all duration-300 hover:-translate-y-1 hover:border-violet-200/30 hover:bg-white/[0.08] ${
                    draggingProjectId === project.id ? "opacity-55" : ""
                  }`}
                >
                  <button
                    type="button"
                    data-workspace-card-menu
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      setProjectMenuId((current) => (current === project.id ? null : project.id));
                    }}
                    className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/30 text-slate-500 opacity-0 backdrop-blur-xl transition-all group-hover:opacity-100 hover:border-white/18 hover:text-white"
                    aria-label="画布更多操作"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {projectMenuId === project.id ? (
                    <div
                      data-workspace-card-menu
                      className="absolute left-[calc(100%+8px)] top-3 z-20 w-36 overflow-hidden rounded-2xl border border-white/10 bg-[#080b10]/95 p-1 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-2xl"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(event) => openMoveCanvas(project, event)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-white/62 hover:bg-white/[0.07] hover:text-white"
                      >
                        <MoveRight className="h-3.5 w-3.5" />
                        移动到
                      </button>
                      <button
                        type="button"
                        onClick={(event) => handleDeleteProject(project.id, event)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-rose-100/70 hover:bg-rose-200/[0.08] hover:text-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除画布
                      </button>
                    </div>
                  ) : null}
                  {/* Preview */}
                  <div className="mb-4 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-violet-200/14 bg-violet-200/[0.035]">
                    {project.nodes && project.nodes.length > 0 ? (
                      <div className="relative w-full h-full p-3">
                        {project.nodes.slice(0, 5).map((node: any, ni: number) => (
                          <div
                            key={ni}
                            className="absolute rounded-md border border-cyan-100/12 bg-white/[0.07]"
                            style={{
                              width: 36,
                              height: 24,
                              left: `${20 + (ni * 18) % 60}%`,
                              top: `${15 + (ni * 22) % 50}%`,
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <Layers className="h-10 w-10 text-violet-100/34" />
                    )}
                  </div>

                  <div className="flex items-start justify-between">
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-medium text-slate-200 truncate group-hover:text-white transition-colors">
                        {project.name}
                      </h3>
                      <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-600">
                        <Clock className="h-3 w-3" />
                        <span>{formatDate(project.updatedAt)}</span>
                        <span>·</span>
                        <span>{project.nodes?.length || 0} 节点</span>
                      </div>
                    </div>
                  </div>
                </motion.div>
                </ScaledWorkspaceCard>
              ))}
          </div>
        )}
        </div>
      </main>

      <Dialog
        open={folderDialogOpen}
        onOpenChange={(open) => {
          setFolderDialogOpen(open);
          if (!open) resetFolderForm();
        }}
      >
        <DialogContent className="max-w-md border-white/10 bg-[#080b10]/94 p-6 text-white shadow-[0_30px_120px_rgba(0,0,0,0.62)] backdrop-blur-2xl" showCloseButton={false}>
          <div>
            <p className="mb-2 text-xs uppercase tracking-[0.26em] text-cyan-100/42">New Folder</p>
            <DialogTitle className="text-xl font-semibold text-white/84">新建文件夹</DialogTitle>
            <p className="mt-2 text-sm leading-6 text-white/38">
              文件夹用于整理个人画布，不会进入团队空间。
            </p>
          </div>
          <label className="mt-5 block space-y-2">
            <span className="text-sm font-medium text-white/64">文件夹名称</span>
            <Input
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleCreateFolder();
              }}
              placeholder="输入文件夹名称"
              className="h-11 border-white/10 bg-white/[0.055] text-white/82 placeholder:text-white/26 focus-visible:border-cyan-100/28 focus-visible:ring-cyan-100/10"
            />
          </label>
          <label className="mt-4 block space-y-2">
            <span className="text-sm font-medium text-white/64">简介</span>
            <textarea
              value={folderDescription}
              onChange={(event) => setFolderDescription(event.target.value)}
              placeholder="可选，用一句话说明文件夹用途"
              className="min-h-20 w-full resize-none rounded-2xl border border-white/10 bg-white/[0.055] px-3 py-3 text-sm text-white/82 outline-none placeholder:text-white/26 focus:border-cyan-100/28 focus:ring-2 focus:ring-cyan-100/10"
            />
          </label>
          <div className="mt-4 space-y-2">
            <span className="text-sm font-medium text-white/64">封面</span>
            <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-3">
              <div className="flex aspect-[16/10] items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
                {folderCoverUrl ? (
                  <img src={folderCoverUrl} alt="文件夹封面预览" className="h-full w-full object-cover" />
                ) : (
                  <FolderOpen className="h-8 w-8 text-cyan-100/44" />
                )}
              </div>
              <div className="space-y-2">
                <Input
                  value={folderCoverUrl}
                  onChange={(event) => setFolderCoverUrl(event.target.value)}
                  placeholder="粘贴图片链接，或上传本地图片"
                  className="h-10 border-white/10 bg-white/[0.055] text-white/82 placeholder:text-white/26 focus-visible:border-cyan-100/28 focus-visible:ring-cyan-100/10"
                />
                <div className="flex gap-2">
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-3 text-xs text-white/58 transition hover:border-cyan-100/22 hover:text-white">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingFolderCover ? "上传中" : "上传封面"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(event) => void handleFolderCoverFile(event.target.files?.[0])}
                    />
                  </label>
                  {folderCoverUrl ? (
                    <button
                      type="button"
                      onClick={() => setFolderCoverUrl("")}
                      className="h-9 rounded-full border border-white/10 bg-white/[0.035] px-3 text-xs text-white/42 transition hover:text-white/72"
                    >
                      清除
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <span className="text-sm font-medium text-white/64">颜色标记</span>
            <div className="flex flex-wrap gap-2">
              {FOLDER_COLOR_TAGS.map((tag) => (
                <button
                  key={tag.value || "none"}
                  type="button"
                  onClick={() => setFolderColorTag(tag.value)}
                  className={`h-8 w-8 rounded-full border transition ${
                    tag.buttonClass
                  } ${folderColorTag === tag.value ? "ring-2 ring-cyan-100/55 ring-offset-2 ring-offset-[#080b10]" : "opacity-72 hover:opacity-100"}`}
                  title={tag.label}
                  aria-label={tag.label}
                />
              ))}
            </div>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setFolderDialogOpen(false);
                resetFolderForm();
              }}
              className="h-10 rounded-full border border-white/10 bg-white/[0.045] px-4 text-sm text-white/52 transition-all hover:border-white/16 hover:bg-white/[0.07] hover:text-white/76"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleCreateFolder}
              disabled={!folderName.trim() || creatingFolder}
              className="h-10 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-5 text-sm font-semibold text-cyan-50 transition-all hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
            >
              {creatingFolder ? "创建中..." : "创建文件夹"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={renameFolderOpen}
        onOpenChange={(open) => {
          setRenameFolderOpen(open);
          if (!open) {
            setRenamingFolder(null);
            resetFolderForm();
          }
        }}
      >
        <DialogContent className="max-w-md border-white/10 bg-[#080b10]/94 p-6 text-white shadow-[0_30px_120px_rgba(0,0,0,0.62)] backdrop-blur-2xl" showCloseButton={false}>
          <div>
            <p className="mb-2 text-xs uppercase tracking-[0.26em] text-cyan-100/42">Edit Folder</p>
            <DialogTitle className="text-xl font-semibold text-white/84">编辑文件夹</DialogTitle>
          </div>
          <label className="mt-5 block space-y-2">
            <span className="text-sm font-medium text-white/64">文件夹名称</span>
            <Input
              value={folderName}
              onChange={(event) => setFolderName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleRenameFolder();
              }}
              placeholder="输入文件夹名称"
              className="h-11 border-white/10 bg-white/[0.055] text-white/82 placeholder:text-white/26 focus-visible:border-cyan-100/28 focus-visible:ring-cyan-100/10"
            />
          </label>
          <label className="mt-4 block space-y-2">
            <span className="text-sm font-medium text-white/64">简介</span>
            <textarea
              value={folderDescription}
              onChange={(event) => setFolderDescription(event.target.value)}
              placeholder="可选，用一句话说明文件夹用途"
              className="min-h-20 w-full resize-none rounded-2xl border border-white/10 bg-white/[0.055] px-3 py-3 text-sm text-white/82 outline-none placeholder:text-white/26 focus:border-cyan-100/28 focus:ring-2 focus:ring-cyan-100/10"
            />
          </label>
          <div className="mt-4 space-y-2">
            <span className="text-sm font-medium text-white/64">封面</span>
            <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-3">
              <div className="flex aspect-[16/10] items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
                {folderCoverUrl ? (
                  <img src={folderCoverUrl} alt="文件夹封面预览" className="h-full w-full object-cover" />
                ) : (
                  <FolderOpen className="h-8 w-8 text-cyan-100/44" />
                )}
              </div>
              <div className="space-y-2">
                <Input
                  value={folderCoverUrl}
                  onChange={(event) => setFolderCoverUrl(event.target.value)}
                  placeholder="粘贴图片链接，或上传本地图片"
                  className="h-10 border-white/10 bg-white/[0.055] text-white/82 placeholder:text-white/26 focus-visible:border-cyan-100/28 focus-visible:ring-cyan-100/10"
                />
                <div className="flex gap-2">
                  <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-3 text-xs text-white/58 transition hover:border-cyan-100/22 hover:text-white">
                    <Upload className="h-3.5 w-3.5" />
                    {uploadingFolderCover ? "上传中" : "上传封面"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(event) => void handleFolderCoverFile(event.target.files?.[0])}
                    />
                  </label>
                  {folderCoverUrl ? (
                    <button
                      type="button"
                      onClick={() => setFolderCoverUrl("")}
                      className="h-9 rounded-full border border-white/10 bg-white/[0.035] px-3 text-xs text-white/42 transition hover:text-white/72"
                    >
                      清除
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-4 space-y-2">
            <span className="text-sm font-medium text-white/64">颜色标记</span>
            <div className="flex flex-wrap gap-2">
              {FOLDER_COLOR_TAGS.map((tag) => (
                <button
                  key={tag.value || "none"}
                  type="button"
                  onClick={() => setFolderColorTag(tag.value)}
                  className={`h-8 w-8 rounded-full border transition ${
                    tag.buttonClass
                  } ${folderColorTag === tag.value ? "ring-2 ring-cyan-100/55 ring-offset-2 ring-offset-[#080b10]" : "opacity-72 hover:opacity-100"}`}
                  title={tag.label}
                  aria-label={tag.label}
                />
              ))}
            </div>
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setRenameFolderOpen(false);
                setRenamingFolder(null);
                resetFolderForm();
              }}
              className="h-10 rounded-full border border-white/10 bg-white/[0.045] px-4 text-sm text-white/52 transition-all hover:border-white/16 hover:bg-white/[0.07] hover:text-white/76"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleRenameFolder}
              disabled={!folderName.trim() || creatingFolder}
              className="h-10 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-5 text-sm font-semibold text-cyan-50 transition-all hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
            >
              {creatingFolder ? "保存中..." : "保存"}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={moveCanvasOpen} onOpenChange={setMoveCanvasOpen}>
        <DialogContent className="max-w-lg border-white/10 bg-[#080b10]/94 p-6 text-white shadow-[0_30px_120px_rgba(0,0,0,0.62)] backdrop-blur-2xl" showCloseButton={false}>
          <div>
            <p className="mb-2 text-xs uppercase tracking-[0.26em] text-cyan-100/42">Move Canvas</p>
            <DialogTitle className="text-xl font-semibold text-white/84">移动画布</DialogTitle>
            <p className="mt-2 text-sm leading-6 text-white/38">
              {movingProject?.name || "选择画布归属位置"}
            </p>
          </div>
          <div className="mt-5 max-h-[320px] space-y-2 overflow-auto">
            <button
              type="button"
              onClick={() => setTargetFolderId(null)}
              className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left transition-all ${
                targetFolderId === null
                  ? "border-cyan-100/28 bg-cyan-100/[0.08] text-white"
                  : "border-white/10 bg-white/[0.045] text-white/62 hover:border-white/16 hover:bg-white/[0.065]"
              }`}
            >
              <span>
                <span className="block text-sm font-medium">个人空间根目录</span>
                <span className="mt-1 block text-xs text-white/34">不放入任何文件夹</span>
              </span>
              <ArrowLeft className="h-4 w-4 text-white/34" />
            </button>
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => setTargetFolderId(folder.id)}
                className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left transition-all ${
                  targetFolderId === folder.id
                    ? "border-cyan-100/28 bg-cyan-100/[0.08] text-white"
                    : "border-white/10 bg-white/[0.045] text-white/62 hover:border-white/16 hover:bg-white/[0.065]"
                }`}
              >
                <span>
                  <span className="block text-sm font-medium">{folder.name}</span>
                  <span className="mt-1 block text-xs text-white/34">
                    {getFolderPathLabel(folders, folder)}
                  </span>
                </span>
                <FolderOpen className="h-4 w-4 text-white/34" />
              </button>
            ))}
          </div>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setMoveCanvasOpen(false);
                setMovingProject(null);
                setTargetFolderId(null);
              }}
              className="h-10 rounded-full border border-white/10 bg-white/[0.045] px-4 text-sm text-white/52 transition-all hover:border-white/16 hover:bg-white/[0.07] hover:text-white/76"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleMoveCanvas}
              disabled={!movingProject}
              className="h-10 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-5 text-sm font-semibold text-cyan-50 transition-all hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
            >
              确认移动
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
