"use client";

import { useCallback, useEffect, useMemo, useState, type DragEvent, type MouseEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  FolderOpen,
  FolderPlus,
  Loader2,
  MoreHorizontal,
  MoveRight,
  Paintbrush2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  UsersRound,
} from "lucide-react";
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
import { api, type CanvasFolderApiItem, type CanvasProjectApiItem } from "@/lib/api";

type TeamFolder = CanvasFolderApiItem;
type TeamCanvas = CanvasProjectApiItem;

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

function getFolderPathLabel(folders: TeamFolder[], folder: TeamFolder) {
  return getFolderPath(folders, folder.id)
    .map((item) => item.name)
    .join(" / ");
}

function isFolderDescendant(
  folders: TeamFolder[],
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

export default function TeamSpacePage() {
  const router = useRouter();
  const [folders, setFolders] = useState<TeamFolder[]>([]);
  const [canvases, setCanvases] = useState<TeamCanvas[]>([]);
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState("");
  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [renameFolderOpen, setRenameFolderOpen] = useState(false);
  const [moveCanvasOpen, setMoveCanvasOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [folderDescription, setFolderDescription] = useState("");
  const [folderCoverUrl, setFolderCoverUrl] = useState("");
  const [folderColorTag, setFolderColorTag] = useState<string | null>(null);
  const [uploadingFolderCover, setUploadingFolderCover] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [creatingCanvas, setCreatingCanvas] = useState(false);
  const [renamingFolder, setRenamingFolder] = useState<TeamFolder | null>(null);
  const [movingCanvas, setMovingCanvas] = useState<TeamCanvas | null>(null);
  const [targetFolderId, setTargetFolderId] = useState<string | null>(null);
  const [folderMenuId, setFolderMenuId] = useState<string | null>(null);
  const [canvasMenuId, setCanvasMenuId] = useState<string | null>(null);
  const [pathTailIds, setPathTailIds] = useState<string[]>([]);
  const [folderColumns, setFolderColumns] = useState(8);
  const [sortMode, setSortMode] = useState<WorkspaceSortMode>("updatedDesc");
  const [draggingFolderId, setDraggingFolderId] = useState<string | null>(null);
  const [draggingCanvasId, setDraggingCanvasId] = useState<string | null>(null);
  const [dropTargetFolderId, setDropTargetFolderId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setActionError("");
    try {
      const [folderItems, canvasItems] = await Promise.all([
        api.listCanvasFolders({ scope: "team" }),
        api.listCanvasProjects({ scope: "team" }),
      ]);
      setFolders(folderItems);
      setCanvases(canvasItems);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队空间加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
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
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "封面上传失败");
    } finally {
      setUploadingFolderCover(false);
    }
  };

  const selectedFolder = folders.find((folder) => folder.id === selectedFolderId) || null;
  const selectedFolderPath = useMemo(
    () => getFolderPath(folders, selectedFolderId),
    [folders, selectedFolderId],
  );
  const visibleFolders = useMemo(
    () =>
      sortWorkspaceFolders(
        folders.filter((folder) =>
          selectedFolderId ? folder.parentId === selectedFolderId : !folder.parentId,
        ),
        folders,
        canvases,
        sortMode,
      ),
    [folders, canvases, selectedFolderId, sortMode],
  );
  const visibleCanvases = useMemo(
    () =>
      sortWorkspaceCanvases(
        canvases.filter((canvas) =>
          selectedFolderId ? canvas.folderId === selectedFolderId : !canvas.folderId,
        ),
        sortMode,
      ),
    [canvases, selectedFolderId, sortMode],
  );
  const visibleItemCount = visibleFolders.length + visibleCanvases.length;
  const pathTailFolders = useMemo(() => {
    const selectedPathIds = new Set(selectedFolderPath.map((folder) => folder.id));
    const tail: TeamFolder[] = [];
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
  const folderScale = Number((4 / folderColumns).toFixed(3));
  const folderGridGap = folderColumns >= 12 ? "10px" : folderColumns >= 10 ? "12px" : "16px";
  const folderDropHint = useMemo(() => {
    if (dropTargetFolderId === null) return "团队空间";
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

  async function handleCreateFolder() {
    const name = folderName.trim();
    if (!name || creatingFolder) return;
    setCreatingFolder(true);
    try {
      const folder = await api.createCanvasFolder(name, {
        scope: "team",
        parentId: selectedFolderId,
        description: folderDescription.trim() || null,
        coverUrl: folderCoverUrl.trim() || null,
        colorTag: folderColorTag,
      });
      setFolders((prev) => [folder, ...prev]);
      resetFolderForm();
      setFolderDialogOpen(false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队文件夹创建失败");
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleRenameFolder() {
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
      setFolders((prev) => prev.map((item) => (item.id === folder.id ? folder : item)));
      resetFolderForm();
      setRenamingFolder(null);
      setRenameFolderOpen(false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队文件夹重命名失败");
    } finally {
      setCreatingFolder(false);
    }
  }

  async function handleDeleteFolder(folder: TeamFolder) {
    setFolderMenuId(null);
    const childCount = folders.filter((item) => item.parentId === folder.id).length;
    const canvasCount = canvases.filter((item) => item.folderId === folder.id).length;
    const message =
      childCount > 0 || canvasCount > 0
        ? `确定删除「${folder.name}」？其中 ${childCount} 个子文件夹和 ${canvasCount} 个画布会回到上一级目录。`
        : `确定删除「${folder.name}」？`;
    if (!confirm(message)) return;
    try {
      await api.deleteCanvasFolder(folder.id);
      setFolders((prev) =>
        prev
          .filter((item) => item.id !== folder.id)
          .map((item) =>
            item.parentId === folder.id ? { ...item, parentId: folder.parentId } : item,
          ),
      );
      setCanvases((prev) =>
        prev.map((item) =>
          item.folderId === folder.id ? { ...item, folderId: folder.parentId } : item,
        ),
      );
      if (selectedFolderId === folder.id) setSelectedFolderId(folder.parentId);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队文件夹删除失败");
    }
  }

  async function moveFolderToParent(folder: TeamFolder, parentId: string | null) {
    if (folder.parentId === parentId) return;
    if (parentId === folder.id || isFolderDescendant(folders, parentId, folder.id)) return;

    try {
      const updatedFolder = await api.renameCanvasFolder(folder.id, { parentId });
      setFolders((prev) =>
        prev.map((item) => (item.id === folder.id ? { ...item, ...updatedFolder } : item)),
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队文件夹移动失败");
    }
  }

  function getDraggingFolder() {
    return draggingFolderId ? folders.find((folder) => folder.id === draggingFolderId) || null : null;
  }

  function resetDragState() {
    setDraggingFolderId(null);
    setDraggingCanvasId(null);
    setDropTargetFolderId(null);
  }

  function handleFolderDragStart(folder: TeamFolder, event: DragEvent<HTMLElement>) {
    setDraggingFolderId(folder.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-agv-folder-id", folder.id);
    event.dataTransfer.setData("text/plain", `folder:${folder.id}`);
  }

  function handleFolderDragEnd() {
    resetDragState();
  }

  function handleCanvasDragStart(canvas: TeamCanvas, event: DragEvent<HTMLElement>) {
    setDraggingCanvasId(canvas.id);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-agv-canvas-id", canvas.id);
    event.dataTransfer.setData("text/plain", `canvas:${canvas.id}`);
  }

  function handleCanvasDragEnd() {
    resetDragState();
  }

  function handleFolderDragOver(targetFolderId: string | null, event: DragEvent<HTMLElement>) {
    const draggingFolder = getDraggingFolder();
    const draggingCanvas = draggingCanvasId
      ? canvases.find((canvas) => canvas.id === draggingCanvasId) || null
      : null;
    if (!draggingFolder && !draggingCanvas) return;
    if (draggingFolder) {
      if (targetFolderId === draggingFolder.id) return;
      if (isFolderDescendant(folders, targetFolderId, draggingFolder.id)) return;
    }
    event.stopPropagation();
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTargetFolderId(targetFolderId);
  }

  async function moveCanvasToFolder(canvas: TeamCanvas, folderId: string | null) {
    if (canvas.folderId === folderId) return;
    try {
      await api.updateCanvasProject(canvas.id, { folderId });
      setCanvases((prev) =>
        prev.map((item) => (item.id === canvas.id ? { ...item, folderId } : item)),
      );
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队画布移动失败");
    }
  }

  async function handleFolderDrop(targetParentId: string | null, event: DragEvent<HTMLElement>) {
    event.stopPropagation();
    event.preventDefault();
    const transferText = event.dataTransfer.getData("text/plain");
    const folderId =
      event.dataTransfer.getData("application/x-agv-folder-id") ||
      (transferText.startsWith("folder:") ? transferText.slice("folder:".length) : "") ||
      draggingFolderId;
    const canvasId =
      event.dataTransfer.getData("application/x-agv-canvas-id") ||
      (transferText.startsWith("canvas:") ? transferText.slice("canvas:".length) : "") ||
      draggingCanvasId;
    const folder = folderId ? folders.find((item) => item.id === folderId) : null;
    const canvas = !folder && canvasId ? canvases.find((item) => item.id === canvasId) : null;
    if (folder) await moveFolderToParent(folder, targetParentId);
    if (canvas) await moveCanvasToFolder(canvas, targetParentId);
    resetDragState();
  }

  async function handleCreateCanvas() {
    if (creatingCanvas) return;
    setCreatingCanvas(true);
    try {
      const canvas = await api.createCanvasProject({
        name: `团队画布 ${new Date().toLocaleDateString("zh-CN", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}`,
        scope: "team",
        folderId: selectedFolderId || undefined,
      });
      router.push(`/creative/${canvas.id}`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队画布创建失败");
    } finally {
      setCreatingCanvas(false);
    }
  }

  function openRenameFolder(folder: TeamFolder) {
    setRenamingFolder(folder);
    setFolderName(folder.name);
    setFolderDescription(folder.description || "");
    setFolderCoverUrl(folder.coverUrl || "");
    setFolderColorTag(folder.colorTag || null);
    setRenameFolderOpen(true);
    setFolderMenuId(null);
  }

  function openMoveCanvas(canvas: TeamCanvas, event: MouseEvent) {
    event.stopPropagation();
    setMovingCanvas(canvas);
    setTargetFolderId(canvas.folderId);
    setMoveCanvasOpen(true);
    setCanvasMenuId(null);
  }

  async function handleMoveCanvas() {
    if (!movingCanvas) return;
    try {
      await api.updateCanvasProject(movingCanvas.id, { folderId: targetFolderId });
      setCanvases((prev) =>
        prev.map((item) =>
          item.id === movingCanvas.id ? { ...item, folderId: targetFolderId } : item,
        ),
      );
      setMovingCanvas(null);
      setTargetFolderId(null);
      setMoveCanvasOpen(false);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队画布移动失败");
    }
  }

  async function handleDeleteCanvas(canvas: TeamCanvas, event: MouseEvent) {
    event.stopPropagation();
    setCanvasMenuId(null);
    if (!confirm(`确定删除画布「${canvas.name}」？`)) return;
    try {
      await api.deleteCanvasProject(canvas.id);
      setCanvases((prev) => prev.filter((item) => item.id !== canvas.id));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "团队画布删除失败");
    }
  }

  useEffect(() => {
    const closeMenus = () => {
      setFolderMenuId(null);
      setCanvasMenuId(null);
    };
    document.addEventListener("pointerdown", closeMenus);
    return () => document.removeEventListener("pointerdown", closeMenus);
  }, []);

  return (
    <div className="agv-cinematic-page">
      <AppSidebar />
      <main className="agv-workbench-main text-white">
        <div className="agv-workbench-shell">
        <header className="mb-4">
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.36em] text-cyan-100/48">
            <UsersRound className="h-3.5 w-3.5" />
            Team Workspace
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 pb-0.5">
            <div className="flex min-w-[min(100%,22rem)] flex-1 items-center gap-1.5">
            {selectedFolder ? (
              <button
                type="button"
                onClick={() => navigateToFolder(selectedFolder.parentId)}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.045] px-3.5 text-xs font-medium text-white/52 transition hover:border-cyan-100/22 hover:bg-cyan-100/[0.06] hover:text-white"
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
                团队空间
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
            {actionError ? (
              <div className="inline-flex h-9 shrink-0 items-center rounded-full border border-rose-200/16 bg-rose-500/[0.06] px-3.5 text-xs text-rose-100/70">
                {actionError}
              </div>
            ) : null}
            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5">
              <label className="inline-flex h-9 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 text-[11px] font-medium text-white/46">
                <span>排序</span>
                <select
                  value={sortMode}
                  onChange={(event) => setSortMode(event.target.value as WorkspaceSortMode)}
                  className="max-w-24 bg-transparent text-xs text-white/68 outline-none"
                  aria-label="团队空间排序"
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
                  aria-label="调整团队文件夹卡片列数"
                />
                <span className="min-w-7 text-right text-[11px] text-cyan-50/70">{folderColumns}列</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  resetFolderForm();
                  setFolderDialogOpen(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.055] px-3.5 text-xs font-medium text-white/62 transition hover:border-cyan-100/24 hover:bg-cyan-100/[0.08] hover:text-white"
              >
                <FolderPlus className="h-4 w-4" />
                新建文件夹
              </button>
              <button
                type="button"
                onClick={handleCreateCanvas}
                disabled={creatingCanvas}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-cyan-100/28 bg-cyan-100/[0.14] px-3.5 text-xs font-semibold text-cyan-50 transition hover:bg-cyan-100/[0.2] disabled:opacity-50"
              >
                {creatingCanvas ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                新建画布
              </button>
            </div>
          </div>
        </header>

        {loading ? (
          <div className="flex min-h-[360px] items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-cyan-100/60" />
          </div>
        ) : null}

        {!loading && visibleFolders.length === 0 && visibleCanvases.length === 0 ? (
          <div
            className="flex min-h-[360px] flex-col items-center justify-center rounded-[28px] border border-dashed border-white/12 bg-white/[0.028] text-center"
          >
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-white/[0.055]">
              <FolderOpen className="h-8 w-8 text-cyan-100/38" />
            </div>
            <h3 className="text-lg font-medium text-white/76">暂无团队内容</h3>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/38">
              可以先新建团队文件夹，也可以直接新建团队画布；进入任意文件夹后仍可继续创建子文件夹。
            </p>
          </div>
        ) : null}

        {!loading && visibleFolders.length > 0 ? (
          <section className="mb-8">
            <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-cyan-200/42">
              <Sparkles className="h-3 w-3" />
              Team Folders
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
                  const childCount = folders.filter((item) => item.parentId === folder.id).length;
                  const canvasCount = canvases.filter((item) => item.folderId === folder.id).length;
                  return (
                    <ScaledWorkspaceCard key={folder.id} scale={folderScale}>
                    <article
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
                      className={`group relative rounded-2xl border border-cyan-100/14 bg-white/[0.045] p-4 text-left shadow-[0_18px_54px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl transition hover:-translate-y-1 hover:border-cyan-200/28 hover:bg-white/[0.07] ${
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
                      <button
                        type="button"
                        data-workspace-card-menu
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          setFolderMenuId((current) => (current === folder.id ? null : folder.id));
                        }}
                        className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/30 text-slate-500 opacity-0 backdrop-blur-xl transition group-hover:opacity-100 hover:border-white/18 hover:text-white"
                        aria-label="文件夹更多操作"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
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
                      <div className="mb-4 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-[radial-gradient(circle_at_24%_18%,rgba(34,211,238,0.16),transparent_32%),radial-gradient(circle_at_80%_20%,rgba(129,140,248,0.14),transparent_32%),linear-gradient(135deg,rgba(255,255,255,0.055),rgba(255,255,255,0.025))]">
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
                      <h3 className="truncate text-sm font-semibold text-white/84 group-hover:text-white">
                        {folder.name}
                      </h3>
                      {folder.description ? (
                        <p className="mt-1 truncate text-[11px] text-white/36">{folder.description}</p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-white/38">
                        <span>{formatDate(folder.updatedAt)}</span>
                        <span>·</span>
                        <span>{canvasCount} 画布</span>
                        {childCount > 0 ? (
                          <>
                            <span>·</span>
                            <span>{childCount} 文件夹</span>
                          </>
                        ) : null}
                      </div>
                    </article>
                    </ScaledWorkspaceCard>
                  );
                })}
            </div>
          </section>
        ) : null}

        {!loading && visibleCanvases.length > 0 ? (
          <section>
            <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-[0.22em] text-cyan-200/42">
              <Paintbrush2 className="h-3 w-3" />
              Team Canvas
            </div>
            <div
              className="grid"
              style={{
                gridTemplateColumns: `repeat(${folderColumns}, minmax(0, 1fr))`,
                gap: folderGridGap,
              }}
            >
              {visibleCanvases.map((canvas) => (
                <ScaledWorkspaceCard key={canvas.id} scale={folderScale}>
                <article
                  draggable
                  onDragStartCapture={(event) => handleCanvasDragStart(canvas, event)}
                  onDragEnd={handleCanvasDragEnd}
                  onClick={() => router.push(`/creative/${canvas.id}`)}
                  className={`group relative cursor-pointer rounded-2xl border border-violet-200/14 bg-white/[0.045] p-4 shadow-[0_18px_54px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl transition hover:-translate-y-1 hover:border-violet-200/30 hover:bg-white/[0.07] ${
                    draggingCanvasId === canvas.id ? "opacity-55" : ""
                  }`}
                >
                  <button
                    type="button"
                    data-workspace-card-menu
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      setCanvasMenuId((current) => (current === canvas.id ? null : canvas.id));
                    }}
                    className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-black/30 text-slate-500 opacity-0 backdrop-blur-xl transition group-hover:opacity-100 hover:border-white/18 hover:text-white"
                    aria-label="画布更多操作"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {canvasMenuId === canvas.id ? (
                    <div
                      data-workspace-card-menu
                      className="absolute left-[calc(100%+8px)] top-3 z-20 w-36 overflow-hidden rounded-2xl border border-white/10 bg-[#080b10]/95 p-1 shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-2xl"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={(event) => openMoveCanvas(canvas, event)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-white/62 hover:bg-white/[0.07] hover:text-white"
                      >
                        <MoveRight className="h-3.5 w-3.5" />
                        移动到
                      </button>
                      <button
                        type="button"
                        onClick={(event) => void handleDeleteCanvas(canvas, event)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs text-rose-100/70 hover:bg-rose-200/[0.08] hover:text-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除画布
                      </button>
                    </div>
                  ) : null}
                  <div className="mb-4 flex aspect-[16/10] items-center justify-center overflow-hidden rounded-xl border border-violet-200/14 bg-violet-200/[0.035]">
                    {canvas.nodes?.length ? (
                      <div className="relative h-full w-full p-3">
                        {canvas.nodes.slice(0, 5).map((_, nodeIndex) => (
                          <div
                            key={nodeIndex}
                            className="absolute rounded-md border border-cyan-100/12 bg-white/[0.07]"
                            style={{
                              width: 36,
                              height: 24,
                              left: `${20 + (nodeIndex * 18) % 60}%`,
                              top: `${15 + (nodeIndex * 22) % 50}%`,
                            }}
                          />
                        ))}
                      </div>
                    ) : (
                      <Paintbrush2 className="h-10 w-10 text-violet-100/34" />
                    )}
                  </div>
                  <h3 className="truncate text-sm font-semibold text-white/84 group-hover:text-white">
                    {canvas.name}
                  </h3>
                  <div className="mt-2 flex items-center gap-2 text-[11px] text-white/38">
                    <Clock className="h-3 w-3" />
                    <span>{formatDate(canvas.updatedAt)}</span>
                    <span>·</span>
                    <span>{canvas.nodes?.length || 0} 节点</span>
                  </div>
                </article>
                </ScaledWorkspaceCard>
              ))}
            </div>
          </section>
        ) : null}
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
              {selectedFolder
                ? `将在「${selectedFolder.name}」下创建子文件夹。`
                : "将在团队空间根目录创建文件夹。"}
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
              className="h-10 rounded-full border border-white/10 bg-white/[0.045] px-4 text-sm text-white/52 transition hover:border-white/16 hover:bg-white/[0.07] hover:text-white/76"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleCreateFolder}
              disabled={!folderName.trim() || creatingFolder}
              className="h-10 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-5 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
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
              className="h-10 rounded-full border border-white/10 bg-white/[0.045] px-4 text-sm text-white/52 transition hover:border-white/16 hover:bg-white/[0.07] hover:text-white/76"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleRenameFolder}
              disabled={!folderName.trim() || creatingFolder}
              className="h-10 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-5 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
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
            <DialogTitle className="text-xl font-semibold text-white/84">移动团队画布</DialogTitle>
            <p className="mt-2 text-sm leading-6 text-white/38">
              {movingCanvas?.name || "选择团队画布归属位置"}
            </p>
          </div>
          <div className="mt-5 max-h-[320px] space-y-2 overflow-auto">
            <button
              type="button"
              onClick={() => setTargetFolderId(null)}
              className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left transition ${
                targetFolderId === null
                  ? "border-cyan-100/28 bg-cyan-100/[0.08] text-white"
                  : "border-white/10 bg-white/[0.045] text-white/62 hover:border-white/16 hover:bg-white/[0.065]"
              }`}
            >
              <span>
                <span className="block text-sm font-medium">团队空间根目录</span>
                <span className="mt-1 block text-xs text-white/34">不放入任何文件夹</span>
              </span>
              <ArrowLeft className="h-4 w-4 text-white/34" />
            </button>
            {folders.map((folder) => (
              <button
                key={folder.id}
                type="button"
                onClick={() => setTargetFolderId(folder.id)}
                className={`flex w-full items-center justify-between rounded-2xl border p-3 text-left transition ${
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
                setMovingCanvas(null);
                setTargetFolderId(null);
              }}
              className="h-10 rounded-full border border-white/10 bg-white/[0.045] px-4 text-sm text-white/52 transition hover:border-white/16 hover:bg-white/[0.07] hover:text-white/76"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleMoveCanvas}
              disabled={!movingCanvas}
              className="h-10 rounded-full border border-cyan-100/24 bg-cyan-100/[0.105] px-5 text-sm font-semibold text-cyan-50 transition hover:bg-cyan-100/[0.14] disabled:pointer-events-none disabled:opacity-40"
            >
              确认移动
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
