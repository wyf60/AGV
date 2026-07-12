"use client";

import { useCallback, useRef, useEffect, useState } from "react";
import {
  ReactFlow,
  MiniMap,
  Controls,
  Background,
  BackgroundVariant,
  SelectionMode,
  type Node,
  type NodeTypes,
  type EdgeTypes,
  useReactFlow,
} from "@xyflow/react";

import {
  useCanvasStore,
  generateNodeId,
  type CanvasNodeData,
} from "@/stores/canvasStore";
import { TextNode } from "./nodes/TextNode";
import { ImageNode } from "./nodes/ImageNode";
import { VideoNode } from "./nodes/VideoNode";
import { GroupNode } from "./nodes/GroupNode";
import { CanvasContextMenu, type ContextMenuPosition } from "./CanvasContextMenu";
import { CanvasSearch } from "./CanvasSearch";
import { BatchToolbar } from "./BatchToolbar";
import { NodeGeneratePanel } from "./NodeGeneratePanel";
import { useVideoTaskPoller } from "./useVideoTaskPoller";
import { DeletableEdge } from "./edges/DeletableEdge";
import { StudioToaster } from "./StudioToaster";
import { DragConnectMenu, type ConnectNodeType } from "./DragConnectMenu";
import { uploadFile, isImageFile, isVideoFile } from "@/lib/uploadFile";
import { toast } from "@/stores/toastStore";

const nodeTypes: NodeTypes = {
  text: TextNode as any,
  image: ImageNode as any,
  video: VideoNode as any,
  group: GroupNode as any,
};

const edgeTypes: EdgeTypes = {
  default: DeletableEdge as any,
  deletable: DeletableEdge as any,
};

export function StudioCanvas() {
  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    addNode,
    removeNode,
    setSelectedNodeId,
    isValidConnection,
    createConnectedNode,
    undo,
    redo,
  } = useCanvasStore();

  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { screenToFlowPosition, fitView } = useReactFlow();
  const [contextMenu, setContextMenu] = useState<ContextMenuPosition | null>(null);
  // Canvas background grid style — cycled by the "切换网格" context-menu item.
  const [gridMode, setGridMode] = useState<"dots" | "lines" | "none">("dots");
  const connectSourceRef = useRef<string | null>(null);
  const [connectMenu, setConnectMenu] = useState<
    { x: number; y: number; flowX: number; flowY: number; sourceId: string } | null
  >(null);

  // Global async video task poller (survives node switches & reloads).
  useVideoTaskPoller();

  // Register a live "viewport center → flow coords" resolver so the store
  // (and the left panel) can drop new/uploaded nodes where the user is looking.
  useEffect(() => {
    const setFn = useCanvasStore.getState().setViewportCenterFn;
    setFn(() => {
      const el = reactFlowWrapper.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    });
    return () => setFn(null);
  }, [screenToFlowPosition]);

  // Drag-to-create: remember the source node when a connection drag starts,
  // and if it ends on empty canvas, open the "引用该节点生成" picker there.
  const handleConnectStart = useCallback(
    (_e: any, params: { nodeId?: string | null }) => {
      connectSourceRef.current = params?.nodeId ?? null;
      useCanvasStore.getState().setConnecting(true);
    },
    [],
  );

  const handleConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent) => {
      const sourceId = connectSourceRef.current;
      connectSourceRef.current = null;
      useCanvasStore.getState().setConnecting(false);
      if (!sourceId) return;

      const point =
        "changedTouches" in event && event.changedTouches.length
          ? { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY }
          : { x: (event as MouseEvent).clientX, y: (event as MouseEvent).clientY };

      // Whole-card drop: if released over any node, connect to it directly
      // (so users don't have to hit the small target handle). elementFromPoint
      // is reliable regardless of React Flow's handle hit-testing.
      const overEl = document.elementFromPoint(point.x, point.y) as HTMLElement | null;
      const nodeEl = overEl?.closest?.(".react-flow__node") as HTMLElement | null;
      const targetId = nodeEl?.getAttribute("data-id");
      if (targetId && targetId !== sourceId) {
        useCanvasStore.getState().connectNodes(sourceId, targetId);
        return;
      }

      // Dropped on empty canvas → open the "引用该节点生成" picker there.
      const target = event.target as HTMLElement | null;
      const droppedOnPane = !!target?.classList?.contains("react-flow__pane");
      if (!droppedOnPane) return;

      const flow = screenToFlowPosition(point);
      setConnectMenu({ x: point.x, y: point.y, flowX: flow.x, flowY: flow.y, sourceId });
    },
    [screenToFlowPosition],
  );

  const handleConnectPick = useCallback(
    (type: ConnectNodeType) => {
      if (!connectMenu) return;
      // Center the new node roughly on the drop point.
      createConnectedNode(connectMenu.sourceId, type, {
        x: Math.round(connectMenu.flowX),
        y: Math.round(connectMenu.flowY - 100),
      });
      setConnectMenu(null);
    },
    [connectMenu, createConnectedNode],
  );

  const handleSelectionChange = useCallback(
    ({ nodes: selectedNodes }: { nodes: Node[] }) => {
      if (selectedNodes.length === 1) {
        setSelectedNodeId(selectedNodes[0].id);
      } else if (selectedNodes.length === 0) {
        setSelectedNodeId(null);
      }
      useCanvasStore.getState().setSelectedNodeIds(selectedNodes.map((n) => n.id));
    },
    [setSelectedNodeId],
  );

  const handleNodeDrag = useCallback((_e: MouseEvent | TouchEvent, node: Node) => {
    useCanvasStore.getState().setDropTargetForNode(node.id);
  }, []);

  const handleNodeDragStop = useCallback((_e: MouseEvent | TouchEvent, node: Node) => {
    const s = useCanvasStore.getState();
    s.setDropTargetForNode(null);
    s.reconcileNodeGroup(node.id);
  }, []);

  const handleSelectionDrag = useCallback((_e: React.MouseEvent, draggedNodes: Node[]) => {
    if (draggedNodes[0]) useCanvasStore.getState().setDropTargetForNode(draggedNodes[0].id);
  }, []);

  const handleSelectionDragStop = useCallback((_e: React.MouseEvent, draggedNodes: Node[]) => {
    const s = useCanvasStore.getState();
    s.setDropTargetForNode(null);
    draggedNodes.forEach((n) => s.reconcileNodeGroup(n.id));
  }, []);

  const handlePaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setContextMenu(null);
  }, [setSelectedNodeId]);

  const handleNodeClick = useCallback(
    (_: any, node: Node) => {
      setSelectedNodeId(node.id);
    },
    [setSelectedNodeId],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable) return;

      if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "Z" || (e.key === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
        return;
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        const currentId = useCanvasStore.getState().selectedNodeId;
        if (currentId) {
          e.preventDefault();
          removeNode(currentId);
        }
      }
      if (e.key === "f" && !e.ctrlKey && !e.metaKey) {
        fitView({ duration: 400 });
      }
      if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
      }
      // Ctrl+D — duplicate selected node
      if ((e.ctrlKey || e.metaKey) && e.key === "d") {
        e.preventDefault();
        const store = useCanvasStore.getState();
        const selId = store.selectedNodeId;
        if (!selId) return;
        const selNode = store.nodes.find((n) => n.id === selId);
        if (!selNode) return;
        const nd = selNode.data as CanvasNodeData;
        const newId = generateNodeId(nd.type);
        const newData = JSON.parse(JSON.stringify(nd));
        delete newData.generating;
        store.addNode({
          id: newId,
          type: nd.type,
          position: { x: selNode.position.x + 40, y: selNode.position.y + 40 },
          data: newData,
        });
        store.setSelectedNodeId(newId);
      }
      // Ctrl+G — group selected nodes
      if ((e.ctrlKey || e.metaKey) && e.key === "g") {
        e.preventDefault();
        useCanvasStore.getState().groupSelectedNodes();
        return;
      }
      // Ctrl+L — toggle lock on selected node
      if ((e.ctrlKey || e.metaKey) && e.key === "l") {
        e.preventDefault();
        const selId = useCanvasStore.getState().selectedNodeId;
        if (selId) useCanvasStore.getState().toggleNodeLock(selId);
        return;
      }
      // Escape — deselect / close context menu
      if (e.key === "Escape") {
        setContextMenu(null);
        useCanvasStore.getState().setSelectedNodeId(null);
      }
      // T/I/V — quick create nodes at center
      if (e.key === "t" && !e.ctrlKey && !e.metaKey) {
        const id = generateNodeId("text");
        addNode({ id, type: "text", position: { x: 200 + Math.random() * 200, y: 200 + Math.random() * 200 }, data: { type: "text", label: "文本", content: "" } });
        setSelectedNodeId(id);
      }
      if (e.key === "i" && !e.ctrlKey && !e.metaKey) {
        const id = generateNodeId("image");
        addNode({ id, type: "image", position: { x: 200 + Math.random() * 200, y: 200 + Math.random() * 200 }, data: { type: "image", label: "图片", imageUrl: null, source: null } });
        setSelectedNodeId(id);
      }
      if (e.key === "v" && !e.ctrlKey && !e.metaKey) {
        const id = generateNodeId("video");
        addNode({ id, type: "video", position: { x: 200 + Math.random() * 200, y: 200 + Math.random() * 200 }, data: { type: "video", label: "视频", videoUrl: null, source: null } });
        setSelectedNodeId(id);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [removeNode, fitView, undo, redo, addNode, setSelectedNodeId]);

  // Double-click on wrapper to create text node
  const handleWrapperDoubleClick = useCallback(
    (event: React.MouseEvent) => {
      const target = event.target as HTMLElement;
      // Skip when double-clicking a node, an edge (SVG path lives in
      // .react-flow__edge, not .react-flow__node), or an edge's label/affordance.
      if (
        target.closest(".react-flow__node") ||
        target.closest(".react-flow__edge") ||
        target.closest(".react-flow__edgelabel-renderer")
      )
        return;

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      const id = generateNodeId("text");
      addNode({
        id,
        type: "text",
        position,
        data: { type: "text", label: "文本", content: "" },
      });
      setTimeout(() => setSelectedNodeId(id), 50);
    },
    [screenToFlowPosition, addNode, setSelectedNodeId],
  );

  const handlePaneContextMenu = useCallback(
    (event: MouseEvent | React.MouseEvent) => {
      event.preventDefault();
      setContextMenu({ x: event.clientX, y: event.clientY });
    },
    [],
  );

  const handleNodeContextMenu = useCallback(
    (event: MouseEvent | React.MouseEvent, node: Node) => {
      event.preventDefault();
      const isGroup = node.type === "group";
      // If several nodes are box-selected and we right-click one of them, treat it
      // as a selection so the user can group straight away.
      const selIds = useCanvasStore.getState().selectedNodeIds;
      const multi = !isGroup && selIds.length >= 2 && selIds.includes(node.id);
      setContextMenu({
        x: event.clientX,
        y: event.clientY,
        nodeId: node.id,
        kind: isGroup ? "group" : multi ? "selection" : "node",
      });
    },
    [],
  );

  const handleSelectionContextMenu = useCallback(
    (event: React.MouseEvent, _nodes: Node[]) => {
      event.preventDefault();
      setContextMenu({ x: event.clientX, y: event.clientY, kind: "selection" });
    },
    [],
  );

  const handleContextMenuAction = useCallback(
    (action: string, pos: ContextMenuPosition) => {
      const flowPos = screenToFlowPosition({ x: pos.x, y: pos.y });

      switch (action) {
        case "add-text": {
          const id = generateNodeId("text");
          addNode({ id, type: "text", position: flowPos, data: { type: "text", label: "文本", content: "" } });
          setTimeout(() => setSelectedNodeId(id), 50);
          break;
        }
        case "add-image": {
          const id = generateNodeId("image");
          addNode({ id, type: "image", position: flowPos, data: { type: "image", label: "图片", imageUrl: null, source: null } });
          setTimeout(() => setSelectedNodeId(id), 50);
          break;
        }
        case "add-video": {
          const id = generateNodeId("video");
          addNode({ id, type: "video", position: flowPos, data: { type: "video", label: "视频", videoUrl: null, source: null } });
          setTimeout(() => setSelectedNodeId(id), 50);
          break;
        }
        case "fit-view":
          fitView({ duration: 400 });
          break;
        case "delete":
          if (pos.nodeId) removeNode(pos.nodeId);
          break;
        case "duplicate":
          if (pos.nodeId) {
            const srcNode = useCanvasStore.getState().nodes.find((n) => n.id === pos.nodeId);
            if (srcNode) {
              const nd = srcNode.data as CanvasNodeData;
              const newId = generateNodeId(nd.type);
              const newData = JSON.parse(JSON.stringify(nd));
              delete newData.generating;
              addNode({
                id: newId,
                type: nd.type,
                position: { x: srcNode.position.x + 40, y: srcNode.position.y + 40 },
                data: newData,
              });
              setSelectedNodeId(newId);
            }
          }
          break;
        case "generate":
          if (pos.nodeId) {
            setSelectedNodeId(pos.nodeId);
          }
          break;
        case "disconnect":
          if (pos.nodeId) {
            const store = useCanvasStore.getState();
            const remaining = store.edges.filter(
              (e) => e.source !== pos.nodeId && e.target !== pos.nodeId,
            );
            if (remaining.length !== store.edges.length) {
              store._pushHistory();
              useCanvasStore.setState({
                edges: remaining,
                isDirty: true,
                saveStatus: "unsaved",
              });
            }
          }
          break;
        case "group":
          useCanvasStore.getState().groupSelectedNodes();
          break;
        case "delete-selection": {
          const store = useCanvasStore.getState();
          const ids = new Set(store.selectedNodeIds.length ? store.selectedNodeIds : pos.nodeId ? [pos.nodeId] : []);
          if (ids.size) {
            store._pushHistory();
            useCanvasStore.setState((s) => ({
              nodes: s.nodes.filter((n) => !ids.has(n.id)),
              edges: s.edges.filter((e) => !ids.has(e.source) && !ids.has(e.target)),
              selectedNodeIds: [],
              selectedNodeId: null,
              isDirty: true,
              saveStatus: "unsaved",
            }));
          }
          break;
        }
        case "ungroup":
          if (pos.nodeId) useCanvasStore.getState().ungroupNode(pos.nodeId);
          break;
        case "arrange-tree":
          if (pos.nodeId) useCanvasStore.getState().arrangeGroup(pos.nodeId, "tree");
          break;
        case "arrange-flow":
          if (pos.nodeId) useCanvasStore.getState().arrangeGroup(pos.nodeId, "flow");
          break;
        case "arrange-columns":
          if (pos.nodeId) useCanvasStore.getState().arrangeGroup(pos.nodeId, "columns");
          break;
        case "arrange-grid":
          if (pos.nodeId) useCanvasStore.getState().arrangeGroup(pos.nodeId, "grid");
          break;
        case "toggle-lock":
          if (pos.nodeId) useCanvasStore.getState().toggleNodeLock(pos.nodeId);
          break;
        case "toggle-grid":
          setGridMode((m) => (m === "dots" ? "lines" : m === "lines" ? "none" : "dots"));
          break;
      }
    },
    [screenToFlowPosition, addNode, setSelectedNodeId, fitView, removeNode],
  );

  const handleDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const handleDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault();
      const nodeType = event.dataTransfer.getData("application/agv-node-type");

      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      // Handle node type drag from left panel
      if (nodeType && ["text", "image", "video"].includes(nodeType)) {
        const id = generateNodeId(nodeType as any);
        let data: CanvasNodeData;
        if (nodeType === "text") {
          data = { type: "text", label: "文本", content: "" };
        } else if (nodeType === "image") {
          data = { type: "image", label: "图片", imageUrl: null, source: null };
        } else {
          data = { type: "video", label: "视频", videoUrl: null, source: null };
        }
        addNode({ id, type: nodeType, position, data });
        return;
      }

      // Handle file drops
      const files = event.dataTransfer.files;
      if (!files || files.length === 0) return;

      for (const file of Array.from(files)) {
        const isImage = isImageFile(file);
        const isVideo = isVideoFile(file);
        if (!isImage && !isVideo) {
          toast.error(`不支持的文件类型：${file.name}`);
          continue;
        }

        try {
          const result = await uploadFile(file, "canvas");

          const id = generateNodeId(isImage ? "image" : "video");
          const data: CanvasNodeData = isImage
            ? { type: "image", label: file.name, imageUrl: result.url, source: "upload" }
            : { type: "video", label: file.name, videoUrl: result.url, source: "upload" };

          addNode({
            id,
            type: isImage ? "image" : "video",
            position: { x: position.x, y: position.y },
            data,
          });
          position.y += 280;
          toast.success(`已上传：${file.name}`);
        } catch (err: any) {
          toast.error(`上传失败：${err?.message || file.name}`);
        }
      }
    },
    [screenToFlowPosition, addNode],
  );

  return (
    <div
      ref={reactFlowWrapper}
      className="h-full w-full"
      onDoubleClick={handleWrapperDoubleClick}
    >
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onConnectStart={handleConnectStart}
        onConnectEnd={handleConnectEnd}
        onSelectionChange={handleSelectionChange}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onSelectionDrag={handleSelectionDrag}
        onSelectionDragStop={handleSelectionDragStop}
        onPaneClick={handlePaneClick}
        onNodeClick={handleNodeClick}
        onPaneContextMenu={handlePaneContextMenu}
        onNodeContextMenu={handleNodeContextMenu}
        onSelectionContextMenu={handleSelectionContextMenu}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        isValidConnection={isValidConnection as any}
        defaultViewport={{ x: 0, y: 0, zoom: 1 }}
        snapToGrid
        snapGrid={[16, 16]}
        defaultEdgeOptions={{
          animated: false,
          type: "default",
          style: { stroke: "rgba(126,142,158,0.3)", strokeWidth: 1 },
        }}
        connectionLineStyle={{ stroke: "rgba(103,232,249,0.55)", strokeWidth: 1.25 }}
        proOptions={{ hideAttribution: true }}
        className="studio-canvas"
        minZoom={0.1}
        maxZoom={4}
        selectionOnDrag
        selectionMode={SelectionMode.Partial}
        panOnDrag={[1, 2]}
        panOnScroll
        multiSelectionKeyCode={["Shift", "Control"]}
        connectionRadius={32}
      >
        {gridMode === "dots" && (
          <Background
            variant={BackgroundVariant.Dots}
            gap={24}
            size={1}
            color="rgba(103,232,249,0.07)"
          />
        )}
        {gridMode === "lines" && (
          <Background
            variant={BackgroundVariant.Lines}
            gap={24}
            size={1}
            color="rgba(103,232,249,0.08)"
          />
        )}
        <Controls position="bottom-right" showInteractive={false} />
        <MiniMap
          nodeColor={(node) => {
            const t = (node.data as any)?.type;
            if (t === "text") return "#7dd3fc";
            if (t === "image") return "#34d399";
            if (t === "video") return "#fbbf24";
            return "#7dd3fc";
          }}
          maskColor="rgba(0,0,0,0.78)"
          pannable
          zoomable
          position="bottom-right"
          style={{ marginBottom: 48 }}
        />
        <NodeGeneratePanel />
      </ReactFlow>
      <CanvasSearch />
      <BatchToolbar />
      <StudioToaster />

      {connectMenu && (
        <DragConnectMenu
          x={connectMenu.x}
          y={connectMenu.y}
          onPick={handleConnectPick}
          onClose={() => setConnectMenu(null)}
        />
      )}

      {contextMenu && (
        <CanvasContextMenu
          position={contextMenu}
          onClose={() => setContextMenu(null)}
          onAction={handleContextMenuAction}
        />
      )}
    </div>
  );
}
