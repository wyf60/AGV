"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function ScaledWorkspaceCard({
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
