"use client";

import { useState } from "react";
import type { Project } from "@/types/project";
import { AIChatPanel } from "./AIChatPanel";
import { ScriptContent } from "./ScriptContent";
import { Button } from "@/components/ui/button";
import { ChevronRight } from "lucide-react";

interface Step1Props {
  project: Project;
  onNext: () => void;
  onRefresh?: () => void;
}

export function Step1ScriptOutline({ project, onNext, onRefresh }: Step1Props) {
  const [showChat, setShowChat] = useState(true);

  return (
    <div className="flex h-[calc(100vh-180px)] gap-6">
      {showChat && (
        <div className="w-80 shrink-0">
          <AIChatPanel project={project} onToggle={() => setShowChat(false)} stage="step1" />
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        <div className="agv-glass-panel overflow-hidden rounded-2xl">
          <ScriptContent project={project} onProjectUpdate={onRefresh} />
        </div>
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-center gap-4 border-t border-white/10 bg-black/35 py-4 backdrop-blur-2xl">
        <Button
          onClick={onNext}
          className="rounded-full border border-cyan-100/30 bg-cyan-100/18 px-8 text-white shadow-[0_0_28px_rgba(103,232,249,0.14),inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-cyan-100/25"
        >
          下一步
          <ChevronRight className="ml-1 h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
