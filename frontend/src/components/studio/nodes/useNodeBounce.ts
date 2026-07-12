import { useEffect, useRef } from "react";
import { useAnimationControls } from "framer-motion";
import { useCanvasStore } from "@/stores/canvasStore";

/**
 * "Q弹" jelly bounce for a node card, plus its mount entrance.
 *
 * The store bumps a per-node nonce (`nodeBounce[id]`) when the card snaps into /
 * out of a group; we replay a springy squash-and-stretch keyframe whenever that
 * nonce changes. The mount entrance is driven from here too so a single
 * `animate={controls}` source owns the element's scale (avoids clashing with a
 * declarative `animate` prop).
 *
 * Usage: `const bounce = useNodeBounce(id)` then on the root card motion.div:
 *   `<motion.div initial={{ opacity: 0, scale: 0.8 }} animate={bounce}>`
 */
export function useNodeBounce(id: string, mountScale = 0.8) {
  const nonce = useCanvasStore((s) => s.nodeBounce[id] || 0);
  const controls = useAnimationControls();
  const first = useRef(true);

  useEffect(() => {
    controls.start({
      opacity: 1,
      scale: 1,
      transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    controls.start({
      scale: [1, 0.97, 1.025, 0.992, 1],
      transition: {
        duration: 0.42,
        ease: "easeOut",
        times: [0, 0.22, 0.5, 0.76, 1],
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonce]);

  return { controls, initial: { opacity: 0, scale: mountScale } };
}
