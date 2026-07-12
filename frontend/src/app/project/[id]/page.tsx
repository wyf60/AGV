"use client";

import { useState, useEffect, useRef } from "react";
import { useParams } from "next/navigation";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { StepNavigation } from "@/components/project/StepNavigation";
import { Step1ScriptOutline } from "@/components/project/step1/Step1ScriptOutline";
import { Step2Assets } from "@/components/project/step2/Step2Assets";
import { Step3Storyboard } from "@/components/project/step3/Step3Storyboard";
import { Step4Videos } from "@/components/project/step4/Step4Videos";
import { AIProgressPanel } from "@/components/home/AIProgressPanel";
import { MOCK_PROJECT } from "@/lib/mock-data";
import { useProject } from "@/hooks/useProject";
import { useSocket } from "@/hooks/useSocket";
import { api } from "@/lib/api";
import { ChevronLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { IntakeAnalysisPanel } from "@/components/project/IntakeAnalysisPanel";
import { FloatingChatButton } from "@/components/project/FloatingChatButton";

export default function ProjectPage() {
  const params = useParams();
  const projectId = params.id as string;
  const { project: realProject, loading, error, refresh } = useProject(projectId);
  useSocket(projectId);
  const [isDetailView, setIsDetailView] = useState(false);
  const [currentStep, setCurrentStepRaw] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = sessionStorage.getItem(`project-step-${projectId}`);
      if (saved) return Number(saved);
    }
    return 0; // 0 means "not yet determined"
  });
  const initializedStepRef = useRef(false);

  const setCurrentStep = (step: number) => {
    setCurrentStepRaw(step);
    sessionStorage.setItem(`project-step-${projectId}`, String(step));
    api.updateProject(projectId, { currentStep: step }).catch(() => {});
  };

  const project = realProject || MOCK_PROJECT;

  useEffect(() => {
    if (realProject && !initializedStepRef.current) {
      const savedStep = typeof window !== 'undefined'
        ? sessionStorage.getItem(`project-step-${projectId}`)
        : null;
      const step = savedStep ? Number(savedStep) : (realProject.currentStep || 1);
      setCurrentStepRaw(step);
      initializedStepRef.current = true;
    }
  }, [realProject, projectId]);

  if (loading && !realProject) {
    return (
      <div className="agv-cinematic-page agv-dark-scope">
        <AppSidebar />
        <div className="ml-24 flex items-center justify-center h-screen">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-cyan-100" />
            <p className="text-white/45">加载项目中...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="agv-cinematic-page agv-dark-scope">
      {!isDetailView && <AppSidebar />}

      <div className={cn("relative z-10", isDetailView ? "px-6 py-4" : "ml-24 px-8 py-6")}>
        {!isDetailView && (
          <div className="mb-6 flex items-center gap-4">
            <Link
              href="/"
              className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.055] px-3 py-1.5 text-sm text-white/55 backdrop-blur-xl transition-colors hover:border-cyan-200/30 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>{project.name}</span>
            </Link>

            <div className="flex-1">
              <StepNavigation currentStep={currentStep} onStepChange={setCurrentStep} />
            </div>
          </div>
        )}

        {error && !realProject && (
          <div className="mb-4 rounded-xl border border-amber-300/20 bg-amber-300/10 p-3 text-sm text-amber-100">
            后端未连接，使用演示数据：{error}
          </div>
        )}

        {realProject?.intakeAnalysis && (
          <IntakeAnalysisPanel
            projectId={projectId}
            analysis={realProject.intakeAnalysis}
            rawUserDescription={realProject.rawUserDescription}
            onUpdated={refresh}
          />
        )}

        <div className="min-h-[calc(100vh-180px)]">
          {currentStep === 0 && (
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-cyan-100" />
            </div>
          )}
          {currentStep === 1 && <Step1ScriptOutline project={project} onNext={() => setCurrentStep(2)} onRefresh={refresh} />}
          {currentStep === 2 && <Step2Assets project={project} onNext={() => setCurrentStep(3)} onPrev={() => setCurrentStep(1)} onRefresh={refresh} onDetailViewChange={setIsDetailView} />}
          {currentStep === 3 && <Step3Storyboard project={project} onNext={() => setCurrentStep(4)} onPrev={() => setCurrentStep(2)} />}
          {currentStep === 4 && <Step4Videos project={project} onPrev={() => setCurrentStep(3)} />}
        </div>
      </div>

      <AIProgressPanel projectId={projectId} currentStep={currentStep} />
      <FloatingChatButton project={project} currentStep={currentStep} />
    </div>
  );
}
