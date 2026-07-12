"use client";

import { useState, useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { Cpu, ChevronDown, Check } from "lucide-react";
import { cn } from "@/lib/utils";

interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
}

export function ModelSelector({ variant = "light" }: { variant?: "light" | "glass" }) {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [active, setActive] = useState<ModelInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api.getModels().then(data => {
      setModels(data.models);
      setActive(data.active);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const handleSwitch = async (modelId: string) => {
    if (modelId === active?.id) {
      setOpen(false);
      return;
    }
    setSwitching(true);
    try {
      const newActive = await api.setActiveModel(modelId);
      setActive(newActive);
    } catch (err) {
      console.error("切换模型失败:", err);
    } finally {
      setSwitching(false);
      setOpen(false);
    }
  };

  if (!active) return null;
  const glass = variant === "glass";

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className={cn(
          "flex h-9 items-center gap-2 rounded-full border px-3 text-xs font-medium transition-all",
          glass
            ? "border-white/[0.09] bg-black/18 text-white/58 backdrop-blur-xl hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/78"
            : "border-gray-200 bg-white text-gray-700 hover:border-gray-300 hover:bg-gray-50",
        )}
      >
        <Cpu className={cn("h-3.5 w-3.5", glass ? "text-cyan-100/58" : "text-indigo-500")} />
        <span className="font-medium">{active.name}</span>
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", glass ? "text-white/42" : "text-gray-400", open && "rotate-180")} />
      </button>

      {open && (
        <div className={cn(
          "absolute left-0 top-full z-50 mt-2 w-72 rounded-xl border py-2 shadow-xl",
          glass
            ? "border-white/10 bg-[#111418]/95 shadow-black/40 backdrop-blur-xl"
            : "border-gray-100 bg-white",
        )}>
          <div className={cn("border-b px-3 py-2", glass ? "border-white/10" : "border-gray-100")}>
            <p className={cn("text-xs font-medium uppercase tracking-wider", glass ? "text-white/35" : "text-gray-400")}>AI 模型</p>
          </div>
          {models.map(model => (
            <button
              key={model.id}
              onClick={() => handleSwitch(model.id)}
              disabled={switching}
              className={cn(
                "flex w-full items-start gap-3 px-3 py-2.5 text-left transition-colors",
                glass ? "hover:bg-white/[0.07]" : "hover:bg-indigo-50/60",
              )}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={cn("text-sm font-medium", glass ? "text-white/82" : "text-gray-800")}>{model.name}</span>
                  <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", glass ? "bg-white/10 text-white/42" : "bg-gray-100 text-gray-500")}>
                    {model.provider === "deepseek" ? "DeepSeek" : model.provider === "anthropic" ? "Anthropic" : model.provider === "openai" ? "OpenAI" : model.provider}
                  </span>
                </div>
                <p className={cn("mt-0.5 truncate text-xs", glass ? "text-white/32" : "text-gray-400")}>{model.description}</p>
              </div>
              {model.id === active.id && (
                <Check className={cn("mt-0.5 h-4 w-4 flex-shrink-0", glass ? "text-cyan-100" : "text-indigo-500")} />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
