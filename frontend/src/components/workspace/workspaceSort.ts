import type { CanvasFolderApiItem, CanvasProjectApiItem } from "@/lib/api";

export type WorkspaceSortMode =
  | "updatedDesc"
  | "createdDesc"
  | "nameAsc"
  | "canvasCountDesc"
  | "folderCountDesc";

export const WORKSPACE_SORT_OPTIONS: Array<{
  value: WorkspaceSortMode;
  label: string;
}> = [
  { value: "updatedDesc", label: "最近更新" },
  { value: "createdDesc", label: "创建时间" },
  { value: "nameAsc", label: "名称" },
  { value: "canvasCountDesc", label: "画布数量" },
  { value: "folderCountDesc", label: "子文件夹" },
];

function timeValue(value?: string | null) {
  if (!value) return 0;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? 0 : timestamp;
}

function byName(a: { name: string }, b: { name: string }) {
  return a.name.localeCompare(b.name, "zh-CN", { numeric: true });
}

export function sortWorkspaceFolders<T extends CanvasFolderApiItem>(
  items: T[],
  allFolders: CanvasFolderApiItem[],
  canvases: CanvasProjectApiItem[],
  mode: WorkspaceSortMode,
) {
  return [...items].sort((a, b) => {
    if (mode === "nameAsc") return byName(a, b);
    if (mode === "createdDesc") {
      return timeValue(b.createdAt) - timeValue(a.createdAt) || byName(a, b);
    }
    if (mode === "canvasCountDesc") {
      const bCount = canvases.filter((item) => item.folderId === b.id).length;
      const aCount = canvases.filter((item) => item.folderId === a.id).length;
      return bCount - aCount || timeValue(b.updatedAt) - timeValue(a.updatedAt) || byName(a, b);
    }
    if (mode === "folderCountDesc") {
      const bCount = allFolders.filter((item) => item.parentId === b.id).length;
      const aCount = allFolders.filter((item) => item.parentId === a.id).length;
      return bCount - aCount || timeValue(b.updatedAt) - timeValue(a.updatedAt) || byName(a, b);
    }
    return timeValue(b.updatedAt) - timeValue(a.updatedAt) || byName(a, b);
  });
}

export function sortWorkspaceCanvases<T extends CanvasProjectApiItem>(
  items: T[],
  mode: WorkspaceSortMode,
) {
  return [...items].sort((a, b) => {
    if (mode === "nameAsc") return byName(a, b);
    if (mode === "createdDesc") {
      return timeValue(b.createdAt) - timeValue(a.createdAt) || byName(a, b);
    }
    if (mode === "canvasCountDesc") {
      return (b.nodes?.length || 0) - (a.nodes?.length || 0) || byName(a, b);
    }
    return timeValue(b.updatedAt) - timeValue(a.updatedAt) || byName(a, b);
  });
}
