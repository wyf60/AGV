"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Archive,
  Boxes,
  CheckCircle2,
  Copy,
  Edit3,
  FileText,
  Film,
  ImageIcon,
  Info,
  ExternalLink,
  Loader2,
  MoreVertical,
  Package,
  Search,
  Sparkles,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { api, type AssetApiItem } from "@/lib/api";
import { useAuth } from "@/contexts/AuthContext";

export type AssetLibraryItemType =
  | "image"
  | "video"
  | "audio"
  | "script"
  | "storyboard_script"
  | "prompt"
  | "character"
  | "scene"
  | "prop"
  | "storyboard"
  | "document"
  | "canvas";

export interface AssetLibraryItem {
  id: string;
  name: string;
  type: AssetLibraryItemType;
  url: string | null;
  content?: string | null;
  thumbnailUrl?: string | null;
  projectName?: string;
  canvasName?: string;
  source: "project" | "canvas" | "upload" | "clipboard" | "generated" | "approved_candidate";
  originLabel: string;
  updatedAt?: string;
  description?: string | null;
  metadata?: Record<string, unknown> | null;
  tags?: string[];
}

interface AssetLibraryProps {
  mode?: "page" | "drawer" | "modal";
  title?: string;
  subtitle?: string;
  allowAddAssets?: boolean;
  refreshSignal?: number;
  extraActions?: ReactNode;
  onClose?: () => void;
  onUseAsset?: (asset: AssetLibraryItem) => void;
  onUseAssets?: (assets: AssetLibraryItem[]) => void;
}

interface LooseProjectAsset {
  id?: string;
  name?: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  sideImageUrl?: string | null;
  backImageUrl?: string | null;
  faceCloseupUrl?: string | null;
  characterSheetUrl?: string | null;
  viewType?: string | null;
  shotLabel?: string | null;
}

interface LooseProject {
  id?: string;
  name?: string;
  createdAt?: string;
  updatedAt?: string;
  characters?: Array<{
    name?: string;
    appearances?: LooseProjectAsset[];
  }>;
  scenes?: Array<{
    name?: string;
    assets?: LooseProjectAsset[];
  }>;
  props?: Array<{
    name?: string;
    assets?: LooseProjectAsset[];
  }>;
  episodes?: Array<{
    title?: string;
    number?: number;
    storyboard?: LooseProjectAsset[];
  }>;
}

interface LooseCanvasProject {
  id?: string;
  name?: string;
  updatedAt?: string;
  nodes?: Array<{
    id?: string;
    data?: {
      type?: string;
      label?: string;
      imageUrl?: string | null;
      videoUrl?: string | null;
    };
  }>;
}

const FILTERS: Array<{ id: "all" | AssetLibraryItemType; label: string }> = [
  { id: "all", label: "全部" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "document", label: "文档" },
  { id: "script", label: "剧本" },
  { id: "prompt", label: "Prompt" },
  { id: "character", label: "角色" },
  { id: "scene", label: "场景" },
  { id: "prop", label: "道具" },
  { id: "storyboard", label: "分镜" },
];

const TYPE_LABEL: Record<AssetLibraryItemType, string> = {
  image: "图片",
  video: "视频",
  audio: "音频",
  script: "剧本",
  storyboard_script: "分镜脚本",
  prompt: "Prompt",
  character: "角色",
  scene: "场景",
  prop: "道具",
  storyboard: "分镜",
  document: "文档",
  canvas: "画布",
};

const TYPE_ICON: Record<AssetLibraryItemType, typeof ImageIcon> = {
  image: ImageIcon,
  video: Film,
  audio: Film,
  script: FileText,
  storyboard_script: FileText,
  prompt: FileText,
  character: UserRound,
  scene: ImageIcon,
  prop: Package,
  storyboard: Film,
  document: FileText,
  canvas: Boxes,
};

type AssetLibraryTab = "all" | "trash";

const ASSET_UPLOAD_RULES = {
  image: {
    label: "图片",
    extensions: ["jpg", "jpeg", "png", "webp", "gif"],
    mimePrefixes: ["image/"],
    maxBytes: 50 * 1024 * 1024,
    text: "jpg/png/webp/gif，建议 50MB 内",
  },
  video: {
    label: "视频",
    extensions: ["mp4", "webm", "mov"],
    mimePrefixes: ["video/"],
    maxBytes: 1024 * 1024 * 1024,
    text: "mp4/webm/mov，建议 1GB 内",
  },
  audio: {
    label: "音频",
    extensions: ["mp3", "wav", "m4a", "aac"],
    mimePrefixes: ["audio/"],
    maxBytes: 200 * 1024 * 1024,
    text: "mp3/wav/m4a/aac，建议 200MB 内",
  },
  document: {
    label: "文档/剧本",
    extensions: ["pdf", "doc", "docx", "txt", "md"],
    mimePrefixes: [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
      "text/markdown",
    ],
    maxBytes: 100 * 1024 * 1024,
    text: "pdf/doc/docx/txt/md，建议 100MB 内",
  },
} as const;
const ASSET_UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/mp4,audio/aac,.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov,.mp3,.wav,.m4a,.aac,.pdf,.doc,.docx,.txt,.md";
const ASSET_UPLOAD_FORMAT_TEXT = "图片 50MB 内；视频 1GB 内；音频 200MB 内；PDF/Word/TXT/Markdown 100MB 内；Prompt 可粘贴或导入 .txt/.md";

function getImageLikeUrl(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function pushUnique(items: AssetLibraryItem[], item: AssetLibraryItem) {
  if (!item.url || items.some((x) => x.id === item.id)) return;
  items.push(item);
}

function collectProjectAssets(projects: LooseProject[]): AssetLibraryItem[] {
  const items: AssetLibraryItem[] = [];

  for (const project of projects || []) {
    const projectName = project.name || "未命名项目";
    const updatedAt = project.updatedAt || project.createdAt;

    for (const character of project.characters || []) {
      for (const appearance of character.appearances || []) {
        const urls = [
          ["正面", appearance.imageUrl],
          ["侧面", appearance.sideImageUrl],
          ["背面", appearance.backImageUrl],
          ["面部", appearance.faceCloseupUrl],
          ["角色表", appearance.characterSheetUrl],
        ] as const;

        for (const [view, rawUrl] of urls) {
          const url = getImageLikeUrl(rawUrl);
          if (!url) continue;
          pushUnique(items, {
            id: `character-${appearance.id}-${view}`,
            name: `${character.name || appearance.name || "角色"} · ${view}`,
            type: "character",
            url,
            projectName,
            source: "project",
            originLabel: `项目资产 / ${projectName}`,
            updatedAt,
          });
        }
      }
    }

    for (const scene of project.scenes || []) {
      for (const asset of scene.assets || []) {
        const url = getImageLikeUrl(asset.imageUrl);
        if (!url) continue;
        pushUnique(items, {
          id: `scene-${asset.id}`,
          name: `${scene.name || "场景"} · ${asset.name || asset.viewType || "画面"}`,
          type: "scene",
          url,
          projectName,
          source: "project",
          originLabel: `项目资产 / ${projectName}`,
          updatedAt,
        });
      }
    }

    for (const prop of project.props || []) {
      for (const asset of prop.assets || []) {
        const url = getImageLikeUrl(asset.imageUrl);
        if (!url) continue;
        pushUnique(items, {
          id: `prop-${asset.id}`,
          name: `${prop.name || "道具"} · ${asset.name || asset.viewType || "画面"}`,
          type: "prop",
          url,
          projectName,
          source: "project",
          originLabel: `项目资产 / ${projectName}`,
          updatedAt,
        });
      }
    }

    for (const episode of project.episodes || []) {
      for (const shot of episode.storyboard || []) {
        const imageUrl = getImageLikeUrl(shot.imageUrl);
        if (imageUrl) {
          pushUnique(items, {
            id: `storyboard-image-${shot.id}`,
            name: `${episode.title || `第 ${episode.number || ""} 集`} · ${shot.shotLabel || "分镜图"}`,
            type: "storyboard",
            url: imageUrl,
            projectName,
            source: "project",
            originLabel: `项目分镜 / ${projectName}`,
            updatedAt,
          });
        }

        const videoUrl = getImageLikeUrl(shot.videoUrl);
        if (videoUrl) {
          pushUnique(items, {
            id: `storyboard-video-${shot.id}`,
            name: `${episode.title || `第 ${episode.number || ""} 集`} · ${shot.shotLabel || "分镜视频"}`,
            type: "video",
            url: videoUrl,
            projectName,
            source: "project",
            originLabel: `项目视频 / ${projectName}`,
            updatedAt,
          });
        }
      }
    }
  }

  return items;
}

function normalizeBackendAsset(asset: AssetApiItem): AssetLibraryItem {
  return {
    id: asset.id,
    name: asset.name,
    type: asset.type as AssetLibraryItemType,
    url: asset.url,
    content: asset.content,
    thumbnailUrl: asset.thumbnailUrl,
    source: asset.source as AssetLibraryItem["source"],
    originLabel: asset.originalLocation || `${asset.source} / ${asset.scope}`,
    updatedAt: asset.updatedAt,
    description: asset.description,
    metadata: asset.metadata,
    tags: asset.tags,
  };
}

function collectCanvasAssets(canvasProjects: LooseCanvasProject[]): AssetLibraryItem[] {
  const items: AssetLibraryItem[] = [];

  for (const canvas of canvasProjects || []) {
    for (const node of canvas.nodes || []) {
      const data = node.data || {};
      if (data.type === "image") {
        const url = getImageLikeUrl(data.imageUrl);
        if (!url) continue;
        pushUnique(items, {
          id: `canvas-image-${canvas.id}-${node.id}`,
          name: data.label || canvas.name || "画布图片",
          type: "image",
          url,
          canvasName: canvas.name,
          source: "canvas",
          originLabel: `画布资产 / ${canvas.name || "未命名画布"}`,
          updatedAt: canvas.updatedAt,
        });
      }

      if (data.type === "video") {
        const url = getImageLikeUrl(data.videoUrl);
        if (!url) continue;
        pushUnique(items, {
          id: `canvas-video-${canvas.id}-${node.id}`,
          name: data.label || canvas.name || "画布视频",
          type: "video",
          url,
          canvasName: canvas.name,
          source: "canvas",
          originLabel: `画布资产 / ${canvas.name || "未命名画布"}`,
          updatedAt: canvas.updatedAt,
        });
      }
    }
  }

  return items;
}

function formatDate(date?: string) {
  if (!date) return "未知时间";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "未知时间";
  return parsed.toLocaleDateString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getSourceLabel(source: AssetLibraryItem["source"]) {
  const labels: Record<AssetLibraryItem["source"], string> = {
    project: "项目沉淀",
    canvas: "画布沉淀",
    upload: "手动上传",
    clipboard: "剪贴板",
    generated: "生成资产",
    approved_candidate: "正式入库",
  };
  return labels[source] || "资产库";
}

function formatFileSize(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "未知";
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

function getFileExtension(name: string) {
  const clean = name.split("?")[0] || "";
  const ext = clean.includes(".") ? clean.split(".").pop()?.toLowerCase() : "";
  return ext || "";
}

function inferUploadRule(file: File) {
  const ext = getFileExtension(file.name);
  return Object.values(ASSET_UPLOAD_RULES).find((rule) => {
    const extMatch = rule.extensions.includes(ext as never);
    const mimeMatch = rule.mimePrefixes.some((prefix) =>
      prefix.endsWith("/") ? file.type.startsWith(prefix) : file.type === prefix,
    );
    return extMatch || mimeMatch;
  });
}

function validateAssetUploadFile(file: File) {
  const rule = inferUploadRule(file);
  if (!rule) {
    return `${file.name} 格式不支持。${ASSET_UPLOAD_FORMAT_TEXT}`;
  }
  if (file.size > rule.maxBytes) {
    return `${file.name} 超过${rule.label}限制（${formatFileSize(rule.maxBytes)}）`;
  }
  return null;
}

function canEditAsset(asset: AssetLibraryItem) {
  return ["upload", "clipboard", "approved_candidate"].includes(asset.source);
}

function getAssetOwnerLabel(asset: AssetLibraryItem, fallbackOwner?: string | null) {
  if (canEditAsset(asset) && fallbackOwner) return fallbackOwner;
  return "个人用户";
}

function getAssetState(asset: Pick<AssetLibraryItem, "source">) {
  if (asset.source === "project" || asset.source === "canvas" || asset.source === "generated") {
    return {
      label: "引用资产",
      description: "来自项目或画布的聚合展示，尚未转为正式资产",
      className: "border-amber-100/18 bg-amber-100/[0.07] text-amber-50/72",
    };
  }
  return {
    label: "正式资产",
    description: "已写入资产库，可编辑名称、描述和标签",
    className: "border-emerald-100/18 bg-emerald-100/[0.07] text-emerald-50/72",
  };
}

function isImageAsset(asset: Pick<AssetLibraryItem, "type" | "url" | "thumbnailUrl">) {
  if (asset.type === "image" || asset.type === "character" || asset.type === "scene" || asset.type === "prop" || asset.type === "storyboard") {
    return true;
  }
  return /\.(png|jpe?g|webp|gif|bmp|svg)(\?|$)/i.test(asset.url || asset.thumbnailUrl || "");
}

function isPdfAsset(asset: Pick<AssetLibraryItem, "url" | "metadata">) {
  const mimeType = typeof asset.metadata?.mimeType === "string" ? asset.metadata.mimeType : "";
  return mimeType.includes("pdf") || /\.pdf(\?|$)/i.test(asset.url || "");
}

function getMetadataString(metadata: Record<string, unknown> | null | undefined, keys: string[]) {
  for (const key of keys) {
    const value = metadata?.[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "boolean") return value ? "有" : "无";
  }
  return null;
}

function getMetadataNumber(metadata: Record<string, unknown> | null | undefined, keys: string[]) {
  for (const key of keys) {
    const value = metadata?.[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function formatAspectRatio(width: number | null, height: number | null) {
  if (!width || !height) return "未知";
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(width, height);
  return `${Math.round(width / divisor)}:${Math.round(height / divisor)}`;
}

function getAssetDimensionLabel(
  asset: AssetLibraryItem,
  dimensions?: { width: number; height: number } | null,
) {
  const width = dimensions?.width || getMetadataNumber(asset.metadata, ["width", "imageWidth", "naturalWidth"]);
  const height = dimensions?.height || getMetadataNumber(asset.metadata, ["height", "imageHeight", "naturalHeight"]);
  return width && height ? `${width} x ${height}` : "分辨率未知";
}

export function AssetLibrary({
  mode = "page",
  title = "资产库",
  subtitle = "统一查看项目生成资产、画布素材和上传内容，后续团队空间也复用这一套入口。",
  allowAddAssets = false,
  refreshSignal = 0,
  extraActions,
  onClose,
  onUseAsset,
  onUseAssets,
}: AssetLibraryProps) {
  const { user } = useAuth();
  const [items, setItems] = useState<AssetLibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | AssetLibraryItemType>("all");
  const [activeTab, setActiveTab] = useState<AssetLibraryTab>("all");
  const [cardColumns, setCardColumns] = useState(8);
  const [selectedAsset, setSelectedAsset] = useState<AssetLibraryItem | null>(null);
  const [hoveredAsset, setHoveredAsset] = useState<AssetLibraryItem | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<string>>(() => new Set());
  const [archivedItems, setArchivedItems] = useState<AssetLibraryItem[]>([]);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const isDrawer = mode === "drawer";
  const isModal = mode === "modal";
  const isEmbedded = isDrawer || isModal;
  const canAddAssets = !isEmbedded || allowAddAssets;
  const currentOwnerLabel = user?.nickname || user?.email || null;
  const cardScale = isEmbedded ? 1 : Number((4 / cardColumns).toFixed(3));
  const assetGridGap = `${Math.max(10, 16 * cardScale)}px`;

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [backendAssets, archivedAssets, projectSummaries, canvasProjects] = await Promise.all([
        api.listAssets(),
        isEmbedded ? Promise.resolve([]) : api.listArchivedAssets(),
        api.getProjects(),
        api.listCanvasProjects(),
      ]);
      setArchivedItems(archivedAssets.map(normalizeBackendAsset));
      const projects = await Promise.all(
        (projectSummaries as LooseProject[])
          .filter((project) => project.id)
          .map((project) => api.getProject(project.id!)),
      );
      setItems([
        ...backendAssets.map(normalizeBackendAsset),
        ...collectProjectAssets(projects),
        ...collectCanvasAssets(canvasProjects as LooseCanvasProject[]),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "资产库加载失败");
    } finally {
      setLoading(false);
    }
  }, [isEmbedded]);

  useEffect(() => {
    void Promise.resolve().then(loadAssets);
  }, [loadAssets, refreshSignal]);

  const openAssetPreview = useCallback((asset: AssetLibraryItem) => {
    setSelectedAsset(asset);
  }, []);

  const closeAssetPreview = useCallback(() => {
    setSelectedAsset(null);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      if (event.code === "Space") {
        if (!selectedAsset && !hoveredAsset) return;
        event.preventDefault();
        if (selectedAsset) {
          closeAssetPreview();
        } else if (hoveredAsset) {
          openAssetPreview(hoveredAsset);
        }
      }
      if (event.key === "Escape" && selectedAsset) {
        event.preventDefault();
        closeAssetPreview();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeAssetPreview, hoveredAsset, openAssetPreview, selectedAsset]);

  const handleUpdateAsset = useCallback(
    async (asset: AssetLibraryItem, data: { name: string; description: string; tags: string[] }) => {
      const updated = await api.updateAsset(asset.id, {
        name: data.name,
        description: data.description || null,
        tags: data.tags,
      });
      const normalized = normalizeBackendAsset(updated);
      setSelectedAsset(normalized);
      setItems((prev) => prev.map((item) => (item.id === normalized.id ? normalized : item)));
      await loadAssets();
    },
    [loadAssets],
  );

  const uploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      for (const file of files) {
        const validationError = validateAssetUploadFile(file);
        if (validationError) {
          throw new Error(validationError);
        }
        await api.uploadAsset(file, { name: file.name });
      }
      await loadAssets();
    },
    [loadAssets],
  );

  const createClipboardAsset = useCallback(async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const asset = await api.createAsset({
      name: trimmed.startsWith("http") ? "剪贴板链接" : "剪贴板文本",
      type: "document",
      content: trimmed,
      source: "clipboard",
      scope: "personal",
      originalLocation: "剪贴板",
      metadata: {
        pastedAt: new Date().toISOString(),
        kind: trimmed.startsWith("http") ? "url" : "text",
      },
    });
    setItems((prev) => [normalizeBackendAsset(asset), ...prev]);
  }, []);

  useEffect(() => {
    if (!canAddAssets) return;
    const handlePaste = async (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;

      const files = Array.from(event.clipboardData?.files || []);
      if (files.length > 0) {
        event.preventDefault();
        await uploadFiles(files);
        return;
      }

      const text = event.clipboardData?.getData("text/plain")?.trim();
      if (!text) return;
      event.preventDefault();
      await createClipboardAsset(text);
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [canAddAssets, createClipboardAsset, uploadFiles]);

  const filteredItems = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return items
      .filter((item) => filter === "all" || item.type === filter)
      .filter((item) => {
        if (!keyword) return true;
        return [item.name, item.originLabel, item.projectName, item.canvasName]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(keyword));
      })
      .sort((a, b) => {
        const left = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const right = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return right - left;
      });
  }, [filter, items, query]);

  const filteredArchivedItems = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return archivedItems
      .filter((item) => filter === "all" || item.type === filter)
      .filter((item) => {
        if (!keyword) return true;
        return [item.name, item.originLabel, item.projectName, item.canvasName]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(keyword));
      })
      .sort((a, b) => {
        const left = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const right = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return right - left;
      });
  }, [archivedItems, filter, query]);

  const visibleSelectableItems = useMemo(() => {
    if (!isEmbedded && activeTab === "trash") return filteredArchivedItems;
    return filteredItems;
  }, [activeTab, filteredArchivedItems, filteredItems, isEmbedded]);

  const selectedItems = useMemo(
    () => visibleSelectableItems.filter((item) => selectedAssetIds.has(item.id)),
    [selectedAssetIds, visibleSelectableItems],
  );
  const bulkBarVisible = selectionMode || selectedAssetIds.size > 0;

  const selectedUsableItems = useMemo(
    () => selectedItems.filter((item) => !!item.url && (isImageAsset(item) || item.type === "video")),
    [selectedItems],
  );

  const clearSelection = useCallback(() => {
    setSelectedAssetIds(new Set());
  }, []);

  const toggleSelectionMode = useCallback(() => {
    setSelectionMode((value) => {
      if (value) clearSelection();
      return !value;
    });
  }, [clearSelection]);

  const toggleAssetSelection = useCallback((asset: AssetLibraryItem) => {
    setSelectedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(asset.id)) {
        next.delete(asset.id);
      } else {
        next.add(asset.id);
      }
      return next;
    });
  }, []);

  const selectAllVisible = useCallback(() => {
    setSelectedAssetIds(new Set(visibleSelectableItems.map((item) => item.id)));
  }, [visibleSelectableItems]);

  const handleRestoreAsset = useCallback(
    async (asset: AssetLibraryItem) => {
      try {
        await api.restoreAsset(asset.id);
        await loadAssets();
      } catch (err) {
        setError(err instanceof Error ? err.message : "资产恢复失败");
      }
    },
    [loadAssets],
  );

  const handleArchiveAsset = useCallback(
    async (asset: AssetLibraryItem) => {
      try {
        await api.archiveAsset(asset.id);
        setSelectedAsset(null);
        await loadAssets();
      } catch (err) {
        setError(err instanceof Error ? err.message : "资产归档失败");
      }
    },
    [loadAssets],
  );

  const handleArchiveSelectedAssets = useCallback(async () => {
    if (selectedItems.length === 0) return;
    try {
      await Promise.all(selectedItems.map((asset) => api.archiveAsset(asset.id)));
      clearSelection();
      setSelectionMode(false);
      await loadAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量移入回收站失败");
    }
  }, [clearSelection, loadAssets, selectedItems]);

  const handleRestoreSelectedAssets = useCallback(async () => {
    if (selectedItems.length === 0) return;
    try {
      await Promise.all(selectedItems.map((asset) => api.restoreAsset(asset.id)));
      clearSelection();
      setSelectionMode(false);
      await loadAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "批量恢复失败");
    }
  }, [clearSelection, loadAssets, selectedItems]);

  const handleUseSelectedAssets = useCallback(() => {
    if (selectedUsableItems.length === 0) return;
    if (onUseAssets) {
      onUseAssets(selectedUsableItems);
    } else {
      selectedUsableItems.forEach((asset) => onUseAsset?.(asset));
    }
    clearSelection();
    setSelectionMode(false);
  }, [clearSelection, onUseAsset, onUseAssets, selectedUsableItems]);

  return (
    <section
      className={
        isDrawer
          ? "flex h-full flex-col text-white"
          : isModal
            ? "flex h-full min-h-0 flex-col text-white"
          : "agv-workbench-shell text-white"
      }
    >
      <header className={isEmbedded ? "border-b border-white/10 px-5 py-5" : "mb-4"}>
        {isEmbedded && (
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.42em] text-cyan-100/48">
                <Boxes className="h-4 w-4" />
                Asset Library
              </div>
              <h1 className="text-2xl font-semibold tracking-wide">{title}</h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-white/46">{subtitle}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {extraActions}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.055] text-white/54 transition hover:border-white/18 hover:bg-white/[0.085] hover:text-white"
                  aria-label="关闭资产库"
                  title="关闭资产库"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}

        {!isEmbedded && (
          <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.36em] text-cyan-100/48">
            <Boxes className="h-3.5 w-3.5" />
            Asset Library
          </div>
        )}

        <div className="flex flex-col gap-2">
          <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
            <div className="relative w-[240px] min-w-[220px] flex-none 2xl:w-[300px]">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/34" />
              <input
                value={query}
                onChange={(event) => {
                  clearSelection();
                  setSelectionMode(false);
                  setQuery(event.target.value);
                }}
                placeholder="搜索资产、项目或画布"
                className="h-9 w-full rounded-full border border-white/10 bg-white/[0.055] pl-9 pr-4 text-xs text-white/82 outline-none transition placeholder:text-white/28 focus:border-cyan-100/28 focus:bg-white/[0.075]"
              />
            </div>
            {!isEmbedded && (
              <div className="flex shrink-0 items-center gap-1.5">
              {[
                { id: "all" as const, label: "全部资产", count: items.length },
                { id: "trash" as const, label: "回收站", count: archivedItems.length },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    clearSelection();
                    setSelectionMode(false);
                    setActiveTab(tab.id);
                  }}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition ${
                    activeTab === tab.id
                      ? "border-cyan-100/30 bg-cyan-100/[0.13] text-cyan-50"
                      : "border-white/10 bg-white/[0.04] text-white/48 hover:border-white/18 hover:text-white/76"
                  }`}
                >
                  {tab.label}
                  <span className="rounded-full border border-white/10 bg-black/18 px-1.5 py-0.5 text-[10px] text-white/46">
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          )}
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {canAddAssets && (
              <button
                type="button"
                onClick={() => setUploadDialogOpen(true)}
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-3.5 text-xs font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18]"
              >
                <Upload className="h-3.5 w-3.5" />
                添加资产
              </button>
            )}
              <button
                type="button"
                onClick={toggleSelectionMode}
                className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition ${
                  selectionMode
                    ? "border-cyan-100/30 bg-cyan-100/[0.13] text-cyan-50"
                    : "border-white/10 bg-white/[0.04] text-white/52 hover:border-white/18 hover:text-white/76"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {selectionMode || selectedAssetIds.size > 0 ? "退出选择" : "多选"}
              </button>
              {!isEmbedded && (
                <label className="flex h-9 items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-[11px] font-medium text-white/46">
                  <span>缩放</span>
                  <input
                    type="range"
                    min={8}
                    max={15}
                    step={1}
                    value={cardColumns}
                    onChange={(event) => setCardColumns(Number(event.target.value))}
                    className="h-1 w-20 accent-cyan-200"
                    aria-label="调整资产卡片列数"
                  />
                  <span className="min-w-7 text-right text-[11px] text-cyan-50/70">{cardColumns}列</span>
                </label>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  clearSelection();
                  setSelectionMode(false);
                  setFilter(item.id);
                }}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  filter === item.id
                    ? "border-cyan-100/30 bg-cyan-100/[0.13] text-cyan-50"
                    : "border-white/10 bg-white/[0.04] text-white/48 hover:border-white/18 hover:text-white/76"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <div className={isEmbedded ? "min-h-0 flex-1 overflow-y-auto px-5 py-5" : "flex-1"}>
        {bulkBarVisible && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-cyan-100/14 bg-cyan-100/[0.055] px-4 py-3">
            <div className="text-sm text-white/62">
              已选择 <span className="font-semibold text-cyan-50">{selectedItems.length}</span> 项
              {isEmbedded && selectedItems.length > selectedUsableItems.length && (
                <span className="ml-2 text-xs text-white/34">仅图片/视频可插入画布</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={selectAllVisible}
                disabled={visibleSelectableItems.length === 0}
                className="rounded-full border border-white/10 bg-white/[0.045] px-3.5 py-2 text-xs font-medium text-white/58 transition hover:bg-white/[0.075] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                全选当前列表
              </button>
              <button
                type="button"
                onClick={clearSelection}
                disabled={selectedItems.length === 0}
                className="rounded-full border border-white/10 bg-white/[0.045] px-3.5 py-2 text-xs font-medium text-white/58 transition hover:bg-white/[0.075] hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                清空
              </button>
              {isEmbedded ? (
                <button
                  type="button"
                  onClick={handleUseSelectedAssets}
                  disabled={selectedUsableItems.length === 0}
                  className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-3.5 py-2 text-xs font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-white/28"
                >
                  插入选中 {selectedUsableItems.length > 0 ? selectedUsableItems.length : ""}
                </button>
              ) : activeTab === "trash" ? (
                <button
                  type="button"
                  onClick={() => void handleRestoreSelectedAssets()}
                  disabled={selectedItems.length === 0}
                  className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-3.5 py-2 text-xs font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-white/28"
                >
                  批量还原
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleArchiveSelectedAssets()}
                  disabled={selectedItems.length === 0}
                  className="rounded-full border border-red-200/16 bg-red-500/[0.065] px-3.5 py-2 text-xs font-medium text-red-100/72 transition hover:bg-red-500/[0.12] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-white/28"
                >
                  移入回收站
                </button>
              )}
            </div>
          </div>
        )}
        {loading && (
          <div className="flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-[28px] border border-white/10 bg-white/[0.035]">
            <Loader2 className="h-8 w-8 animate-spin text-cyan-100/70" />
            <span className="text-sm text-white/46">正在整理资产...</span>
          </div>
        )}

        {!loading && error && (
          <div className="flex min-h-[320px] flex-col items-center justify-center gap-4 rounded-[28px] border border-red-300/15 bg-red-500/[0.045] text-center">
            <Archive className="h-9 w-9 text-red-200/60" />
            <div>
              <p className="text-sm font-medium text-red-100/82">资产库加载失败</p>
              <p className="mt-2 text-xs text-red-100/48">{error}</p>
            </div>
            <button
              type="button"
              onClick={loadAssets}
              className="rounded-full border border-red-100/20 px-4 py-2 text-xs text-red-50/76 transition hover:bg-red-100/10"
            >
              重新加载
            </button>
          </div>
        )}

        {!loading && !error && activeTab === "trash" && !isEmbedded && filteredArchivedItems.length > 0 && (
          <div
            className="grid"
            style={{ gridTemplateColumns: `repeat(${cardColumns}, minmax(0, 1fr))`, gap: assetGridGap }}
          >
            {filteredArchivedItems.map((item) => (
              <ScaledAssetCard key={item.id} scale={cardScale}>
                <div className="overflow-hidden rounded-[20px] border border-white/10 bg-white/[0.035]">
                  <AssetCard
                    item={item}
                    fallbackOwner={currentOwnerLabel}
                    onSelect={openAssetPreview}
                    onHover={setHoveredAsset}
                    selectionMode={selectionMode}
                    selected={selectedAssetIds.has(item.id)}
                    onToggleSelect={toggleAssetSelection}
                  />
                  <button
                    type="button"
                    onClick={() => void handleRestoreAsset(item)}
                    className="mb-3 ml-3 inline-flex items-center gap-2 rounded-full border border-cyan-100/20 bg-cyan-100/[0.09] px-3 py-1.5 text-xs font-medium text-cyan-50/76 transition hover:bg-cyan-100/[0.15]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    还原资产
                  </button>
                </div>
              </ScaledAssetCard>
            ))}
          </div>
        )}

        {!loading && !error && ((activeTab === "all" || isEmbedded) ? filteredItems.length === 0 : filteredArchivedItems.length === 0) && (
          <div className="flex min-h-[360px] flex-col items-center justify-center rounded-[28px] border border-dashed border-white/12 bg-white/[0.03] text-center">
            <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-white/10 bg-white/[0.055]">
              {activeTab === "trash" && !isEmbedded ? (
                <Archive className="h-8 w-8 text-white/30" />
              ) : (
                <Boxes className="h-8 w-8 text-white/30" />
              )}
            </div>
            <h2 className="text-lg font-medium text-white/76">
              {activeTab === "trash" && !isEmbedded
                  ? "回收站为空"
                  : "暂无可用资产"}
            </h2>
            <p className="mt-3 max-w-md text-sm leading-6 text-white/40">
              {activeTab === "trash" && !isEmbedded
                  ? "被归档的资产会在这里保留，可按类型筛选并恢复。"
                  : "项目生成的角色、场景、道具、分镜，以及画布上传或生成的图片视频，后续都会汇入这里。"}
            </p>
          </div>
        )}

        {!loading && !error && (activeTab === "all" || isEmbedded) && filteredItems.length > 0 && (
          <div
            className={isDrawer ? "grid grid-cols-1 gap-3" : "grid"}
            style={
              isDrawer
                ? undefined
                : isModal
                  ? { gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "16px" }
                : {
                    gridTemplateColumns: `repeat(${cardColumns}, minmax(0, 1fr))`,
                    gap: assetGridGap,
                  }
            }
          >
            {filteredItems.map((item) => (
              isEmbedded ? (
                <AssetCard
                  key={item.id}
                  item={item}
                  compact={isDrawer}
                  fallbackOwner={currentOwnerLabel}
                  onUseAsset={onUseAsset}
                  onSelect={openAssetPreview}
                  onHover={setHoveredAsset}
                  onArchiveAsset={!isEmbedded ? handleArchiveAsset : undefined}
                  selectionMode={selectionMode}
                  selected={selectedAssetIds.has(item.id)}
                  onToggleSelect={toggleAssetSelection}
                />
              ) : (
                <ScaledAssetCard key={item.id} scale={cardScale}>
                  <AssetCard
                    item={item}
                    fallbackOwner={currentOwnerLabel}
                    onUseAsset={onUseAsset}
                    onSelect={openAssetPreview}
                    onHover={setHoveredAsset}
                    onArchiveAsset={handleArchiveAsset}
                    selectionMode={selectionMode}
                    selected={selectedAssetIds.has(item.id)}
                    onToggleSelect={toggleAssetSelection}
                  />
                </ScaledAssetCard>
              )
            ))}
          </div>
        )}
      </div>
      {selectedAsset && (
        <AssetQuickLook
          key={selectedAsset.id}
          asset={selectedAsset}
          fallbackOwner={currentOwnerLabel}
          onClose={closeAssetPreview}
          onUseAsset={onUseAsset}
          onUpdateAsset={handleUpdateAsset}
          onArchiveAsset={!isEmbedded ? handleArchiveAsset : undefined}
        />
      )}
      {uploadDialogOpen && canAddAssets && (
        <AssetUploadDialog
          onClose={() => setUploadDialogOpen(false)}
          onUploadFiles={uploadFiles}
          onCreateClipboardAsset={createClipboardAsset}
        />
      )}
    </section>
  );
}

function AssetUploadDialog({
  onClose,
  onUploadFiles,
  onCreateClipboardAsset,
}: {
  onClose: () => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  onCreateClipboardAsset: (text: string) => Promise<void>;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [clipboardText, setClipboardText] = useState("");
  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const handleFiles = (files: File[]) => {
    if (files.length === 0) return;
    const invalid = files.map(validateAssetUploadFile).find(Boolean);
    setDialogError(invalid || null);
    const validFiles = files.filter((file) => !validateAssetUploadFile(file));
    if (validFiles.length === 0) return;
    setSelectedFiles((prev) => {
      const merged = [...prev];
      for (const file of validFiles) {
        const exists = merged.some(
          (item) =>
            item.name === file.name &&
            item.size === file.size &&
            item.lastModified === file.lastModified,
        );
        if (!exists) merged.push(file);
      }
      return merged;
    });
  };

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    handleFiles(files);
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragActive(false);
    handleFiles(Array.from(event.dataTransfer.files || []));
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const files = Array.from(event.clipboardData.files || []);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    handleFiles(files);
  };

  const handleConfirm = async () => {
    const text = clipboardText.trim();
    const invalid = selectedFiles.map(validateAssetUploadFile).find(Boolean);
    if (invalid) {
      setDialogError(invalid);
      return;
    }
    if (selectedFiles.length === 0 && !text) {
      setDialogError("请先选择文件，或粘贴文本/链接");
      return;
    }
    setUploading(true);
    setDialogError(null);
    try {
      if (selectedFiles.length > 0) {
        await onUploadFiles(selectedFiles);
      }
      if (text) {
        await onCreateClipboardAsset(text);
      }
      onClose();
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : "资产添加失败");
    } finally {
      setUploading(false);
    }
  };

  const removeSelectedFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, itemIndex) => itemIndex !== index));
  };

  const hasPendingContent = selectedFiles.length > 0 || clipboardText.trim().length > 0;

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/72 p-6 text-white backdrop-blur-md">
      <button
        type="button"
        aria-label="关闭添加资产遮罩"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <section
        className="relative flex h-[min(760px,calc(100vh-48px))] w-[min(980px,calc(100vw-48px))] flex-col overflow-hidden rounded-[30px] border border-white/12 bg-[#07090d]/96 shadow-[0_30px_110px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-2xl"
        style={{ transform: "scale(0.56)" }}
      >
        <header className="flex items-center justify-between gap-5 border-b border-white/10 px-5 py-3">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.36em] text-cyan-100/48">
              <Upload className="h-3.5 w-3.5" />
              Add Assets
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.045] text-white/48 transition hover:bg-white/[0.075] hover:text-white"
            aria-label="关闭添加资产"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={handleFileInput}
            accept={ASSET_UPLOAD_ACCEPT}
          />

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div
              onDrop={handleDrop}
              onPaste={handlePaste}
              onDragOver={(event) => {
                event.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              tabIndex={0}
              className={`flex min-h-[300px] flex-col items-center justify-center rounded-[26px] border border-dashed p-8 text-center outline-none transition ${
                dragActive
                  ? "border-cyan-100/42 bg-cyan-100/[0.09]"
                  : "border-white/14 bg-white/[0.035] hover:border-cyan-100/24 hover:bg-white/[0.055]"
              }`}
            >
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-cyan-100/20 bg-cyan-100/[0.09] text-cyan-50">
                <Upload className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-semibold text-white/84">拖拽或粘贴文件到这里</h3>
              <p className="mt-3 max-w-md text-sm leading-6 text-white/42">
                {ASSET_UPLOAD_FORMAT_TEXT}
              </p>
              <div className="mt-5 grid w-full max-w-xl gap-2 text-left sm:grid-cols-2">
                {Object.values(ASSET_UPLOAD_RULES).map((rule) => (
                  <div
                    key={rule.label}
                    className="rounded-[14px] border border-white/10 bg-black/16 px-3 py-2 text-xs leading-5 text-white/42"
                  >
                    <span className="font-medium text-white/62">{rule.label}</span>
                    <span className="ml-2">{rule.text}</span>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-6 inline-flex items-center gap-2 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-5 py-2.5 text-sm font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18]"
              >
                <Upload className="h-4 w-4" />
                选择本地文件
              </button>
            </div>

            <aside className="space-y-4">
              <div className="rounded-[22px] border border-white/10 bg-white/[0.04] p-4">
                <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-white/78">
                  <Copy className="h-4 w-4 text-cyan-100/58" />
                  粘贴文本或链接
                </div>
                <textarea
                  value={clipboardText}
                  onChange={(event) => setClipboardText(event.target.value)}
                  placeholder="可粘贴 Prompt、剧本文字、参考链接..."
                  rows={6}
                  className="w-full resize-none rounded-[16px] border border-white/10 bg-black/22 px-3 py-3 text-sm leading-6 text-white/76 outline-none transition placeholder:text-white/26 focus:border-cyan-100/28"
                />
              </div>

              <div className="rounded-[22px] border border-white/10 bg-white/[0.035] p-4">
                <div className="mb-3 text-sm font-semibold text-white/76">待确认资产</div>
                {selectedFiles.length === 0 && !clipboardText.trim() ? (
                  <p className="text-xs leading-5 text-white/36">选择文件或粘贴文本后，在这里确认本次要添加的内容。</p>
                ) : (
                  <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
                    {selectedFiles.map((file, index) => (
                      <div
                        key={`${file.name}-${file.size}-${file.lastModified}`}
                        className="flex items-center justify-between gap-3 rounded-full border border-white/10 bg-black/22 px-3 py-2 text-xs"
                      >
                        <span className="min-w-0 truncate text-white/58" title={file.name}>
                          {file.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeSelectedFile(index)}
                          className="shrink-0 text-white/34 transition hover:text-white/76"
                          aria-label={`移除 ${file.name}`}
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                    {clipboardText.trim() && (
                      <div className="rounded-[16px] border border-white/10 bg-black/22 px-3 py-2 text-xs">
                        <div className="mb-1 flex items-center justify-between gap-3">
                          <span className="text-white/58">剪贴板文本</span>
                          <button
                            type="button"
                            onClick={() => setClipboardText("")}
                            className="shrink-0 text-white/34 transition hover:text-white/76"
                            aria-label="清空剪贴板文本"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <p className="line-clamp-2 text-white/34">{clipboardText.trim()}</p>
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => void handleConfirm()}
                  disabled={!hasPendingContent || uploading}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-4 py-2.5 text-xs font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-white/28"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      正在添加
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      确认添加
                    </>
                  )}
                </button>
              </div>
            </aside>
          </div>

          {dialogError && (
            <div className="mt-4 rounded-full border border-red-300/16 bg-red-500/[0.055] px-4 py-2 text-xs text-red-100/76">
              {dialogError}
            </div>
          )}
        </div>
      </section>
    </div>,
    document.body,
  );
}

function AssetMetaIcon({
  icon: Icon,
  label,
  className = "border-white/10 bg-white/[0.035] text-white/44",
  compact = false,
}: {
  icon: typeof ImageIcon;
  label: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <span
      className={`group/meta relative inline-flex shrink-0 items-center justify-center rounded-full border ${compact ? "h-6 w-6" : "h-7 w-7"} ${className}`}
      title={label}
      aria-label={label}
    >
      <Icon className={compact ? "h-3 w-3" : "h-3.5 w-3.5"} />
      <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-2 hidden max-w-[260px] -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#080b10]/95 px-2.5 py-1.5 text-[11px] font-medium text-white/72 shadow-lg backdrop-blur-xl group-hover/meta:inline-flex">
        {label}
      </span>
    </span>
  );
}

function ScaledAssetCard({
  scale,
  children,
}: {
  scale: number;
  children: ReactNode;
}) {
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [contentHeight, setContentHeight] = useState(0);
  const safeScale = Math.min(1, Math.max(0.25, scale));

  useLayoutEffect(() => {
    const element = contentRef.current;
    if (!element) return;
    const updateHeight = () => setContentHeight(element.offsetHeight);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(element);
    return () => observer.disconnect();
  }, [children, safeScale]);

  return (
    <div
      className="relative min-w-0"
      style={{
        height: contentHeight ? contentHeight * safeScale : 280 * safeScale,
      }}
    >
      <div
        ref={contentRef}
        className="absolute left-0 top-0"
        style={{
          width: `${100 / safeScale}%`,
          transform: `scale(${safeScale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  );
}

function AssetCard({
  item,
  compact,
  fallbackOwner,
  onUseAsset,
  onSelect,
  onHover,
  onArchiveAsset,
  selectionMode = false,
  selected = false,
  onToggleSelect,
}: {
  item: AssetLibraryItem;
  compact?: boolean;
  fallbackOwner?: string | null;
  onUseAsset?: (asset: AssetLibraryItem) => void;
  onSelect?: (asset: AssetLibraryItem) => void;
  onHover?: (asset: AssetLibraryItem | null) => void;
  onArchiveAsset?: (asset: AssetLibraryItem) => Promise<void>;
  selectionMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (asset: AssetLibraryItem) => void;
}) {
  const Icon = TYPE_ICON[item.type];
  const isVideo = item.type === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(item.url || "");
  const isImage = isImageAsset(item);
  const canUse = !!item.url && (isImage || item.type === "video");
  const previewUrl = item.thumbnailUrl || item.url;
  const assetState = getAssetState(item);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const metadataWidth = getMetadataNumber(item.metadata, ["width", "imageWidth", "naturalWidth"]);
  const metadataHeight = getMetadataNumber(item.metadata, ["height", "imageHeight", "naturalHeight"]);
  const displayDimensions = imageDimensions || (metadataWidth && metadataHeight ? { width: metadataWidth, height: metadataHeight } : null);
  const fileSize = formatFileSize(item.metadata?.size);
  const dimensionLabel = isImage ? getAssetDimensionLabel(item, displayDimensions) : TYPE_LABEL[item.type];
  const ownerLabel = getAssetOwnerLabel(item, fallbackOwner);
  const SourceIcon = item.source === "upload" || item.source === "clipboard" ? Upload : Sparkles;
  const StateIcon = assetState.label === "正式资产" ? CheckCircle2 : ExternalLink;
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <article
      tabIndex={0}
      onClick={() => {
        if (selectionMode) {
          onToggleSelect?.(item);
          return;
        }
        onSelect?.(item);
      }}
      onMouseEnter={() => onHover?.(item)}
      onMouseLeave={() => onHover?.(null)}
      onFocus={() => onHover?.(item)}
      onBlur={() => onHover?.(null)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          if (selectionMode) onToggleSelect?.(item);
          else onSelect?.(item);
        }
        if (event.code === "Space") {
          event.preventDefault();
          if (selectionMode) onToggleSelect?.(item);
          else onSelect?.(item);
        }
      }}
      className={`group min-w-0 w-full cursor-pointer break-inside-avoid overflow-hidden border border-white/10 bg-white/[0.045] shadow-[0_18px_54px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.08)] outline-none backdrop-blur-2xl transition hover:-translate-y-0.5 hover:border-cyan-100/24 hover:bg-white/[0.065] focus:border-cyan-100/28 ${
        compact ? "rounded-[24px]" : "rounded-[18px]"
      } ${selected ? "border-cyan-100/38 bg-cyan-100/[0.075] ring-1 ring-cyan-100/24" : ""}`}
    >
      <div className={compact ? "grid grid-cols-[116px_1fr] gap-0" : ""}>
        <div
          className={compact ? "relative h-full min-h-[118px] overflow-hidden border-r border-white/10" : "relative aspect-[4/3] overflow-hidden border-b border-white/10"}
          style={!compact && isImage && displayDimensions
            ? { aspectRatio: `${displayDimensions.width} / ${displayDimensions.height}` }
            : undefined}
        >
          {onToggleSelect && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onToggleSelect?.(item);
              }}
              className={`absolute left-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-xl transition ${
                selected
                  ? "border-cyan-100/34 bg-cyan-100/[0.18] text-cyan-50"
                  : "border-white/14 bg-black/28 text-white/0 opacity-55 hover:bg-black/42 hover:opacity-100"
              }`}
              aria-label={selected ? "取消选择资产" : "选择资产"}
              title={selected ? "取消选择" : "选择资产"}
            >
              {selected && <CheckCircle2 className="h-4 w-4" />}
            </button>
          )}
          {isVideo && item.url ? (
            <video
              src={item.url}
              className="h-full w-full object-cover opacity-82"
              muted
              playsInline
            />
          ) : isImage && previewUrl ? (
            <img
              src={previewUrl}
              alt={item.name}
              loading="lazy"
              onLoad={(event) => {
                setImageDimensions({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                });
              }}
              className="h-full w-full object-cover opacity-82 transition duration-300 group-hover:scale-[1.02] group-hover:opacity-100"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_50%_0%,rgba(103,232,249,0.08),transparent_55%),rgba(255,255,255,0.025)] px-4 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.055]">
                <Icon className="h-6 w-6 text-cyan-100/48" />
              </div>
              <div className="max-w-full truncate text-xs font-medium text-white/48">
                {TYPE_LABEL[item.type]}
              </div>
            </div>
          )}
          {!onUseAsset && (
            <span className="pointer-events-none absolute right-3 top-3 inline-flex translate-y-1 items-center rounded-full border border-white/12 bg-black/42 px-2.5 py-1 text-[10px] font-medium text-white/58 opacity-0 shadow-[0_10px_28px_rgba(0,0,0,0.22)] backdrop-blur-xl transition duration-150 group-hover:translate-y-0 group-hover:opacity-100">
              Space 预览
            </span>
          )}
        </div>
        <div className={compact ? "min-w-0 p-4" : "min-w-0 p-3"}>
          <h3 className="line-clamp-1 text-sm font-semibold text-white/84">
            {item.name}
          </h3>
          <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] text-white/48">
            <span
              className="inline-flex min-w-0 items-center gap-1.5 truncate rounded-full border border-white/10 bg-white/[0.035] px-2 py-1"
              title={`分辨率：${dimensionLabel}`}
            >
              <ImageIcon className="h-3 w-3 shrink-0 text-cyan-100/42" />
              <span className="truncate">{dimensionLabel}</span>
            </span>
            <span
              className="inline-flex min-w-0 items-center gap-1.5 truncate rounded-full border border-white/10 bg-white/[0.035] px-2 py-1"
              title={`文件大小：${fileSize}`}
            >
              <Package className="h-3 w-3 shrink-0 text-cyan-100/42" />
              <span className="truncate">{fileSize}</span>
            </span>
          </div>
          <div className={compact ? "mt-4 flex items-center justify-between gap-3" : "mt-2 flex items-center justify-between gap-2"}>
            <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
              <AssetMetaIcon icon={Icon} label={`类型：${TYPE_LABEL[item.type]}`} />
              <AssetMetaIcon
                icon={StateIcon}
                label={`状态：${assetState.label}。${assetState.description}`}
                className={assetState.className}
              />
              <AssetMetaIcon
                icon={SourceIcon}
                label={`来源：${getSourceLabel(item.source)}`}
                className="border-cyan-100/14 bg-cyan-100/[0.055] text-cyan-100/54"
              />
              <AssetMetaIcon icon={UserRound} label={`上传人：${ownerLabel}`} />
              <span
                className="inline-flex h-7 shrink-0 items-center rounded-full border border-white/10 bg-white/[0.035] px-2 text-[10px] text-white/38"
                title={`更新时间：${formatDate(item.updatedAt)}`}
              >
                {formatDate(item.updatedAt)}
              </span>
            </div>
            {onUseAsset && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onUseAsset(item);
                }}
                disabled={!canUse}
                className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.11] px-3 py-1.5 text-xs font-medium text-cyan-50/82 transition hover:bg-cyan-100/[0.16] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-white/28"
              >
                插入画布
              </button>
            )}
            {!onUseAsset && onArchiveAsset && !selectionMode && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    setMenuOpen((value) => !value);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/[0.035] text-white/38 transition hover:bg-white/[0.075] hover:text-white/72"
                  title="更多操作"
                  aria-label="更多操作"
                >
                  <MoreVertical className="h-3.5 w-3.5" />
                </button>
                {menuOpen && (
                  <div
                    className="absolute bottom-full right-0 z-30 mb-2 w-32 overflow-hidden rounded-[14px] border border-white/10 bg-[#080b10]/95 p-1 shadow-xl backdrop-blur-xl"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void onArchiveAsset(item);
                      }}
                      className="flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-left text-xs text-red-100/72 transition hover:bg-red-500/[0.1] hover:text-red-50"
                    >
                      移入回收站
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function AssetQuickLook({
  asset,
  fallbackOwner,
  onClose,
  onUseAsset,
  onUpdateAsset,
  onArchiveAsset,
}: {
  asset: AssetLibraryItem;
  fallbackOwner?: string | null;
  onClose: () => void;
  onUseAsset?: (asset: AssetLibraryItem) => void;
  onUpdateAsset: (
    asset: AssetLibraryItem,
    data: { name: string; description: string; tags: string[] },
  ) => Promise<void>;
  onArchiveAsset?: (asset: AssetLibraryItem) => Promise<void>;
}) {
  const Icon = TYPE_ICON[asset.type];
  const isVideo = asset.type === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(asset.url || "");
  const isImage = isImageAsset(asset);
  const isPdf = isPdfAsset(asset);
  const canUse = !!asset.url && (isImage || asset.type === "video");
  const editable = canEditAsset(asset);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(asset.name);
  const [draftDescription, setDraftDescription] = useState(asset.description || "");
  const [draftTags, setDraftTags] = useState((asset.tags || []).join(", "));
  const [saving, setSaving] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [imageDimensions, setImageDimensions] = useState<{ width: number; height: number } | null>(null);
  const originalFileName = getMetadataString(asset.metadata, ["originalName", "filename", "fileName"]);
  const mimeType = getMetadataString(asset.metadata, ["mimeType", "mimetype", "type"]);
  const metadataWidth = getMetadataNumber(asset.metadata, ["width", "imageWidth", "naturalWidth"]);
  const metadataHeight = getMetadataNumber(asset.metadata, ["height", "imageHeight", "naturalHeight"]);
  const visibleWidth = imageDimensions?.width || metadataWidth;
  const visibleHeight = imageDimensions?.height || metadataHeight;
  const dpi = getMetadataString(asset.metadata, ["dpi", "ppi", "xResolution"]);
  const colorProfile = getMetadataString(asset.metadata, ["colorProfile", "colorSpace", "colorMode"]);
  const hasAlpha = getMetadataString(asset.metadata, ["hasAlpha", "alpha", "transparency"]);
  const assetState = getAssetState(asset);

  const handleSave = async () => {
    if (!editable) return;
    const name = draftName.trim();
    if (!name) {
      setSaveError("资产名称不能为空");
      return;
    }
    const tags = draftTags
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    setSaving(true);
    setSaveError(null);
    try {
      await onUpdateAsset(asset, {
        name,
        description: draftDescription.trim(),
        tags,
      });
      setDraftName(name);
      setDraftDescription(draftDescription.trim());
      setDraftTags(tags.join(", "));
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "资产信息保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    if (!editable || !onArchiveAsset) return;
    setArchiving(true);
    setSaveError(null);
    try {
      await onArchiveAsset(asset);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "资产归档失败");
    } finally {
      setArchiving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/72 p-6 text-white backdrop-blur-md">
      <button
        type="button"
        aria-label="关闭资产预览遮罩"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <section className="relative grid h-[min(820px,calc(100vh-48px))] w-[min(1280px,calc(100vw-48px))] overflow-hidden rounded-[30px] border border-white/12 bg-[#07090d]/96 shadow-[0_30px_110px_rgba(0,0,0,0.62),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-2xl lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="relative min-h-0 border-b border-white/10 bg-black/42 lg:border-b-0 lg:border-r">
          <div className="absolute left-5 top-5 z-10 flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-xs text-white/54 backdrop-blur-xl">
            <Icon className="h-3.5 w-3.5 text-cyan-100/62" />
            {TYPE_LABEL[asset.type]}
          </div>
          <div className="flex h-full min-h-[320px] items-center justify-center p-6 lg:min-h-0">
            {isVideo && asset.url ? (
              <video
                src={asset.url}
                controls
                className="max-h-full max-w-full rounded-[20px] object-contain shadow-2xl"
              />
            ) : isImage && (asset.url || asset.thumbnailUrl) ? (
              <img
                src={asset.url || asset.thumbnailUrl || ""}
                alt={asset.name}
                onLoad={(event) => {
                  setImageDimensions({
                    width: event.currentTarget.naturalWidth,
                    height: event.currentTarget.naturalHeight,
                  });
                }}
                className="max-h-full max-w-full rounded-[20px] object-contain shadow-2xl"
              />
            ) : isPdf && asset.url ? (
              <iframe
                src={asset.url}
                title={asset.name}
                className="h-full min-h-[520px] w-full max-w-5xl rounded-[20px] border border-white/10 bg-white"
              />
            ) : asset.content ? (
              <div className="max-h-full w-full max-w-3xl overflow-y-auto rounded-[22px] border border-white/10 bg-white/[0.045] p-6 text-sm leading-7 text-white/68">
                {asset.content}
              </div>
            ) : (
              <div className="flex w-full max-w-xl flex-col items-center justify-center rounded-[28px] border border-white/10 bg-white/[0.045] p-10 text-center shadow-2xl">
                <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full border border-cyan-100/18 bg-cyan-100/[0.075]">
                  <Icon className="h-10 w-10 text-cyan-100/54" />
                </div>
                <h3 className="max-w-full truncate text-xl font-semibold text-white/82">{asset.name}</h3>
                <p className="mt-3 text-sm leading-6 text-white/42">
                  该类型暂不支持内嵌缩略图预览，可以在右侧复制链接或打开原文件。
                </p>
                {asset.url && (
                  <a
                    href={asset.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-6 inline-flex items-center gap-2 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-4 py-2 text-sm font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18]"
                  >
                    <ExternalLink className="h-4 w-4" />
                    打开原文件
                  </a>
                )}
              </div>
            )}
          </div>
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] text-white/40 backdrop-blur-xl">
            Space / Esc 关闭预览
          </div>
        </div>

        <aside className="flex min-h-0 flex-col">
          <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.32em] text-cyan-100/46">
                <Info className="h-3.5 w-3.5" />
                Asset Detail
              </div>
              <h2 className="line-clamp-2 text-xl font-semibold leading-7 text-white/88">{asset.name}</h2>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${assetState.className}`}>
                  {assetState.label}
                </span>
                <span className="text-xs text-white/38">{getSourceLabel(asset.source)} · {asset.originLabel}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.045] text-white/48 transition hover:bg-white/[0.075] hover:text-white"
              aria-label="关闭预览"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <div className="mb-5 flex flex-wrap gap-2">
              {asset.url && (
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(asset.url || "")}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.045] px-3.5 py-2 text-xs font-medium text-white/62 transition hover:bg-white/[0.075] hover:text-white"
                >
                  <Copy className="h-3.5 w-3.5" />
                  复制链接
                </button>
              )}
              {asset.url && !canUse && (
                <a
                  href={asset.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.045] px-3.5 py-2 text-xs font-medium text-white/62 transition hover:bg-white/[0.075] hover:text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  打开原文件
                </a>
              )}
              {onUseAsset && (
                <button
                  type="button"
                  onClick={() => canUse && onUseAsset(asset)}
                  disabled={!canUse}
                  className="inline-flex items-center gap-2 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-3.5 py-2 text-xs font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18] disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-white/28"
                >
                  插入画布
                </button>
              )}
              <button
                type="button"
                onClick={() => editable && setEditing((value) => !value)}
                disabled={!editable}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.045] px-3.5 py-2 text-xs font-medium text-white/62 transition hover:bg-white/[0.075] hover:text-white disabled:cursor-not-allowed disabled:text-white/24"
                title={editable ? "编辑资产信息" : assetState.description}
              >
                <Edit3 className="h-3.5 w-3.5" />
                编辑信息
              </button>
              {onArchiveAsset && (
                <button
                  type="button"
                  onClick={() => void handleArchive()}
                  disabled={!editable || archiving}
                  className="inline-flex items-center gap-2 rounded-full border border-red-200/14 bg-red-500/[0.055] px-3.5 py-2 text-xs font-medium text-red-100/66 transition hover:border-red-100/24 hover:bg-red-500/[0.1] hover:text-red-50 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.035] disabled:text-white/24"
                  title={editable ? "移入回收站" : "引用资产暂不支持归档"}
                >
                  {archiving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                  移入回收站
                </button>
              )}
            </div>

            {editing ? (
              <div className="mb-5 space-y-4 rounded-[20px] border border-cyan-100/14 bg-cyan-100/[0.045] p-4">
                <label className="block text-xs text-white/54">
                  资产名称
                  <input
                    value={draftName}
                    onChange={(event) => setDraftName(event.target.value)}
                    className="mt-2 h-10 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white/82 outline-none transition focus:border-cyan-100/28"
                  />
                </label>
                <label className="block text-xs text-white/54">
                  描述
                  <textarea
                    value={draftDescription}
                    onChange={(event) => setDraftDescription(event.target.value)}
                    rows={4}
                    className="mt-2 w-full resize-none rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm leading-6 text-white/82 outline-none transition focus:border-cyan-100/28"
                  />
                </label>
                <label className="block text-xs text-white/54">
                  标签
                  <input
                    value={draftTags}
                    onChange={(event) => setDraftTags(event.target.value)}
                    placeholder="用逗号分隔"
                    className="mt-2 h-10 w-full rounded-xl border border-white/10 bg-black/20 px-3 text-sm text-white/82 outline-none transition placeholder:text-white/24 focus:border-cyan-100/28"
                  />
                </label>
                {saveError && <p className="text-xs text-red-200/80">{saveError}</p>}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-full border border-white/10 px-4 py-2 text-xs text-white/52 transition hover:bg-white/[0.06]"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving}
                    className="inline-flex items-center gap-2 rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-4 py-2 text-xs font-medium text-cyan-50 transition hover:bg-cyan-100/[0.18] disabled:opacity-50"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    保存
                  </button>
                </div>
              </div>
            ) : null}

            <div className="space-y-3 text-xs">
              <DetailRow label="来源" value={asset.originLabel} />
              <DetailRow label="资产状态" value={`${assetState.label}，${assetState.description}`} />
              <DetailRow label="资产类型" value={TYPE_LABEL[asset.type]} />
              <DetailRow label="资产 ID" value={asset.id} />
              <DetailRow label="原始文件名" value={originalFileName || asset.name} />
              <DetailRow label="MIME 类型" value={mimeType || "未知"} />
              {isImage && (
                <>
                  <DetailRow
                    label="图片分辨率"
                    value={visibleWidth && visibleHeight ? `${visibleWidth} x ${visibleHeight}` : "未知"}
                  />
                  <DetailRow label="宽高比" value={formatAspectRatio(visibleWidth || null, visibleHeight || null)} />
                  <DetailRow label="DPI / PPI" value={dpi || "未写入"} />
                  <DetailRow label="色彩信息" value={colorProfile || "未写入"} />
                  <DetailRow label="透明通道" value={hasAlpha || "未写入"} />
                </>
              )}
              <DetailRow label="上传人" value={getAssetOwnerLabel(asset, fallbackOwner)} />
              <DetailRow label="更新时间" value={formatDate(asset.updatedAt)} />
              <DetailRow label="文件大小" value={formatFileSize(asset.metadata?.size)} />
              <DetailRow label="说明" value={asset.description || "暂无"} />
              <DetailRow label="标签" value={asset.tags?.length ? asset.tags.join("，") : "暂无"} />
            </div>

            {asset.metadata && (
              <details className="mt-5 rounded-[18px] border border-white/10 bg-white/[0.035] p-4">
                <summary className="cursor-pointer text-xs font-medium text-white/56">
                  完整元数据
                </summary>
                <pre className="mt-3 max-h-52 overflow-auto whitespace-pre-wrap text-[11px] leading-5 text-white/46">
                  {JSON.stringify(asset.metadata, null, 2)}
                </pre>
              </details>
            )}
          </div>
        </aside>
      </section>
    </div>,
    document.body,
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] pb-3">
      <span className="shrink-0 text-white/34">{label}</span>
      <span className="text-right leading-5 text-white/62">{value}</span>
    </div>
  );
}
