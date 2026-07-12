"use client";

import { useRef, useState, useCallback } from "react";
import { Handle, Position, type HandleProps } from "@xyflow/react";

/**
 * A connection handle with a magnetic micro-interaction: when the cursor gets
 * close, the dot eases toward the pointer (displacement) and scales up, then
 * springs back on leave. React Flow centers handles with a per-position
 * translate(), so the inline transform we apply must ALWAYS re-include that
 * translate, otherwise the dot would jump to the corner.
 */

const BASE_TRANSLATE: Partial<Record<Position, string>> = {
  [Position.Left]: "translate(-50%, -50%)",
  [Position.Right]: "translate(50%, -50%)",
  [Position.Top]: "translate(-50%, -50%)",
  [Position.Bottom]: "translate(-50%, 50%)",
};

const STRENGTH = 0.5; // how strongly the dot follows the cursor
const MAX_OFFSET = 10; // px max displacement toward the cursor
const MAX_SCALE = 1.75;
const FALLOFF = 34; // px; closeness used for the scale ramp

export function MagneticHandle({
  position,
  className,
  ...rest
}: HandleProps & { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState<string | undefined>(undefined);

  const handleMove = useCallback(
    (e: React.MouseEvent) => {
      const el = ref.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);

      let ox = dx * STRENGTH;
      let oy = dy * STRENGTH;
      const mag = Math.hypot(ox, oy);
      if (mag > MAX_OFFSET) {
        ox = (ox / mag) * MAX_OFFSET;
        oy = (oy / mag) * MAX_OFFSET;
      }
      const closeness = Math.max(0, 1 - dist / FALLOFF);
      const scale = 1 + (MAX_SCALE - 1) * closeness;

      const base = BASE_TRANSLATE[position] ?? "translate(-50%, -50%)";
      setTransform(`${base} translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px) scale(${scale.toFixed(3)})`);
    },
    [position],
  );

  const handleLeave = useCallback(() => setTransform(undefined), []);

  return (
    <Handle
      {...rest}
      ref={ref}
      position={position}
      className={className}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      style={transform ? { transform } : undefined}
    />
  );
}
