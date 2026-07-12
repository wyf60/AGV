"use client";

import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react";
import { useToastStore } from "@/stores/toastStore";

const STYLES = {
  success: { icon: CheckCircle2, ring: "border-emerald-500/30", text: "text-emerald-300", iconColor: "text-emerald-400" },
  error: { icon: AlertCircle, ring: "border-rose-500/30", text: "text-rose-200", iconColor: "text-rose-400" },
  info: { icon: Info, ring: "border-indigo-500/30", text: "text-slate-200", iconColor: "text-indigo-400" },
} as const;

export function StudioToaster() {
  const toasts = useToastStore((s) => s.toasts);
  const remove = useToastStore((s) => s.remove);

  return (
    <div className="pointer-events-none fixed bottom-6 left-1/2 z-[10000] flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {toasts.map((t) => {
          const style = STYLES[t.type];
          const Icon = style.icon;
          return (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-auto flex max-w-[420px] items-start gap-2.5 rounded-xl border ${style.ring} bg-[#16161f]/95 px-3.5 py-2.5 shadow-2xl shadow-black/40 backdrop-blur-xl`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconColor}`} />
              <span className={`text-xs leading-relaxed ${style.text}`}>{t.message}</span>
              <button
                onClick={() => remove(t.id)}
                className="ml-1 shrink-0 rounded p-0.5 text-slate-500 transition-colors hover:text-slate-300"
              >
                <X className="h-3 w-3" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
