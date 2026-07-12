"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, X, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Character, CharacterAppearance, CharacterOverlay } from "@/types/project";

interface CharacterOverlayLayerProps {
  /** shot.characterIds 对应的角色（带 appearances） */
  availableCharacters: Character[];
  overlays: CharacterOverlay[];
  onChange: (overlays: CharacterOverlay[]) => void;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 2.5;

/**
 * 在 PanoramaCameraControl 主画面上叠加角色 PNG，可拖拽/缩放/翻转。
 *
 * 内部使用归一化坐标 (0-1)，渲染时按容器实际像素换算。
 * 拖拽用全局指针事件防止指针跑出元素时丢失捕获。
 */
export function CharacterOverlayLayer({
  availableCharacters,
  overlays,
  onChange,
}: CharacterOverlayLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);

  const [picking, setPicking] = useState(false);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  // 拖拽 / 缩放状态
  const dragRef = useRef<
    | {
        type: "move" | "resize";
        idx: number;
        startPointerX: number;
        startPointerY: number;
        startX: number;
        startY: number;
        startScale: number;
        layerW: number;
        layerH: number;
      }
    | null
  >(null);

  const updateOverlay = useCallback(
    (idx: number, patch: Partial<CharacterOverlay>) => {
      onChange(overlays.map((o, i) => (i === idx ? { ...o, ...patch } : o)));
    },
    [overlays, onChange],
  );

  const removeOverlay = useCallback(
    (idx: number) => {
      onChange(overlays.filter((_, i) => i !== idx));
      setActiveIdx(null);
    },
    [overlays, onChange],
  );

  const flipOverlay = useCallback(
    (idx: number) => {
      updateOverlay(idx, { flipX: !overlays[idx].flipX });
    },
    [overlays, updateOverlay],
  );

  const addOverlay = (charId: string, appearanceId?: string) => {
    const next: CharacterOverlay = {
      characterId: charId,
      appearanceId,
      x: 0.5,
      y: 0.55,
      scale: 0.8,
      flipX: false,
    };
    onChange([...overlays, next]);
    setActiveIdx(overlays.length);
    setPicking(false);
  };

  // 全局指针事件
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      e.preventDefault();
      const dx = (e.clientX - d.startPointerX) / d.layerW;
      const dy = (e.clientY - d.startPointerY) / d.layerH;
      if (d.type === "move") {
        updateOverlay(d.idx, {
          x: clamp01(d.startX + dx),
          y: clamp01(d.startY + dy),
        });
      } else {
        // resize: 用纵向拖动（向下增大）
        const factor = 1 + dy * 2.5;
        updateOverlay(d.idx, {
          scale: clamp(d.startScale * factor, MIN_SCALE, MAX_SCALE),
        });
      }
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [updateOverlay]);

  const startMove = (idx: number) => (e: React.PointerEvent) => {
    if (!layerRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    setActiveIdx(idx);
    const rect = layerRef.current.getBoundingClientRect();
    dragRef.current = {
      type: "move",
      idx,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startX: overlays[idx].x,
      startY: overlays[idx].y,
      startScale: overlays[idx].scale,
      layerW: rect.width,
      layerH: rect.height,
    };
  };

  const startResize = (idx: number) => (e: React.PointerEvent) => {
    if (!layerRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    setActiveIdx(idx);
    const rect = layerRef.current.getBoundingClientRect();
    dragRef.current = {
      type: "resize",
      idx,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startX: overlays[idx].x,
      startY: overlays[idx].y,
      startScale: overlays[idx].scale,
      layerW: rect.width,
      layerH: rect.height,
    };
  };

  const getAppearance = (ov: CharacterOverlay): CharacterAppearance | undefined => {
    const c = availableCharacters.find((c) => c.id === ov.characterId);
    if (!c) return undefined;
    if (ov.appearanceId) {
      return c.appearances.find((a) => a.id === ov.appearanceId) || c.appearances[0];
    }
    return c.appearances[0];
  };

  return (
    <div ref={layerRef} className="absolute inset-0">
      {/* 角色叠加项 */}
      {overlays.map((ov, idx) => {
        const app = getAppearance(ov);
        const url = app?.imageUrl;
        if (!url) return null;
        const isActive = idx === activeIdx;
        // scale 1 = 容器高度 50%；让角色尺寸对画面比例直观
        const sizePct = ov.scale * 50;
        return (
          <div
            key={`${ov.characterId}-${idx}`}
            className={cn(
              "absolute select-none",
              isActive ? "z-20" : "z-10",
            )}
            style={{
              left: `${ov.x * 100}%`,
              top: `${ov.y * 100}%`,
              height: `${sizePct}%`,
              transform: "translate(-50%, -50%)",
              cursor: dragRef.current?.idx === idx && dragRef.current.type === "move" ? "grabbing" : "grab",
            }}
            onPointerDown={(e) => {
              setActiveIdx(idx);
              startMove(idx)(e);
            }}
          >
            <img
              src={url}
              alt=""
              draggable={false}
              className={cn(
                "h-full w-auto object-contain pointer-events-none",
                isActive && "ring-2 ring-indigo-400/70 rounded-md shadow-2xl",
              )}
              style={{ transform: ov.flipX ? "scaleX(-1)" : undefined }}
            />

            {isActive && (
              <>
                {/* 顶部工具条 */}
                <div className="absolute -top-7 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-black/70 backdrop-blur-sm rounded-full px-1.5 py-1 text-white text-[10px] whitespace-nowrap">
                  <button
                    onClick={(e) => { e.stopPropagation(); flipOverlay(idx); }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="px-1.5 py-0.5 rounded hover:bg-white/20"
                    title="水平翻转"
                  >
                    ↔️
                  </button>
                  <span className="text-white/40">·</span>
                  <button
                    onClick={(e) => { e.stopPropagation(); removeOverlay(idx); }}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="px-1.5 py-0.5 rounded hover:bg-red-500/40"
                    title="删除"
                  >
                    <Trash2 className="h-3 w-3 inline" />
                  </button>
                </div>

                {/* 右下角缩放手柄 */}
                <div
                  className="absolute bottom-0 right-0 w-4 h-4 bg-indigo-500 rounded-full border-2 border-white shadow-md cursor-se-resize translate-x-1/2 translate-y-1/2"
                  onPointerDown={startResize(idx)}
                  title="拖动调整大小"
                />
              </>
            )}
          </div>
        );
      })}

      {/* 右上角控制栏：添加角色 */}
      <div className="absolute top-3 right-3 z-30 flex flex-col items-end gap-2 pointer-events-auto">
        <button
          onClick={(e) => { e.stopPropagation(); setPicking((v) => !v); }}
          className="rounded-full bg-indigo-500/90 hover:bg-indigo-600 text-white text-xs px-3 py-1.5 shadow-lg backdrop-blur-sm flex items-center gap-1"
        >
          <Plus className="h-3.5 w-3.5" /> 添加角色到画面
        </button>

        {picking && (
          <div className="rounded-xl bg-white/95 backdrop-blur-sm border border-gray-200 shadow-xl p-3 max-w-[260px]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-gray-700">选择角色</span>
              <button onClick={() => setPicking(false)} className="text-gray-400 hover:text-gray-600">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5 max-h-[280px] overflow-y-auto">
              {availableCharacters.length === 0 && (
                <p className="text-[11px] text-gray-400 text-center py-2">该镜头未关联角色</p>
              )}
              {availableCharacters.map((c) => {
                const app = c.appearances?.[0];
                if (!app?.imageUrl) return null;
                const usedCount = overlays.filter((o) => o.characterId === c.id).length;
                return (
                  <button
                    key={c.id}
                    onClick={() => addOverlay(c.id, app.id)}
                    className="flex items-center gap-2 rounded-lg border border-gray-100 hover:border-indigo-300 hover:bg-indigo-50/50 p-1.5 text-left transition-colors"
                  >
                    <img src={app.imageUrl} alt={c.name} className="h-12 w-9 object-cover rounded" />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-gray-800 truncate">{c.name}</p>
                      <p className="text-[10px] text-gray-400">{c.type}{usedCount > 0 ? ` · 已添加${usedCount}` : ""}</p>
                    </div>
                    <Plus className="h-3.5 w-3.5 text-indigo-500" />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 左下角空白处：选中态提示 */}
      {activeIdx !== null && (
        <div
          className="absolute inset-0 -z-10"
          onPointerDown={() => setActiveIdx(null)}
        />
      )}
    </div>
  );
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
function clamp01(v: number) {
  return clamp(v, 0, 1);
}
