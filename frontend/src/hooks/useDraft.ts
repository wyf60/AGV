"use client";

import { useState, useCallback, useRef, useEffect } from "react";

const PREFIX = "agv-draft:";
const DEBOUNCE_MS = 500;

function readFromStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeToStorage<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // localStorage full or unavailable — silently ignore
  }
}

function removeFromStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {}
}

/**
 * useState + localStorage 持久化草稿。
 * SSR-safe: 首次渲染使用 defaultValue，hydration 后从 localStorage 恢复。
 *
 * @returns [value, setValue, clearDraft, hasDraft]
 *  - hasDraft: localStorage 里确实有值（用于显示"已恢复草稿"提示）
 */
export function useDraft<T>(
  key: string,
  defaultValue: T,
): [T, (v: T | ((prev: T) => T)) => void, () => void, boolean] {
  const [value, setValueRaw] = useState<T>(defaultValue);
  const [hasDraft, setHasDraft] = useState(false);

  const hydratedRef = useRef(false);

  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const stored = readFromStorage(key, defaultValue);
    const exists = localStorage.getItem(PREFIX + key) !== null;
    if (exists) {
      setValueRaw(stored);
      setHasDraft(true);
    }
  }, [key, defaultValue]);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setValue = useCallback(
    (v: T | ((prev: T) => T)) => {
      setValueRaw((prev) => {
        const next = typeof v === "function" ? (v as (p: T) => T)(prev) : v;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => writeToStorage(key, next), DEBOUNCE_MS);
        return next;
      });
    },
    [key],
  );

  const clearDraft = useCallback(() => {
    removeFromStorage(key);
    setValueRaw(defaultValue);
    setHasDraft(false);
  }, [key, defaultValue]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return [value, setValue, clearDraft, hasDraft];
}
