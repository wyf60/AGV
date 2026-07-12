import type { Node } from '@xyflow/react';
import { generateNodeId, type CanvasNodeData } from '@/stores/canvasStore';

const DEFAULT_NODE_WIDTH = 280;
const DEFAULT_NODE_HEIGHT = 200;

export function alignNodes(
  nodes: Node[],
  selectedIds: string[],
  direction: 'left' | 'right' | 'top' | 'bottom' | 'center-h' | 'center-v',
): Node[] {
  if (selectedIds.length < 2) return nodes;

  const selected = nodes.filter((n) => selectedIds.includes(n.id));
  if (selected.length < 2) return nodes;

  let targetValue: number;

  switch (direction) {
    case 'left':
      targetValue = Math.min(...selected.map((n) => n.position.x));
      return nodes.map((n) =>
        selectedIds.includes(n.id) ? { ...n, position: { ...n.position, x: targetValue } } : n,
      );

    case 'right': {
      const maxRight = Math.max(
        ...selected.map((n) => n.position.x + (n.measured?.width ?? DEFAULT_NODE_WIDTH)),
      );
      return nodes.map((n) =>
        selectedIds.includes(n.id)
          ? {
              ...n,
              position: {
                ...n.position,
                x: maxRight - (n.measured?.width ?? DEFAULT_NODE_WIDTH),
              },
            }
          : n,
      );
    }

    case 'top':
      targetValue = Math.min(...selected.map((n) => n.position.y));
      return nodes.map((n) =>
        selectedIds.includes(n.id) ? { ...n, position: { ...n.position, y: targetValue } } : n,
      );

    case 'bottom': {
      const maxBottom = Math.max(
        ...selected.map((n) => n.position.y + (n.measured?.height ?? DEFAULT_NODE_HEIGHT)),
      );
      return nodes.map((n) =>
        selectedIds.includes(n.id)
          ? {
              ...n,
              position: {
                ...n.position,
                y: maxBottom - (n.measured?.height ?? DEFAULT_NODE_HEIGHT),
              },
            }
          : n,
      );
    }

    case 'center-h': {
      const xs = selected.map((n) => n.position.x);
      targetValue = (Math.min(...xs) + Math.max(...xs)) / 2;
      return nodes.map((n) =>
        selectedIds.includes(n.id) ? { ...n, position: { ...n.position, x: targetValue } } : n,
      );
    }

    case 'center-v': {
      const ys = selected.map((n) => n.position.y);
      targetValue = (Math.min(...ys) + Math.max(...ys)) / 2;
      return nodes.map((n) =>
        selectedIds.includes(n.id) ? { ...n, position: { ...n.position, y: targetValue } } : n,
      );
    }
  }
}

export function distributeNodes(
  nodes: Node[],
  selectedIds: string[],
  direction: 'horizontal' | 'vertical',
): Node[] {
  if (selectedIds.length < 3) return nodes;

  const selected = nodes.filter((n) => selectedIds.includes(n.id));
  if (selected.length < 3) return nodes;

  const positionMap = new Map<string, { x: number; y: number }>();

  if (direction === 'horizontal') {
    const sorted = [...selected].sort((a, b) => a.position.x - b.position.x);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalSpan = last.position.x - first.position.x;
    const step = totalSpan / (sorted.length - 1);

    sorted.forEach((n, i) => {
      positionMap.set(n.id, { x: first.position.x + step * i, y: n.position.y });
    });
  } else {
    const sorted = [...selected].sort((a, b) => a.position.y - b.position.y);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const totalSpan = last.position.y - first.position.y;
    const step = totalSpan / (sorted.length - 1);

    sorted.forEach((n, i) => {
      positionMap.set(n.id, { x: n.position.x, y: first.position.y + step * i });
    });
  }

  return nodes.map((n) => {
    const newPos = positionMap.get(n.id);
    return newPos ? { ...n, position: newPos } : n;
  });
}

export function duplicateNodes(
  nodes: Node[],
  selectedIds: string[],
): { newNodes: Node[]; idMap: Record<string, string> } {
  const selected = nodes.filter((n) => selectedIds.includes(n.id));
  if (selected.length === 0) return { newNodes: [], idMap: {} };

  const idMap: Record<string, string> = {};
  const newNodes: Node[] = selected.map((n) => {
    const data = n.data as CanvasNodeData;
    const newId = generateNodeId(data.type);
    idMap[n.id] = newId;

    const clonedData: CanvasNodeData = { ...JSON.parse(JSON.stringify(data)), generating: false };

    return {
      ...n,
      id: newId,
      position: { x: n.position.x + 40, y: n.position.y + 40 },
      data: clonedData,
      selected: false,
    };
  });

  return { newNodes, idMap };
}

export function treeLayout(
  nodes: Node[],
  edges: { source: string; target: string }[],
  options: { direction?: 'horizontal' | 'vertical'; spacing?: number; layerGap?: number } = {},
): Node[] {
  const { direction = 'horizontal', spacing = 60, layerGap = 300 } = options;

  const targetIds = new Set(edges.map((e) => e.target));
  const rootIds = nodes.filter((n) => !targetIds.has(n.id)).map((n) => n.id);
  if (rootIds.length === 0 && nodes.length > 0) rootIds.push(nodes[0].id);

  const layers: string[][] = [];
  const visited = new Set<string>();
  let current = [...rootIds];

  while (current.length > 0) {
    const layer: string[] = [];
    const next: string[] = [];
    for (const id of current) {
      if (visited.has(id)) continue;
      visited.add(id);
      layer.push(id);
      for (const e of edges) {
        if (e.source === id && !visited.has(e.target)) {
          next.push(e.target);
        }
      }
    }
    if (layer.length > 0) layers.push(layer);
    current = next;
  }

  for (const n of nodes) {
    if (!visited.has(n.id)) {
      if (layers.length === 0) layers.push([]);
      layers[layers.length - 1].push(n.id);
    }
  }

  const positions: Record<string, { x: number; y: number }> = {};
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li];
    for (let ni = 0; ni < layer.length; ni++) {
      if (direction === 'horizontal') {
        positions[layer[ni]] = { x: li * layerGap, y: ni * spacing * 3.5 };
      } else {
        positions[layer[ni]] = { x: ni * spacing * 4, y: li * layerGap };
      }
    }
  }

  return nodes.map((n) => (positions[n.id] ? { ...n, position: positions[n.id] } : n));
}

export function gridLayout(
  nodes: Node[],
  options: {
    columns?: number;
    gapX?: number;
    gapY?: number;
    startX?: number;
    startY?: number;
  } = {},
): Node[] {
  const {
    columns = Math.ceil(Math.sqrt(nodes.length)),
    gapX = 320,
    gapY = 280,
    startX = 50,
    startY = 50,
  } = options;

  return nodes.map((n, i) => ({
    ...n,
    position: {
      x: startX + (i % columns) * gapX,
      y: startY + Math.floor(i / columns) * gapY,
    },
  }));
}
