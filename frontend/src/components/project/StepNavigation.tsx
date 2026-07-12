"use client";

import { cn } from "@/lib/utils";
import { Check } from "lucide-react";

const STEPS = [
  { number: 1, label: "剧本大纲" },
  { number: 2, label: "角色、场景和道具" },
  { number: 3, label: "分镜编辑" },
  { number: 4, label: "分集视频" },
];

interface StepNavigationProps {
  currentStep: number;
  onStepChange: (step: number) => void;
}

export function StepNavigation({ currentStep, onStepChange }: StepNavigationProps) {
  return (
    <div className="flex items-center justify-center gap-0 rounded-full border border-white/10 bg-white/[0.045] px-4 py-2 backdrop-blur-xl">
      {STEPS.map((step, idx) => (
        <div key={step.number} className="flex items-center">
          <button
            onClick={() => onStepChange(step.number)}
            className="flex items-center gap-2 group"
          >
            <div
              className={cn(
                "flex h-7 w-7 items-center justify-center rounded-full text-xs font-medium transition-all",
                currentStep === step.number
                  ? "bg-cyan-100/20 text-white shadow-[0_0_26px_rgba(103,232,249,0.18)] ring-1 ring-cyan-100/35"
                  : currentStep > step.number
                    ? "bg-emerald-300/18 text-emerald-100 ring-1 ring-emerald-300/25"
                    : "bg-white/8 text-white/45 group-hover:bg-white/12 group-hover:text-white"
              )}
            >
              {currentStep > step.number ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                step.number
              )}
            </div>
            <span
              className={cn(
                "text-sm transition-colors",
                currentStep === step.number
                  ? "font-medium text-cyan-100"
                  : currentStep > step.number
                    ? "text-emerald-100/75"
                    : "text-white/38 group-hover:text-white/70"
              )}
            >
              {step.label}
            </span>
          </button>

          {idx < STEPS.length - 1 && (
            <div
              className={cn(
                "mx-4 h-px w-16 transition-colors",
                currentStep > step.number ? "bg-emerald-300/35" : "bg-white/10"
              )}
            />
          )}
        </div>
      ))}
    </div>
  );
}
