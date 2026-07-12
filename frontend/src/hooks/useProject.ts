"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { idbCache } from "@/lib/idb-cache";
import type { Project } from "@/types/project";

export function useProject(projectId: string) {
  const queryClient = useQueryClient();

  const { data: project = null, isLoading: loading, error: queryError } = useQuery<Project | null>({
    queryKey: ["project", projectId],
    queryFn: async () => {
      const data = await api.getProject(projectId);
      return normalizeProject(data);
    },
    enabled: !!projectId,
    staleTime: 5_000,
    placeholderData: () => {
      return queryClient.getQueryData<Project>(["project", projectId]) ?? undefined;
    },
  });

  // Hydrate from IndexedDB on first mount (before network responds)
  useEffect(() => {
    if (!projectId) return;
    const existing = queryClient.getQueryData(["project", projectId]);
    if (existing) return;

    idbCache.get<Project>(`project:${projectId}`).then((cached) => {
      if (!cached) return;
      const freshData = queryClient.getQueryData(["project", projectId]);
      if (!freshData) {
        queryClient.setQueryData(["project", projectId], cached);
      }
    });
  }, [projectId, queryClient]);

  // Persist to IndexedDB whenever project data updates
  useEffect(() => {
    if (project && projectId) {
      idbCache.set(`project:${projectId}`, project);
    }
  }, [project, projectId]);

  const error = queryError ? (queryError as Error).message : null;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["project", projectId] });
  };

  return { project, loading, error, refresh };
}

function normalizeProject(raw: any): Project {
  return {
    id: raw.id,
    name: raw.name,
    status: raw.status,
    currentStep: inferStep(raw.status),
    settings: {
      visualStyle: raw.visualStyle || "3d-realistic",
      visualStyleName: raw.visualStyleName || null,
      aspectRatio: raw.aspectRatio || "9:16",
      episodeDuration: raw.episodeDuration || "1min",
      episodeCount: raw.episodeCount || 10,
    },
    scriptSummary: raw.scriptSummary || {
      protagonists: "",
      storyType: "",
      synopsis: "",
      background: "",
      setting: "",
    },
    characters: (raw.characters || []).map((c: any) => ({
      id: c.id,
      name: c.name,
      type: c.type,
      description: c.description,
      originalDescription: c.originalDescription || null,
      voiceConfig: c.voiceConfig || null,
      appearances: (c.appearances || []).map((a: any) => ({
        id: a.id,
        name: a.name,
        type: a.type || "基础形象",
        description: a.description,
        originalDescription: a.originalDescription || null,
        imageUrl: a.imageUrl || null,
        sideImageUrl: a.sideImageUrl || null,
        backImageUrl: a.backImageUrl || null,
        faceCloseupUrl: a.faceCloseupUrl || null,
        characterSheetUrl: a.characterSheetUrl || null,
        referenceImages: a.referenceImages || [],
        episodeIds: a.episodeIds || [],
        parentId: a.parentId || null,
        status: a.status || "pending",
        errorMessage: a.errorMessage || null,
        lastPrompt: a.lastPrompt || null,
      })),
    })),
    scenes: (raw.scenes || []).map((s: any) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      originalDescription: s.originalDescription || null,
      instanceDescription: s.instanceDescription || null,
      locationId: s.locationId || null,
      location: s.location || null,
      timeOfDay: s.timeOfDay || null,
      weather: s.weather || null,
      crowdLevel: s.crowdLevel || null,
      episodeIds: s.episodeIds || [],
      assets: (s.assets || []).map((a: any) => ({
        id: a.id,
        name: a.name,
        imageUrl: a.imageUrl || null,
        episodeIds: a.episodeIds || [],
        status: a.status || "pending",
        viewType: a.viewType || null,
        description: a.description || null,
        errorMessage: a.errorMessage || null,
        lastPrompt: a.lastPrompt || null,
        parentAssetId: a.parentAssetId || null,
        cropRegion: a.cropRegion || null,
        referenceImages: a.referenceImages || [],
      })),
    })),
    locations: (raw.locations || []).map((l: any) => ({
      id: l.id,
      name: l.name,
      locationType: l.locationType || null,
      fixedDescription: l.fixedDescription || null,
      originalFixedDescription: l.originalFixedDescription || null,
      canonicalImageUrl: l.canonicalImageUrl || null,
      birdEyeUrl: l.birdEyeUrl || null,
      scenes: (l.scenes || []).map((s: any) => s.id ? s : { id: s }),
    })),
    props: (raw.props || []).map((p: any) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      originalDescription: p.originalDescription || null,
      category: p.category || '场景道具',
      relatedCharacterIds: p.relatedCharacterIds || [],
      sourceSheetCropUrl: p.sourceSheetCropUrl || null,
      canonicalImageUrl: p.canonicalImageUrl || null,
      episodeIds: p.episodeIds || [],
      assets: (p.assets || []).map((a: any) => ({
        id: a.id,
        name: a.name,
        imageUrl: a.imageUrl || null,
        episodeIds: a.episodeIds || [],
        status: a.status || "pending",
        viewType: a.viewType || null,
        description: a.description || null,
        errorMessage: a.errorMessage || null,
        lastPrompt: a.lastPrompt || null,
        referenceImages: a.referenceImages || [],
      })),
    })),
    episodes: (raw.episodes || []).map((e: any) => ({
      id: e.id,
      number: e.number,
      title: e.title,
      characters: e.characterIds || [],
      scenes: e.sceneIds || [],
      props: e.propIds || [],
      scriptContent: e.scriptContent || "",
      originalScriptContent: e.originalScriptContent || undefined,
      structuredContent: e.structuredContent || undefined,
      storyboard: (e.storyboard || []).map((shot: any) => ({
        id: shot.id,
        order: shot.order,
        sceneNumber: shot.sceneNumber ?? undefined,
        cutNumber: shot.cutNumber ?? undefined,
        subCut: shot.subCut ?? undefined,
        shotLabel: shot.shotLabel ?? undefined,
        description: shot.description,
        characterIds: shot.characterIds || [],
        sceneId: shot.sceneId || "",
        shotType: shot.shotType || "中景",
        cameraMovement: shot.cameraMovement || "固定",
        colorMood: shot.colorMood || "明亮",
        duration: shot.duration || 3,
        dialogue: shot.dialogue || null,
        narration: shot.narration || null,
        soundEffects: shot.soundEffects || [],
        bgmNote: shot.bgmNote || "",
        transition: shot.transition || "硬切",
        referenceImages: shot.referenceImages || null,
        cameraSetup: shot.cameraSetup || null,
        characterOverlays: shot.characterOverlays || [],
        backgroundCropUrl: shot.backgroundCropUrl || null,
        imageUrl: shot.imageUrl || null,
        videoUrl: shot.videoUrl || null,
        status: shot.status || "pending",
      })),
      videoUrl: e.videoUrl || null,
      duration: e.duration || 0,
      status: e.status || "pending",
    })),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function inferStep(status: string): 1 | 2 | 3 | 4 {
  switch (status) {
    case "draft":
    case "script_ready":
      return 1;
    case "assets_ready":
      return 2;
    case "storyboard_ready":
      return 3;
    case "video_ready":
    case "completed":
      return 4;
    default:
      return 1;
  }
}
