import { useEffect, useRef, useState } from "react";
import { useCanvasStore } from "@/stores/canvasStore";

/**
 * Whole-card 3D tilt + drop highlight while a connection is being dragged.
 *
 * React Flow owns the pointer during a connection drag, so a node's own
 * onMouseMove/Enter may never fire. We listen on `window` in the CAPTURE phase
 * (so React Flow can't stop the event before it reaches us) and hit-test the
 * card's bounding rect ourselves. Works for any node type.
 */
export function useConnectTilt<T extends HTMLElement = HTMLDivElement>() {
  const connecting = useCanvasStore((s) => s.connecting);
  const cardRef = useRef<T>(null);
  const [connectHover, setConnectHover] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  useEffect(() => {
    if (!connecting) {
      setConnectHover(false);
      setTilt({ rx: 0, ry: 0 });
      return;
    }
    const onMove = (e: PointerEvent) => {
      const el = cardRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (inside) {
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        setConnectHover(true);
        setTilt({ rx: -py * 16, ry: px * 16 });
      } else {
        setConnectHover(false);
        setTilt({ rx: 0, ry: 0 });
      }
    };
    window.addEventListener("pointermove", onMove, true);
    return () => {
      window.removeEventListener("pointermove", onMove, true);
      setConnectHover(false);
      setTilt({ rx: 0, ry: 0 });
    };
  }, [connecting]);

  return { connecting, connectHover, tilt, cardRef };
}

/** Inline transform style for a tilted card. */
export function tiltStyle(connectHover: boolean, tilt: { rx: number; ry: number }) {
  return {
    transformStyle: "preserve-3d" as const,
    transform: connectHover
      ? `perspective(700px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(1.03)`
      : undefined,
    transition: "transform 0.08s ease-out, border-color 0.2s, box-shadow 0.2s",
  };
}
