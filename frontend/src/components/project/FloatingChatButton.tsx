"use client";

import { useState } from "react";
import { MessageCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { AIChatPanel } from "./step1/AIChatPanel";
import type { Project } from "@/types/project";

interface FloatingChatButtonProps {
  project: Project;
  currentStep: number;
}

export function FloatingChatButton({ project, currentStep }: FloatingChatButtonProps) {
  const [open, setOpen] = useState(false);

  if (currentStep === 1) return null;

  return (
    <>
      {/* Floating button */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed bottom-24 right-6 z-40 h-12 w-12 rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 text-white shadow-lg hover:shadow-xl transition-all hover:scale-105 flex items-center justify-center"
          title="与 AI 团队对话"
        >
          <MessageCircle className="h-5 w-5" />
        </button>
      )}

      {/* Chat panel slide-in */}
      {open && (
        <div className="fixed bottom-24 right-6 z-40 w-96 h-[600px] rounded-2xl shadow-2xl overflow-hidden border border-gray-200 bg-white flex flex-col">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 bg-gradient-to-r from-violet-50 to-indigo-50">
            <span className="text-sm font-medium text-gray-700">AI 创作团队</span>
            <button
              onClick={() => setOpen(false)}
              className="text-gray-400 hover:text-gray-600 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex-1 overflow-hidden">
            <AIChatPanel project={project} onToggle={() => setOpen(false)} stage={`step${currentStep}`} />
          </div>
        </div>
      )}
    </>
  );
}
