"use client";

import { memo, useState, useRef, useEffect } from "react";
import { type NodeProps } from "@xyflow/react";
import { motion, animate } from "framer-motion";
import { Group, Trash2, Unlock, GripVertical, LayoutGrid, Network, Columns3, Workflow } from "lucide-react";
import { useCanvasStore, type CanvasNodeData, type GroupLayout } from "@/stores/canvasStore";

const LAYOUTS: { key: GroupLayout; Icon: typeof LayoutGrid; title: string }[] = [
  { key: "tree", Icon: Network, title: "树状排列（按连线代际分列，父级→子级→并列子级）" },
  { key: "flow", Icon: Workflow, title: "横向流动（主链左→右走一行，分叉向下另起一行）" },
  { key: "columns", Icon: Columns3, title: "父列排列（每个父级一竖列，后代在其下方堆叠）" },
  { key: "grid", Icon: LayoutGrid, title: "网格排列（整齐方阵，不分父子）" },
];

type GroupEdge = "left" | "right" | "top" | "bottom";

/**
 * A localized, smooth bump along the straight segment A→B of an edge. The apex
 * sits at fraction `t` (0..1) of the segment, displaced by `bow` px along the
 * inward normal (positive = inward, negative = outward). Returns the SVG commands
 * that replace the plain `L bx by`. Used so the rubber-band bulge follows the
 * exact spot a card crosses, instead of always bowing the whole side.
 */
function bumpSegment(
  ax: number, ay: number, bx: number, by: number,
  inX: number, inY: number, t: number, bow: number,
): string {
  const L = Math.hypot(bx - ax, by - ay);
  if (L < 6 || Math.abs(bow) < 0.3) return `L ${bx} ${by}`;
  const dx = (bx - ax) / L, dy = (by - ay) / L; // unit direction A→B
  const hw = Math.min(L / 2 - 1, Math.max(40, Math.abs(bow) * 2)); // half-width of bump
  const along = Math.min(Math.max(t * L, hw), L - hw); // keep bump inside the edge
  const cx = ax + dx * along, cy = ay + dy * along;     // bump center on the line
  const sx = cx - dx * hw, sy = cy - dy * hw;           // bump start
  const ex = cx + dx * hw, ey = cy + dy * hw;           // bump end
  const apx = cx + inX * bow, apy = cy + inY * bow;     // apex (displaced)
  const k = hw * 0.5;
  return [
    `L ${sx} ${sy}`,
    `C ${sx + dx * k} ${sy + dy * k} ${apx - dx * k} ${apy - dy * k} ${apx} ${apy}`,
    `C ${apx + dx * k} ${apy + dy * k} ${ex - dx * k} ${ey - dy * k} ${ex} ${ey}`,
    `L ${bx} ${by}`,
  ].join(" ");
}

/**
 * Closed rounded-rect outline. One edge can carry a localized rubber-band bump at
 * position `t` (along that edge). The same path is used for BOTH the fill and the
 * stroke, so the translucent background deforms together with the border.
 */
function buildBorderPath(
  w: number, h: number, radius: number, edge: GroupEdge | null, bow: number, t = 0.5,
): string {
  if (w <= 2 || h <= 2) return "";
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  const seg = (e: GroupEdge, ax: number, ay: number, bx: number, by: number, inX: number, inY: number, fb: string) =>
    edge === e ? bumpSegment(ax, ay, bx, by, inX, inY, t, bow) : fb;
  return [
    `M ${r} 0`,
    seg("top", r, 0, w - r, 0, 0, 1, `L ${w - r} 0`),
    `Q ${w} 0 ${w} ${r}`,
    seg("right", w, r, w, h - r, -1, 0, `L ${w} ${h - r}`),
    `Q ${w} ${h} ${w - r} ${h}`,
    seg("bottom", w - r, h, r, h, 0, -1, `L ${r} ${h}`),
    `Q 0 ${h} 0 ${h - r}`,
    seg("left", 0, h - r, 0, r, 1, 0, `L 0 ${r}`),
    `Q 0 0 ${r} 0`,
    "Z",
  ].join(" ");
}

function GroupNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as unknown as CanvasNodeData & { type: "group" };
  const updateNodeData = useCanvasStore((s) => s.updateNodeData);
  const removeNode = useCanvasStore((s) => s.removeNode);
  const ungroupNode = useCanvasStore((s) => s.ungroupNode);
  const arrangeGroup = useCanvasStore((s) => s.arrangeGroup);
  const [editingLabel, setEditingLabel] = useState(false);
  const [hovered, setHovered] = useState(false);
  const labelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingLabel && labelRef.current) {
      labelRef.current.focus();
      labelRef.current.select();
    }
  }, [editingLabel]);

  const isDropTarget = useCanvasStore((s) => s.dropTargetGroupId === id);

  // ── Rubber-band edge feedback ──
  // (a) one-shot "twang" when a card crosses INTO this group (inward, +bow).
  const edgeNonce = useCanvasStore((s) => (s.dropEdgeGroupId === id ? s.dropEdgeNonce : 0));
  const edgeSide = useCanvasStore((s) => (s.dropEdgeGroupId === id ? s.dropEdge : null));
  // (b) live "stretch" that follows a child being dragged OUT past an edge
  //     (outward = negative bow), then snaps back when it leaves the group.
  const pullAmount = useCanvasStore((s) => (s.dragPullGroupId === id ? s.dragPullAmount : 0));
  const pullEdge = useCanvasStore((s) => (s.dragPullGroupId === id ? s.dragPullEdge : null)) as GroupEdge | null;
  const pullPos = useCanvasStore((s) => (s.dragPullGroupId === id ? s.dragPullPos : 0.5));
  const pulling = pullAmount > 0.01 && !!pullEdge;

  const frameRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // Spring-driven bow (one-shot twangs); live stretch is read straight from store.
  const [springBow, setSpringBow] = useState(0);
  const [springEdge, setSpringEdge] = useState<GroupEdge | null>(null);
  const [springPos, setSpringPos] = useState(0.5);
  const firstEdge = useRef(true);
  const springCtrl = useRef<ReturnType<typeof animate> | null>(null);
  const lastPull = useRef<{ amount: number; edge: GroupEdge | null; pos: number }>({ amount: 0, edge: null, pos: 0.5 });
  const wasPulling = useRef(false);

  // Soft, low-damping, heavy spring → slow jiggly "QQ弹" wobble.
  const SOFT_SPRING = { type: "spring" as const, stiffness: 170, damping: 7, mass: 1, restDelta: 0.05 };
  // Starting amplitude of the drag-IN twang (px, inward).
  const TWANG = 30;

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const cr = entry.contentRect;
      setSize({ w: cr.width, h: cr.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Drag-IN twang: spring an inward bow back to rest.
  useEffect(() => {
    if (firstEdge.current) { firstEdge.current = false; return; }
    if (!edgeSide || pulling) return;
    setSpringEdge(edgeSide);
    setSpringPos(useCanvasStore.getState().dropEdgePos);
    springCtrl.current?.stop();
    springCtrl.current = animate(TWANG, 0, {
      ...SOFT_SPRING,
      onUpdate: (v) => setSpringBow(v),
      onComplete: () => { setSpringBow(0); setSpringEdge(null); },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edgeNonce]);

  // Remember the latest live stretch so the release can spring back from it.
  useEffect(() => {
    if (pulling) lastPull.current = { amount: pullAmount, edge: pullEdge, pos: pullPos };
  }, [pulling, pullAmount, pullEdge, pullPos]);

  // Drag-OUT release: when the card stops pulling (left the group / let go),
  // spring the stretched edge back to rest with the same QQ wobble.
  useEffect(() => {
    if (wasPulling.current && !pulling) {
      setSpringEdge(lastPull.current.edge);
      setSpringPos(lastPull.current.pos);
      springCtrl.current?.stop();
      springCtrl.current = animate(-lastPull.current.amount, 0, {
        ...SOFT_SPRING,
        onUpdate: (v) => setSpringBow(v),
        onComplete: () => { setSpringBow(0); setSpringEdge(null); },
      });
    }
    wasPulling.current = pulling;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulling]);

  // While actively pulling, the edge follows the card (outward); otherwise the
  // spring drives it.
  const renderEdge = pulling ? pullEdge : springEdge;
  const renderBow = pulling ? -pullAmount : springBow;
  const renderPos = pulling ? pullPos : springPos;

  const colorTag = nodeData.colorTag;
  // Selection-box aesthetic (matches .react-flow__selection): solid thin border +
  // translucent indigo fill. Brighter when selected or a drop target.
  const active = selected || isDropTarget;
  const borderColor = colorTag
    || (isDropTarget ? "rgba(99,102,241,0.9)" : active ? "rgba(99,102,241,0.6)" : "rgba(99,102,241,0.4)");
  const fillColor = isDropTarget
    ? "rgba(99,102,241,0.14)"
    : active ? "rgba(99,102,241,0.12)" : "rgba(99,102,241,0.08)";

  return (
    <motion.div
      ref={frameRef}
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      className="group relative h-full w-full"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Single deforming outline: same path fills the translucent background AND
          strokes the border, so the rubber-band bump bends both together. The
          filled path is also the drag surface (cursor-move drags the group). */}
      <svg
        className="absolute inset-0 overflow-visible"
        width={size.w}
        height={size.h}
        style={{ width: "100%", height: "100%", pointerEvents: "none" }}
      >
        <path
          d={buildBorderPath(size.w, size.h, 12, renderEdge, renderBow, renderPos)}
          fill={fillColor}
          stroke={borderColor}
          strokeWidth={1.5}
          className="cursor-move"
          style={{ pointerEvents: "auto", transition: "fill 120ms, stroke 120ms" }}
        />
      </svg>

      {/* Floating label above the frame — primary drag handle (never overlapped by children) */}
      <div className="absolute -top-7 left-0 flex items-center gap-1.5">
        <div
          title="拖动可移动整个分组"
          className={`flex cursor-move items-center gap-1.5 rounded-lg border px-2 py-1 backdrop-blur-md transition-colors ${
            active
              ? "border-cyan-100/32 bg-cyan-100/[0.075]"
              : "border-white/[0.075] bg-[#070a0e]/82"
          }`}
        >
          <GripVertical className="h-3.5 w-3.5 text-slate-500" />
          <Group className="h-3.5 w-3.5 text-cyan-100/68" />
          {editingLabel ? (
            <input
              ref={labelRef}
              defaultValue={nodeData.label || "分组"}
              onBlur={(e) => { setEditingLabel(false); updateNodeData(id, { label: e.target.value || "分组" }); }}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
              className="nodrag nopan h-4 w-24 rounded bg-transparent px-0.5 text-xs text-slate-200 outline-none ring-1 ring-cyan-100/24"
            />
          ) : (
            <span
              className="cursor-text text-xs font-medium text-slate-300"
              onDoubleClick={() => setEditingLabel(true)}
            >
              {nodeData.label || "分组"}
            </span>
          )}
          <span className="text-[10px] text-slate-500">{nodeData.childIds?.length || 0} 项</span>

          <div className="flex items-center gap-0.5 overflow-hidden transition-all" style={{ width: hovered ? 124 : 0 }}>
            {LAYOUTS.map(({ key, Icon, title }) => {
              const activeLayout = ((nodeData.layout as GroupLayout) || "grid") === key;
              return (
                <button
                  key={key}
                  onClick={(e) => { e.stopPropagation(); arrangeGroup(id, key); }}
                  className={`nodrag flex h-4 w-4 items-center justify-center rounded transition-colors ${
                    activeLayout ? "text-emerald-400" : "text-slate-500 hover:text-emerald-400"
                  }`}
                  title={title}
                >
                  <Icon className="h-3 w-3" />
                </button>
              );
            })}
            <span className="mx-0.5 h-3 w-px bg-white/10" />
            <button
              onClick={(e) => { e.stopPropagation(); ungroupNode(id); }}
              className="nodrag flex h-4 w-4 items-center justify-center rounded text-slate-500 transition-colors hover:text-cyan-100/72"
              title="解散分组"
            >
              <Unlock className="h-3 w-3" />
            </button>
            <button
              onClick={(e) => { e.stopPropagation(); removeNode(id); }}
              className="nodrag flex h-4 w-4 items-center justify-center rounded text-slate-500 transition-colors hover:text-red-400"
              title="删除分组及内容"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export const GroupNode = memo(GroupNodeInner);
