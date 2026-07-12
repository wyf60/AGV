import { create } from 'zustand';
import {
  type Node,
  type Edge,
  type Viewport,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnect,
  applyNodeChanges,
  applyEdgeChanges,
  addEdge,
  type Connection,
} from '@xyflow/react';
import { alignNodes, distributeNodes, duplicateNodes } from '@/lib/canvas-utils';

export type CanvasNodeType = 'text' | 'image' | 'video' | 'group';

export type NodeGenState = 'generating' | 'failed' | 'success';

export interface NodeCreativeMemory {
  prompt?: string;
  lastModel?: string;
  lastParams?: Record<string, unknown>;
  refNodeIds?: string[];
  refUrls?: string[];
  colorTag?: string;
  locked?: boolean;
  /** Live generation status persisted on the node so it survives panel re-selection. */
  genState?: NodeGenState;
  genError?: string | null;
  genProgress?: number;
  /** Async video task id, used by the global poller to resume across reloads. */
  genTaskId?: string;
}

export interface TextNodeData extends NodeCreativeMemory {
  type: 'text';
  label: string;
  content: string;
  generating?: boolean;
  [key: string]: unknown;
}

export interface ImageNodeData extends NodeCreativeMemory {
  type: 'image';
  label: string;
  imageUrl: string | null;
  source: 'generated' | 'upload' | 'library' | null;
  generating?: boolean;
  [key: string]: unknown;
}

export interface VideoNodeData extends NodeCreativeMemory {
  type: 'video';
  label: string;
  videoUrl: string | null;
  source: 'generated' | 'upload' | 'library' | null;
  generating?: boolean;
  [key: string]: unknown;
}

/**
 * How {@link CanvasStore.arrangeGroup} lays children out inside a group:
 * - 'grid'    : square-ish grid by reading order (ignores connections).
 * - 'tree'    : layered DAG, columns = generation depth (parent→child→grandchild),
 *               siblings stacked vertically, parent centered against its children.
 * - 'columns' : one vertical column per root parent; its descendants stack below it.
 * - 'flow'    : main chain flows left→right on one row; each extra branch drops
 *               to a new row below (good for mostly-linear workflows with forks).
 */
export type GroupLayout = 'grid' | 'tree' | 'columns' | 'flow';

export interface GroupNodeData extends NodeCreativeMemory {
  type: 'group';
  label: string;
  childIds: string[];
  collapsed?: boolean;
  /** Last chosen arrangement; reused when children are auto-tidied. */
  layout?: GroupLayout;
  [key: string]: unknown;
}

export type CanvasNodeData = TextNodeData | ImageNodeData | VideoNodeData | GroupNodeData;

const CONNECTION_RULES: Record<string, string[]> = {
  text: ['text', 'image', 'video', 'group'],
  image: ['text', 'image', 'video', 'group'],
  video: ['video', 'group'],
  group: ['text', 'image', 'video', 'group'],
};

function isValidConnection(sourceType: string, targetType: string): boolean {
  return CONNECTION_RULES[sourceType]?.includes(targetType) ?? false;
}

interface HistorySnapshot {
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
}

const MAX_HISTORY = 50;

export type StudioTab = 'generate' | 'properties' | 'history';

interface CanvasState {
  canvasId: string | null;
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
  viewport: Viewport;
  version: number;
  isDirty: boolean;
  selectedNodeId: string | null;
  selectedNodeIds: string[];
  saveStatus: 'saved' | 'unsaved' | 'saving' | 'error';

  /** True while the user is dragging a connection line (enables whole-image drop zones). */
  connecting: boolean;
  setConnecting: (v: boolean) => void;

  studioPanelOpen: boolean;
  studioPanelWidth: number;
  activeStudioTab: StudioTab;

  /** Group currently highlighted as a drop target while dragging a node. */
  dropTargetGroupId: string | null;

  /**
   * Per-node "jelly bounce" nonce. Incrementing a node's value makes its card
   * play a springy bounce (used when a card snaps into / out of a group).
   */
  nodeBounce: Record<string, number>;

  /**
   * Rubber-band edge feedback: which side of which group a card just crossed
   * into, plus a nonce to re-trigger the twang. The GroupNode whose id matches
   * `dropEdgeGroupId` springs that edge inward and back.
   */
  dropEdge: 'left' | 'right' | 'top' | 'bottom' | null;
  dropEdgeGroupId: string | null;
  dropEdgeNonce: number;
  /** Where along the crossed edge (0..1, in buildBorderPath orientation) the card entered. */
  dropEdgePos: number;

  /**
   * Live rubber-band stretch: while a child is dragged out past one of its
   * group's edges, that edge bows outward by `dragPullAmount` px, following the
   * card. Cleared (→ spring back) once the drag ends / the card leaves.
   */
  dragPullGroupId: string | null;
  dragPullEdge: 'left' | 'right' | 'top' | 'bottom' | null;
  dragPullAmount: number; // live outward stretch (px)
  /** Where along the stretched edge (0..1, in buildBorderPath orientation) the card is. */
  dragPullPos: number;

  _undoStack: HistorySnapshot[];
  _redoStack: HistorySnapshot[];
  canUndo: boolean;
  canRedo: boolean;

  setCanvasData: (data: {
    canvasId: string;
    nodes: Node<CanvasNodeData>[];
    edges: Edge[];
    viewport: Viewport;
    version: number;
  }) => void;
  onNodesChange: OnNodesChange<Node<CanvasNodeData>>;
  onEdgesChange: OnEdgesChange;
  onConnect: OnConnect;
  /** Connect two nodes by id (used for whole-card drop targets). Returns true if an edge was added. */
  connectNodes: (sourceId: string | null, targetId: string | null) => boolean;
  addNode: (node: Node<CanvasNodeData>) => void;
  /** Create a new node already connected to a source node (drag-to-create). */
  createConnectedNode: (
    sourceId: string,
    type: 'text' | 'image' | 'video',
    position: { x: number; y: number },
  ) => void;
  /**
   * Create a result node (already filled with content) connected downstream of a
   * source node. Used by image tools: reverse-prompt, cutout, MJ upscale.
   * Returns the new node id.
   */
  addResultNode: (
    sourceId: string,
    type: 'text' | 'image' | 'video',
    patch: Partial<CanvasNodeData>,
    label?: string,
  ) => string;
  updateNodeData: (nodeId: string, data: Partial<CanvasNodeData>) => void;
  removeNode: (nodeId: string) => void;
  setSelectedNodeId: (id: string | null) => void;
  setSelectedNodeIds: (ids: string[]) => void;
  alignSelected: (direction: 'left' | 'right' | 'top' | 'bottom' | 'center-h' | 'center-v') => void;
  distributeSelected: (direction: 'horizontal' | 'vertical') => void;
  duplicateSelected: () => void;
  setViewport: (viewport: Viewport) => void;
  /** Live viewport-center resolver (flow coords), registered by StudioCanvas. */
  _getViewportCenter: (() => { x: number; y: number } | null) | null;
  setViewportCenterFn: (fn: (() => { x: number; y: number } | null) | null) => void;
  /** Pick a drop position inside the current viewport, avoiding overlaps with existing nodes. */
  placeInView: () => { x: number; y: number };
  setSaveStatus: (status: CanvasState['saveStatus']) => void;
  markDirty: () => void;
  markSaved: (version: number) => void;
  isValidConnection: (connection: Connection) => boolean;
  undo: () => void;
  redo: () => void;
  _pushHistory: () => void;
  toggleNodeLock: (nodeId: string) => void;
  setNodeColorTag: (nodeId: string, color: string | undefined) => void;
  duplicateNode: (nodeId: string) => void;
  groupSelectedNodes: () => void;
  ungroupNode: (groupId: string) => void;
  addNodeToGroup: (nodeId: string, groupId: string) => void;
  removeNodeFromGroup: (nodeId: string) => void;
  reconcileNodeGroup: (nodeId: string) => void;
  setDropTargetForNode: (nodeId: string | null) => void;
  /** Trigger a one-shot jelly bounce on a node's card. */
  triggerNodeBounce: (nodeId: string) => void;
  arrangeGroup: (groupId: string, layout?: GroupLayout, pushHistory?: boolean) => void;
  toggleStudioPanel: () => void;
  setStudioPanelOpen: (open: boolean) => void;
  setStudioPanelWidth: (width: number) => void;
  setActiveStudioTab: (tab: StudioTab) => void;
}

let nodeCounter = 0;
export function generateNodeId(type: CanvasNodeType): string {
  nodeCounter++;
  return `${type}-${Date.now()}-${nodeCounter}`;
}

// ── Grouping geometry helpers ──
const GROUP_PADDING = 24;
const GROUP_HEADER = 36;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/**
 * Convert a card's normalized x/y inside a group into a 0..1 position ALONG the
 * crossed edge, matching the direction buildBorderPath walks each edge (top &
 * right go forward; bottom & left are reversed).
 */
function edgePosFraction(edge: 'left' | 'right' | 'top' | 'bottom', fx: number, fy: number): number {
  switch (edge) {
    case 'top': return clamp01(fx);
    case 'bottom': return clamp01(1 - fx);
    case 'right': return clamp01(fy);
    case 'left': return clamp01(1 - fy);
  }
}
const DEFAULT_NODE_SIZE: Record<string, { w: number; h: number }> = {
  text: { w: 260, h: 140 },
  image: { w: 280, h: 300 },
  video: { w: 300, h: 240 },
  group: { w: 300, h: 200 },
};

function nodeSize(n: Node<CanvasNodeData>): { w: number; h: number } {
  const type = (n.data as CanvasNodeData)?.type || 'image';
  const fallback = DEFAULT_NODE_SIZE[type] || DEFAULT_NODE_SIZE.image;
  const w = n.measured?.width ?? (n.width as number | undefined) ?? fallback.w;
  const h = n.measured?.height ?? (n.height as number | undefined) ?? fallback.h;
  return { w, h };
}

function absolutePosition(
  n: Node<CanvasNodeData>,
  byId: Record<string, Node<CanvasNodeData>>,
): { x: number; y: number } {
  if (n.parentId && byId[n.parentId]) {
    const p = absolutePosition(byId[n.parentId], byId);
    return { x: p.x + n.position.x, y: p.y + n.position.y };
  }
  return { x: n.position.x, y: n.position.y };
}

/** Groups must precede their children in the array for React Flow. */
function orderGroupsFirst(nodes: Node<CanvasNodeData>[]): Node<CanvasNodeData>[] {
  const groups = nodes.filter((n) => n.type === 'group');
  const rest = nodes.filter((n) => n.type !== 'group');
  return [...groups, ...rest];
}

/** Resize/move a group to tightly contain its children, keeping children's absolute positions. */
function recomputeGroupNodes(
  nodes: Node<CanvasNodeData>[],
  groupId: string,
): Node<CanvasNodeData>[] {
  const group = nodes.find((n) => n.id === groupId);
  if (!group) return nodes;
  const children = nodes.filter((n) => n.parentId === groupId);
  if (children.length === 0) return nodes;

  const oldPos = group.position;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const c of children) {
    const absX = oldPos.x + c.position.x;
    const absY = oldPos.y + c.position.y;
    const { w, h } = nodeSize(c);
    minX = Math.min(minX, absX);
    minY = Math.min(minY, absY);
    maxX = Math.max(maxX, absX + w);
    maxY = Math.max(maxY, absY + h);
  }

  const newPos = { x: minX - GROUP_PADDING, y: minY - GROUP_PADDING - GROUP_HEADER };
  const width = maxX - minX + GROUP_PADDING * 2;
  const height = maxY - minY + GROUP_PADDING * 2 + GROUP_HEADER;

  return nodes.map((n) => {
    if (n.id === groupId) {
      return { ...n, position: newPos, width, height, style: { ...n.style, width, height, zIndex: 0 } };
    }
    if (n.parentId === groupId) {
      const absX = oldPos.x + n.position.x;
      const absY = oldPos.y + n.position.y;
      return { ...n, position: { x: absX - newPos.x, y: absY - newPos.y } };
    }
    return n;
  });
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  canvasId: null,
  nodes: [],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
  version: 1,
  isDirty: false,
  selectedNodeId: null,
  selectedNodeIds: [],
  connecting: false,
  saveStatus: 'saved',
  studioPanelOpen: true,
  studioPanelWidth: 380,
  activeStudioTab: 'generate',
  dropTargetGroupId: null,
  nodeBounce: {},
  dropEdge: null,
  dropEdgeGroupId: null,
  dropEdgeNonce: 0,
  dropEdgePos: 0.5,
  dragPullGroupId: null,
  dragPullEdge: null,
  dragPullAmount: 0,
  dragPullPos: 0.5,
  _getViewportCenter: null,
  _undoStack: [],
  _redoStack: [],
  canUndo: false,
  canRedo: false,

  _pushHistory: () => {
    const { nodes, edges, _undoStack } = get();
    const snapshot: HistorySnapshot = {
      nodes: JSON.parse(JSON.stringify(nodes)),
      edges: JSON.parse(JSON.stringify(edges)),
    };
    const stack = [..._undoStack, snapshot].slice(-MAX_HISTORY);
    set({ _undoStack: stack, _redoStack: [], canUndo: stack.length > 0, canRedo: false });
  },

  undo: () => {
    const { nodes, edges, _undoStack, _redoStack } = get();
    if (_undoStack.length === 0) return;
    const prev = _undoStack[_undoStack.length - 1];
    const currentSnapshot: HistorySnapshot = {
      nodes: JSON.parse(JSON.stringify(nodes)),
      edges: JSON.parse(JSON.stringify(edges)),
    };
    const newUndo = _undoStack.slice(0, -1);
    set({
      nodes: prev.nodes,
      edges: prev.edges,
      _undoStack: newUndo,
      _redoStack: [..._redoStack, currentSnapshot],
      canUndo: newUndo.length > 0,
      canRedo: true,
      isDirty: true,
      saveStatus: 'unsaved',
    });
  },

  redo: () => {
    const { nodes, edges, _undoStack, _redoStack } = get();
    if (_redoStack.length === 0) return;
    const next = _redoStack[_redoStack.length - 1];
    const currentSnapshot: HistorySnapshot = {
      nodes: JSON.parse(JSON.stringify(nodes)),
      edges: JSON.parse(JSON.stringify(edges)),
    };
    const newRedo = _redoStack.slice(0, -1);
    set({
      nodes: next.nodes,
      edges: next.edges,
      _undoStack: [..._undoStack, currentSnapshot],
      _redoStack: newRedo,
      canUndo: true,
      canRedo: newRedo.length > 0,
      isDirty: true,
      saveStatus: 'unsaved',
    });
  },

  setCanvasData: (data) => {
    // Sanitize stale generation state on load: image/text "generating" can never
    // resume (no task), so clear it. Videos with a persisted genTaskId keep
    // "generating" so the global poller can pick them up; otherwise clear.
    const sanitizedNodes = data.nodes.map((n) => {
      const d = n.data as CanvasNodeData;
      if (d.genState === 'generating') {
        const canResume = d.type === 'video' && !!d.genTaskId;
        if (!canResume) {
          return {
            ...n,
            data: { ...d, generating: false, genState: undefined, genProgress: undefined } as CanvasNodeData,
          };
        }
      }
      return n;
    });
    set({
      canvasId: data.canvasId,
      nodes: sanitizedNodes,
      edges: data.edges,
      viewport: data.viewport,
      version: data.version,
      isDirty: false,
      saveStatus: 'saved',
      _undoStack: [],
      _redoStack: [],
      canUndo: false,
      canRedo: false,
    });
  },

  onNodesChange: (changes) => {
    const hasDimensionOrPositionChange = changes.some(
      (c: any) => c.type === 'position' || c.type === 'dimensions',
    );
    if (!hasDimensionOrPositionChange) {
      get()._pushHistory();
    }
    set((state) => ({
      nodes: applyNodeChanges(changes, state.nodes) as Node<CanvasNodeData>[],
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  onEdgesChange: (changes) => {
    get()._pushHistory();
    set((state) => ({
      edges: applyEdgeChanges(changes, state.edges),
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  onConnect: (connection) => {
    const state = get();
    const sourceNode = state.nodes.find((n) => n.id === connection.source);
    const targetNode = state.nodes.find((n) => n.id === connection.target);
    if (!sourceNode || !targetNode) return;

    const sourceType = (sourceNode.data as CanvasNodeData).type;
    const targetType = (targetNode.data as CanvasNodeData).type;

    if (!isValidConnection(sourceType, targetType)) return;

    const existingEdge = state.edges.find(
      (e) => e.source === connection.source && e.target === connection.target,
    );
    if (existingEdge) return;

    set((state) => ({
      edges: addEdge(
        { ...connection, animated: false, type: 'default', style: { stroke: 'rgba(126,142,158,0.3)', strokeWidth: 1 } },
        state.edges,
      ),
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  connectNodes: (sourceId, targetId) => {
    if (!sourceId || !targetId || sourceId === targetId) return false;
    const state = get();
    const sourceNode = state.nodes.find((n) => n.id === sourceId);
    const targetNode = state.nodes.find((n) => n.id === targetId);
    if (!sourceNode || !targetNode) return false;

    const sourceType = (sourceNode.data as CanvasNodeData).type;
    const targetType = (targetNode.data as CanvasNodeData).type;
    if (!isValidConnection(sourceType, targetType)) return false;

    if (state.edges.some((e) => e.source === sourceId && e.target === targetId)) return false;

    set((s) => ({
      edges: addEdge(
        {
          id: `edge-${sourceId}-${targetId}`,
          source: sourceId,
          target: targetId,
          animated: false,
          type: 'default',
          style: { stroke: 'rgba(126,142,158,0.3)', strokeWidth: 1 },
        },
        s.edges,
      ),
      isDirty: true,
      saveStatus: 'unsaved',
    }));
    return true;
  },

  addNode: (node) => {
    get()._pushHistory();
    set((state) => ({
      nodes: [...state.nodes, node],
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  createConnectedNode: (sourceId, type, position) => {
    const src = get().nodes.find((n) => n.id === sourceId);
    if (!src) return;
    const srcData = src.data as CanvasNodeData;

    const newId = generateNodeId(type);
    let data: CanvasNodeData;
    if (type === 'text') {
      data = { type: 'text', label: '文本', content: '' };
    } else if (type === 'image') {
      data = { type: 'image', label: '图片', imageUrl: null, source: null };
    } else {
      data = { type: 'video', label: '视频', videoUrl: null, source: null };
    }

    // Wire the source's output into the new node as a prompt seed. The reference
    // image itself is derived from the edge (upstream) in the generation panel,
    // so we must NOT also copy refUrls/refNodeIds here — doing so would surface
    // the same image twice (once via the edge, once via refUrls).
    if (srcData.type === 'text' && srcData.content && type !== 'text') {
      (data as { prompt?: string }).prompt = srcData.content;
    }

    const newNode = {
      id: newId,
      type,
      position,
      data,
    } as Node<CanvasNodeData>;

    get()._pushHistory();
    set((state) => ({
      nodes: [...state.nodes, newNode],
      edges: addEdge(
        {
          id: `e-${sourceId}-${newId}`,
          source: sourceId,
          target: newId,
          animated: false,
          type: 'default',
          style: { stroke: 'rgba(126,142,158,0.3)', strokeWidth: 1 },
        },
        state.edges,
      ),
      selectedNodeId: newId,
      selectedNodeIds: [newId],
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  addResultNode: (sourceId, type, patch, label) => {
    const state = get();
    const src = state.nodes.find((n) => n.id === sourceId);
    const newId = generateNodeId(type);

    const base: CanvasNodeData =
      type === 'text'
        ? { type: 'text', label: label || '文本', content: '' }
        : type === 'image'
          ? { type: 'image', label: label || '图片', imageUrl: null, source: null }
          : { type: 'video', label: label || '视频', videoUrl: null, source: null };
    const data = { ...base, ...patch } as CanvasNodeData;

    // Place to the right of the source, staggering downward for each existing child.
    const childCount = state.edges.filter((e) => e.source === sourceId).length;
    const srcW = (src?.width as number) || 280;
    const position = src
      ? { x: src.position.x + srcW + 80, y: src.position.y + childCount * 60 }
      : get().placeInView();

    const newNode = { id: newId, type, position, data } as Node<CanvasNodeData>;

    get()._pushHistory();
    set((s) => ({
      nodes: [...s.nodes, newNode],
      edges: src
        ? addEdge(
            {
              id: `e-${sourceId}-${newId}`,
              source: sourceId,
              target: newId,
              animated: false,
              type: 'default',
              style: { stroke: 'rgba(126,142,158,0.3)', strokeWidth: 1 },
            },
            s.edges,
          )
        : s.edges,
      isDirty: true,
      saveStatus: 'unsaved',
    }));
    return newId;
  },

  updateNodeData: (nodeId, data) => {
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, ...data } as CanvasNodeData } : n,
      ),
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  removeNode: (nodeId) => {
    get()._pushHistory();
    set((state) => ({
      nodes: state.nodes.filter((n) => n.id !== nodeId),
      edges: state.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      isDirty: true,
      saveStatus: 'unsaved',
      selectedNodeId: state.selectedNodeId === nodeId ? null : state.selectedNodeId,
    }));
  },

  setSelectedNodeId: (id) => set({ selectedNodeId: id }),
  setSelectedNodeIds: (ids) => set({ selectedNodeIds: ids }),

  alignSelected: (direction) => {
    const { nodes, selectedNodeIds } = get();
    if (selectedNodeIds.length < 2) return;
    get()._pushHistory();
    const aligned = alignNodes(nodes, selectedNodeIds, direction);
    set({ nodes: aligned as Node<CanvasNodeData>[], isDirty: true, saveStatus: 'unsaved' });
  },

  distributeSelected: (direction) => {
    const { nodes, selectedNodeIds } = get();
    if (selectedNodeIds.length < 3) return;
    get()._pushHistory();
    const distributed = distributeNodes(nodes, selectedNodeIds, direction);
    set({ nodes: distributed as Node<CanvasNodeData>[], isDirty: true, saveStatus: 'unsaved' });
  },

  duplicateSelected: () => {
    const { nodes, selectedNodeIds } = get();
    if (selectedNodeIds.length === 0) return;
    get()._pushHistory();
    const { newNodes } = duplicateNodes(nodes, selectedNodeIds);
    set({
      nodes: [...nodes, ...newNodes] as Node<CanvasNodeData>[],
      selectedNodeIds: newNodes.map((n) => n.id),
      isDirty: true,
      saveStatus: 'unsaved',
    });
  },

  setViewport: (viewport) => {
    set({ viewport, isDirty: true, saveStatus: 'unsaved' });
  },

  setViewportCenterFn: (fn) => set({ _getViewportCenter: fn }),

  setConnecting: (v) => set({ connecting: v }),

  placeInView: () => {
    const { nodes, _getViewportCenter, viewport } = get();
    let base = _getViewportCenter ? _getViewportCenter() : null;
    if (!base) {
      // Fallback: derive viewport center from stored viewport + window size.
      if (typeof window !== 'undefined') {
        base = {
          x: (-viewport.x + window.innerWidth / 2) / viewport.zoom,
          y: (-viewport.y + window.innerHeight / 2) / viewport.zoom,
        };
      } else {
        base = { x: 200, y: 200 };
      }
    }

    const PW = 280;
    const PH = 220;
    const topLevel = nodes.filter((n) => !n.parentId && n.type !== 'group');
    const overlaps = (p: { x: number; y: number }) =>
      topLevel.some((n) => {
        const { w, h } = nodeSize(n);
        return (
          p.x < n.position.x + w &&
          p.x + PW > n.position.x &&
          p.y < n.position.y + h &&
          p.y + PH > n.position.y
        );
      });

    // Center the node on the viewport midpoint, then cascade to the first free slot.
    let p = { x: Math.round(base.x - PW / 2), y: Math.round(base.y - PH / 2) };
    let tries = 0;
    while (overlaps(p) && tries < 40) {
      p = { x: p.x + 36, y: p.y + 36 };
      tries++;
    }
    return p;
  },

  setSaveStatus: (status) => set({ saveStatus: status }),

  markDirty: () => set({ isDirty: true, saveStatus: 'unsaved' }),

  markSaved: (version) => set({ isDirty: false, version, saveStatus: 'saved' }),

  isValidConnection: (connection) => {
    const state = get();
    const sourceNode = state.nodes.find((n) => n.id === connection.source);
    const targetNode = state.nodes.find((n) => n.id === connection.target);
    if (!sourceNode || !targetNode) return false;
    if (connection.source === connection.target) return false;

    const sourceType = (sourceNode.data as CanvasNodeData).type;
    const targetType = (targetNode.data as CanvasNodeData).type;
    return isValidConnection(sourceType, targetType);
  },

  toggleNodeLock: (nodeId) => {
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId
          ? { ...n, draggable: !(n.data as any).locked ? false : undefined, data: { ...n.data, locked: !(n.data as any).locked } as CanvasNodeData }
          : n,
      ),
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  setNodeColorTag: (nodeId, color) => {
    set((state) => ({
      nodes: state.nodes.map((n) =>
        n.id === nodeId ? { ...n, data: { ...n.data, colorTag: color } as CanvasNodeData } : n,
      ),
      isDirty: true,
      saveStatus: 'unsaved',
    }));
  },

  duplicateNode: (nodeId) => {
    const src = get().nodes.find((n) => n.id === nodeId);
    if (!src) return;
    const nd = src.data as CanvasNodeData;
    if (nd.type === 'group') return;
    const newId = generateNodeId(nd.type);
    const newData = JSON.parse(JSON.stringify(nd));
    delete (newData as Record<string, unknown>).generating;
    delete (newData as Record<string, unknown>).genState;
    delete (newData as Record<string, unknown>).genError;
    delete (newData as Record<string, unknown>).genProgress;
    delete (newData as Record<string, unknown>).genTaskId;
    get().addNode({
      id: newId,
      type: nd.type,
      position: { x: src.position.x + 40, y: src.position.y + 40 },
      data: newData,
      ...(src.parentId ? { parentId: src.parentId } : {}),
    } as Node<CanvasNodeData>);
    set({ selectedNodeId: newId, selectedNodeIds: [newId] });
    if (src.parentId) get().reconcileNodeGroup(newId);
  },

  groupSelectedNodes: () => {
    const { nodes, selectedNodeIds } = get();
    // Only group top-level, non-group nodes.
    const targetIds = selectedNodeIds.filter((id) => {
      const n = nodes.find((nd) => nd.id === id);
      return n && n.type !== 'group' && !n.parentId;
    });
    if (targetIds.length < 2) return;
    get()._pushHistory();

    const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
    const selected = nodes.filter((n) => targetIds.includes(n.id));

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of selected) {
      const abs = absolutePosition(n, byId);
      const { w, h } = nodeSize(n);
      minX = Math.min(minX, abs.x);
      minY = Math.min(minY, abs.y);
      maxX = Math.max(maxX, abs.x + w);
      maxY = Math.max(maxY, abs.y + h);
    }

    const groupPos = { x: minX - GROUP_PADDING, y: minY - GROUP_PADDING - GROUP_HEADER };
    const width = maxX - minX + GROUP_PADDING * 2;
    const height = maxY - minY + GROUP_PADDING * 2 + GROUP_HEADER;

    const groupId = generateNodeId('group');
    const groupNode: Node<CanvasNodeData> = {
      id: groupId,
      type: 'group',
      position: groupPos,
      width,
      height,
      style: { width, height, zIndex: 0 },
      data: { type: 'group', label: '分组', childIds: targetIds },
    };

    const updatedNodes = nodes.map((n) => {
      if (!targetIds.includes(n.id)) return n;
      const abs = absolutePosition(n, byId);
      return { ...n, parentId: groupId, position: { x: abs.x - groupPos.x, y: abs.y - groupPos.y } };
    });

    set({
      nodes: orderGroupsFirst([groupNode, ...updatedNodes]),
      selectedNodeIds: [groupId],
      selectedNodeId: groupId,
      isDirty: true,
      saveStatus: 'unsaved',
    });

    // Tidy the freshly-grouped children using the group's layout (history already pushed above).
    get().arrangeGroup(groupId, undefined, false);
  },

  addNodeToGroup: (nodeId, groupId) => {
    set((state) => {
      const node = state.nodes.find((n) => n.id === nodeId);
      const group = state.nodes.find((n) => n.id === groupId);
      if (!node || !group || node.type === 'group' || node.parentId === groupId) return {};
      const byId = Object.fromEntries(state.nodes.map((n) => [n.id, n]));
      const abs = absolutePosition(node, byId);
      const rel = { x: abs.x - group.position.x, y: abs.y - group.position.y };

      let nodes = state.nodes.map((n) => {
        if (n.id === nodeId) return { ...n, parentId: groupId, position: rel };
        if (n.id === groupId) {
          const childIds = Array.from(new Set([...(((n.data as any).childIds as string[]) || []), nodeId]));
          return { ...n, data: { ...n.data, childIds } as CanvasNodeData };
        }
        return n;
      });
      nodes = orderGroupsFirst(nodes);
      nodes = recomputeGroupNodes(nodes, groupId);
      return { nodes, isDirty: true, saveStatus: 'unsaved' };
    });
  },

  removeNodeFromGroup: (nodeId) => {
    set((state) => {
      const node = state.nodes.find((n) => n.id === nodeId);
      if (!node || !node.parentId) return {};
      const groupId = node.parentId;
      const group = state.nodes.find((n) => n.id === groupId);
      const abs = group
        ? { x: group.position.x + node.position.x, y: group.position.y + node.position.y }
        : node.position;

      let nodes = state.nodes.map((n) => {
        if (n.id === nodeId) return { ...n, parentId: undefined, position: abs };
        if (n.id === groupId) {
          const childIds = (((n.data as any).childIds as string[]) || []).filter((id) => id !== nodeId);
          return { ...n, data: { ...n.data, childIds } as CanvasNodeData };
        }
        return n;
      });

      // Dissolve a group that has no children left.
      const remaining = nodes.filter((n) => n.parentId === groupId);
      if (remaining.length === 0) {
        nodes = nodes.filter((n) => n.id !== groupId);
      } else {
        nodes = recomputeGroupNodes(nodes, groupId);
      }
      return { nodes, isDirty: true, saveStatus: 'unsaved' };
    });
  },

  setDropTargetForNode: (nodeId) => {
    const state = get();
    if (nodeId === null) {
      if (state.dropTargetGroupId !== null) set({ dropTargetGroupId: null });
      if (state.dragPullGroupId !== null) set({ dragPullGroupId: null, dragPullEdge: null, dragPullAmount: 0 });
      return;
    }
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node || node.type === 'group') {
      if (state.dropTargetGroupId !== null) set({ dropTargetGroupId: null });
      if (state.dragPullGroupId !== null) set({ dragPullGroupId: null, dragPullEdge: null, dragPullAmount: 0 });
      return;
    }
    const byId = Object.fromEntries(state.nodes.map((n) => [n.id, n]));
    const abs = absolutePosition(node, byId);
    const { w, h } = nodeSize(node);
    const center = { x: abs.x + w / 2, y: abs.y + h / 2 };

    let targetId: string | null = null;
    let targetGroup: Node<CanvasNodeData> | null = null;
    let targetW = 0, targetH = 0;
    for (const g of state.nodes.filter((n) => n.type === 'group')) {
      const gw = (g.width as number | undefined) ?? nodeSize(g).w;
      const gh = (g.height as number | undefined) ?? nodeSize(g).h;
      if (
        center.x >= g.position.x && center.x <= g.position.x + gw &&
        center.y >= g.position.y && center.y <= g.position.y + gh
      ) {
        targetId = g.id;
        targetGroup = g;
        targetW = gw; targetH = gh;
        break;
      }
    }
    // Only highlight when it would actually join a *different* group.
    if (targetId === node.parentId) { targetId = null; targetGroup = null; }
    if (state.dropTargetGroupId !== targetId) {
      // Newly entered a group → twang the edge the card crossed (nearest side).
      if (targetId && targetGroup) {
        const dl = center.x - targetGroup.position.x;
        const dr = targetGroup.position.x + targetW - center.x;
        const dt = center.y - targetGroup.position.y;
        const db = targetGroup.position.y + targetH - center.y;
        const min = Math.min(dl, dr, dt, db);
        const edge = min === dl ? 'left' : min === dr ? 'right' : min === dt ? 'top' : 'bottom';
        const fx = clamp01((center.x - targetGroup.position.x) / targetW);
        const fy = clamp01((center.y - targetGroup.position.y) / targetH);
        const pos = edgePosFraction(edge, fx, fy);
        set((s) => ({
          dropTargetGroupId: targetId,
          dropEdge: edge,
          dropEdgeGroupId: targetId,
          dropEdgeNonce: s.dropEdgeNonce + 1,
          dropEdgePos: pos,
        }));
      } else {
        set({ dropTargetGroupId: targetId });
      }
    }

    // Live rubber-band stretch: if this card belongs to a group and its center
    // is being dragged out past one of that group's edges, bow that edge outward
    // following the card (more overshoot → more stretch, with diminishing pull).
    let pullGroupId: string | null = null;
    let pullEdge: 'left' | 'right' | 'top' | 'bottom' | null = null;
    let pullAmount = 0;
    let pullPos = 0.5;
    if (node.parentId) {
      const g = byId[node.parentId];
      if (g && (g.data as CanvasNodeData).type === 'group') {
        const gw = (g.width as number | undefined) ?? nodeSize(g).w;
        const gh = (g.height as number | undefined) ?? nodeSize(g).h;
        const overL = g.position.x - center.x;
        const overR = center.x - (g.position.x + gw);
        const overT = g.position.y - center.y;
        const overB = center.y - (g.position.y + gh);
        const overMax = Math.max(overL, overR, overT, overB);
        if (overMax > 0) {
          pullGroupId = g.id;
          pullEdge = overMax === overL ? 'left' : overMax === overR ? 'right' : overMax === overT ? 'top' : 'bottom';
          const MAX = 52, SCALE = 120; // soft clamp: asymptotes toward MAX px
          pullAmount = (MAX * overMax) / (overMax + SCALE);
          const fx = clamp01((center.x - g.position.x) / gw);
          const fy = clamp01((center.y - g.position.y) / gh);
          pullPos = edgePosFraction(pullEdge, fx, fy);
        }
      }
    }
    if (
      state.dragPullGroupId !== pullGroupId ||
      state.dragPullEdge !== pullEdge ||
      Math.abs(state.dragPullAmount - pullAmount) > 0.4 ||
      Math.abs(state.dragPullPos - pullPos) > 0.01
    ) {
      set({ dragPullGroupId: pullGroupId, dragPullEdge: pullEdge, dragPullAmount: pullAmount, dragPullPos: pullPos });
    }
  },

  reconcileNodeGroup: (nodeId) => {
    const state = get();
    const node = state.nodes.find((n) => n.id === nodeId);
    if (!node || node.type === 'group') return;
    const byId = Object.fromEntries(state.nodes.map((n) => [n.id, n]));
    const abs = absolutePosition(node, byId);
    const { w, h } = nodeSize(node);
    const center = { x: abs.x + w / 2, y: abs.y + h / 2 };

    let target: Node<CanvasNodeData> | null = null;
    for (const g of state.nodes.filter((n) => n.type === 'group')) {
      const gw = (g.width as number | undefined) ?? nodeSize(g).w;
      const gh = (g.height as number | undefined) ?? nodeSize(g).h;
      if (
        center.x >= g.position.x && center.x <= g.position.x + gw &&
        center.y >= g.position.y && center.y <= g.position.y + gh
      ) {
        target = g;
        break;
      }
    }

    if (target && node.parentId !== target.id) {
      if (node.parentId) get().removeNodeFromGroup(nodeId);
      get().addNodeToGroup(nodeId, target.id);
      get().arrangeGroup(target.id, undefined, false);
      get().triggerNodeBounce(nodeId);
    } else if (!target && node.parentId) {
      get().removeNodeFromGroup(nodeId);
      get().triggerNodeBounce(nodeId);
    } else if (target && node.parentId === target.id) {
      set((s) => ({ nodes: recomputeGroupNodes(s.nodes, target!.id), isDirty: true, saveStatus: 'unsaved' }));
    }
  },

  triggerNodeBounce: (nodeId) => {
    set((s) => ({ nodeBounce: { ...s.nodeBounce, [nodeId]: (s.nodeBounce[nodeId] || 0) + 1 } }));
  },

  ungroupNode: (groupId) => {
    const { nodes } = get();
    const groupNode = nodes.find((n) => n.id === groupId);
    if (!groupNode || (groupNode.data as any).type !== 'group') return;
    get()._pushHistory();

    const groupPos = groupNode.position;
    const updatedNodes = nodes
      .filter((n) => n.id !== groupId)
      .map((n) =>
        n.parentId === groupId
          ? { ...n, parentId: undefined, position: { x: n.position.x + groupPos.x, y: n.position.y + groupPos.y } }
          : n,
      );

    set({
      nodes: updatedNodes,
      isDirty: true,
      saveStatus: 'unsaved',
    });
  },

  arrangeGroup: (groupId, layout, pushHistory = true) => {
    const { nodes, edges } = get();
    const group = nodes.find((n) => n.id === groupId);
    if (!group || (group.data as CanvasNodeData).type !== 'group') return;
    const children = nodes.filter((n) => n.parentId === groupId);
    if (children.length < 2) return;

    // Resolve the layout: explicit arg → stored preference → 'grid'.
    const mode: GroupLayout = layout ?? ((group.data as GroupNodeData).layout) ?? 'grid';

    if (pushHistory) get()._pushHistory();

    const GAP = 28;
    const X0 = GROUP_PADDING;
    const Y0 = GROUP_HEADER + GROUP_PADDING;
    const placed: Record<string, { x: number; y: number }> = {};

    // ── Build the internal connection graph (edges where both ends are in group) ──
    const idset = new Set(children.map((c) => c.id));
    const byId = new Map(children.map((c) => [c.id, c]));
    const outAdj = new Map<string, string[]>();
    const inAdj = new Map<string, string[]>();
    for (const e of edges) {
      if (idset.has(e.source) && idset.has(e.target) && e.source !== e.target) {
        if (!outAdj.has(e.source)) outAdj.set(e.source, []);
        outAdj.get(e.source)!.push(e.target);
        if (!inAdj.has(e.target)) inAdj.set(e.target, []);
        inAdj.get(e.target)!.push(e.source);
      }
    }
    const hasEdges = outAdj.size > 0;
    const hOf = (id: string) => nodeSize(byId.get(id)!).h;
    const wOf = (id: string) => nodeSize(byId.get(id)!).w;
    // Stable original reading order (top→bottom, left→right) for tie-breaking.
    const origOrder = (a: string, b: string) => {
      const na = byId.get(a)!, nb = byId.get(b)!;
      const dy = na.position.y - nb.position.y;
      if (Math.abs(dy) > 40) return dy;
      return na.position.x - nb.position.x;
    };
    const kidsOf = (id: string) => [...(outAdj.get(id) ?? [])].sort(origOrder);
    const roots = children.map((c) => c.id).filter((id) => !(inAdj.get(id)?.length)).sort(origOrder);

    // Longest-path depth (handles DAGs / shared children); cycle-guarded.
    const depth = new Map<string, number>();
    const onStack = new Set<string>();
    const calcDepth = (id: string): number => {
      if (depth.has(id)) return depth.get(id)!;
      const parents = inAdj.get(id) ?? [];
      if (!parents.length) { depth.set(id, 0); return 0; }
      if (onStack.has(id)) return 0;
      onStack.add(id);
      let d = 0;
      for (const p of parents) d = Math.max(d, calcDepth(p) + 1);
      onStack.delete(id);
      depth.set(id, d);
      return d;
    };
    children.forEach((c) => calcDepth(c.id));

    // Column x offsets sized to the widest node in each column.
    const colX = (colWidths: number[]) => {
      const xs: number[] = [];
      let x = X0;
      for (let i = 0; i < colWidths.length; i++) { xs.push(x); x += colWidths[i] + GAP; }
      return xs;
    };

    if (mode === 'tree' && hasEdges) {
      // x = generation depth column; y from a tidy-tree pass (parent centered on kids).
      const maxDepth = Math.max(0, ...children.map((c) => depth.get(c.id)!));
      const colWidths: number[] = Array.from({ length: maxDepth + 1 }, () => 0);
      for (const c of children) colWidths[depth.get(c.id)!] = Math.max(colWidths[depth.get(c.id)!], nodeSize(c).w);
      const xs = colX(colWidths);

      const yTop = new Map<string, number>();
      const visited = new Set<string>();
      let cursor = Y0;
      const layoutSub = (id: string): { top: number; bottom: number } => {
        visited.add(id);
        const h = hOf(id);
        const kids = kidsOf(id).filter((k) => !visited.has(k));
        if (!kids.length) {
          const top = cursor; cursor += h + GAP;
          yTop.set(id, top); return { top, bottom: top + h };
        }
        let first = Infinity, last = -Infinity;
        for (const k of kids) {
          const r = layoutSub(k);
          const center = (r.top + r.bottom) / 2;
          first = Math.min(first, center); last = Math.max(last, center);
        }
        const top = (first + last) / 2 - h / 2;
        yTop.set(id, top); return { top, bottom: top + h };
      };
      roots.forEach((r) => { if (!visited.has(r)) layoutSub(r); });
      // Any node not reached (cycles) → stack at the end.
      children.forEach((c) => {
        if (!visited.has(c.id)) { yTop.set(c.id, cursor); cursor += hOf(c.id) + GAP; }
      });

      for (const c of children) {
        const d = depth.get(c.id)!;
        placed[c.id] = { x: xs[d] + (colWidths[d] - nodeSize(c).w) / 2, y: yTop.get(c.id)! };
      }
    } else if (mode === 'columns' && hasEdges) {
      // One column per root; its whole subtree (preorder) stacks below it.
      const columns: string[][] = [];
      const visited = new Set<string>();
      const dfs = (id: string, col: string[]) => {
        if (visited.has(id)) return;
        visited.add(id); col.push(id);
        for (const k of kidsOf(id)) dfs(k, col);
      };
      for (const r of roots) { const col: string[] = []; dfs(r, col); if (col.length) columns.push(col); }
      // Leftover nodes (unreachable) each get their own trailing column.
      children.forEach((c) => { if (!visited.has(c.id)) { visited.add(c.id); columns.push([c.id]); } });

      const colWidths = columns.map((col) => Math.max(...col.map(wOf)));
      const xs = colX(colWidths);
      columns.forEach((col, ci) => {
        let y = Y0;
        for (const id of col) {
          placed[id] = { x: xs[ci] + (colWidths[ci] - wOf(id)) / 2, y };
          y += hOf(id) + GAP;
        }
      });
    } else if (mode === 'flow' && hasEdges) {
      // Main chain flows left→right on a single row; the first child continues the
      // row, every extra branch drops to a fresh row below. x = depth column.
      const maxDepth = Math.max(0, ...children.map((c) => depth.get(c.id)!));
      const colWidths: number[] = Array.from({ length: maxDepth + 1 }, () => 0);
      for (const c of children) colWidths[depth.get(c.id)!] = Math.max(colWidths[depth.get(c.id)!], nodeSize(c).w);
      const xs = colX(colWidths);
      const rowH = Math.max(...children.map((c) => nodeSize(c).h));

      const rowOf = new Map<string, number>();
      const visited = new Set<string>();
      let nextRow = -1;
      const flow = (id: string, row: number) => {
        if (visited.has(id)) return;
        visited.add(id); rowOf.set(id, row);
        const kids = kidsOf(id).filter((k) => !visited.has(k));
        kids.forEach((k, i) => flow(k, i === 0 ? row : (nextRow += 1)));
      };
      roots.forEach((r) => { if (!visited.has(r)) flow(r, (nextRow += 1)); });
      children.forEach((c) => { if (!visited.has(c.id)) { visited.add(c.id); rowOf.set(c.id, (nextRow += 1)); } });

      for (const c of children) {
        const d = depth.get(c.id)!;
        placed[c.id] = {
          x: xs[d] + (colWidths[d] - nodeSize(c).w) / 2,
          y: Y0 + rowOf.get(c.id)! * (rowH + GAP) + (rowH - nodeSize(c).h) / 2,
        };
      }
    } else {
      // 'grid' (and fallback when a group has no internal connections).
      const ordered = [...children].sort((a, b) => origOrder(a.id, b.id));
      const cols = Math.max(1, Math.ceil(Math.sqrt(ordered.length)));
      let cellW = 0, cellH = 0;
      for (const c of ordered) { const { w, h } = nodeSize(c); cellW = Math.max(cellW, w); cellH = Math.max(cellH, h); }
      ordered.forEach((c, i) => {
        const col = i % cols, row = Math.floor(i / cols);
        const { w, h } = nodeSize(c);
        placed[c.id] = {
          x: X0 + col * (cellW + GAP) + (cellW - w) / 2,
          y: Y0 + row * (cellH + GAP) + (cellH - h) / 2,
        };
      });
    }

    let next = nodes.map((n) => {
      if (n.id === groupId) return { ...n, data: { ...n.data, layout: mode } as CanvasNodeData };
      return placed[n.id] ? { ...n, position: placed[n.id] } : n;
    });
    next = recomputeGroupNodes(next, groupId);
    set({ nodes: next, isDirty: true, saveStatus: 'unsaved' });
  },

  toggleStudioPanel: () => set((s) => ({ studioPanelOpen: !s.studioPanelOpen })),
  setStudioPanelOpen: (open) => set({ studioPanelOpen: open }),
  setStudioPanelWidth: (width) => set({ studioPanelWidth: Math.max(320, Math.min(600, width)) }),
  setActiveStudioTab: (tab) => set({ activeStudioTab: tab }),
}));
