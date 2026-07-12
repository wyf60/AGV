const API_BASE =
  process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== 'undefined'
    ? window.location.origin
    : 'http://localhost:4000');

export interface AssetApiItem {
  id: string;
  name: string;
  type: string;
  subtype: string | null;
  url: string | null;
  content: string | null;
  thumbnailUrl: string | null;
  source: string;
  scope: string;
  status: string;
  ownerUserId: string;
  projectId: string | null;
  teamProjectId: string | null;
  canvasProjectId: string | null;
  sourceEntityType: string | null;
  sourceEntityId: string | null;
  tags: string[];
  description: string | null;
  metadata: Record<string, unknown> | null;
  archivedAt: string | null;
  archivedByUserId: string | null;
  originalLocation: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssetCandidateApiItem {
  id: string;
  name: string;
  type: string;
  subtype: string | null;
  url: string | null;
  content: string | null;
  thumbnailUrl: string | null;
  source: string;
  scope: string;
  status: 'pending' | 'approved' | 'rejected';
  ownerUserId: string;
  projectId: string | null;
  teamProjectId: string | null;
  canvasProjectId: string | null;
  sourceEntityType: string | null;
  sourceEntityId: string | null;
  prompt: string | null;
  model: string | null;
  generationParams: Record<string, unknown> | null;
  tags: string[];
  description: string | null;
  metadata: Record<string, unknown> | null;
  approvedAssetId: string | null;
  reviewedAt: string | null;
  reviewedByUserId: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export type AssetApiQuery = {
  type?: string;
  source?: string;
  scope?: string;
  projectId?: string;
  teamProjectId?: string;
  canvasProjectId?: string;
  keyword?: string;
};

export type AssetCandidateApiQuery = AssetApiQuery & {
  status?: 'pending' | 'approved' | 'rejected';
};

export type CanvasFolderScope = 'personal' | 'team';

export interface CanvasFolderApiItem {
  id: string;
  name: string;
  description: string | null;
  coverUrl: string | null;
  colorTag: string | null;
  scope: CanvasFolderScope;
  parentId: string | null;
  userId: string;
  visibility: 'team' | 'private';
  permissions: {
    canCreateCanvas: 'team' | 'owner_admin';
    canUploadAssets: 'team' | 'owner_admin';
    canEditFolder: 'owner_admin';
    canArchiveFolder: 'owner_admin';
  } | null;
  status: 'active' | 'archived';
  archivedAt: string | null;
  archivedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CanvasProjectApiItem {
  id: string;
  name: string;
  projectId: string | null;
  scope: CanvasFolderScope;
  folderId: string | null;
  nodes: any[];
  edges: any[];
  viewport: { x: number; y: number; zoom: number };
  version: number;
  createdAt: string;
  updatedAt: string;
}

function isLocalHost() {
  if (typeof window === 'undefined') return false;
  return ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
}

class ApiClient {
  private getToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('access_token');
  }

  setToken(token: string | null) {
    if (typeof window === 'undefined') return;
    if (token) {
      localStorage.setItem('access_token', token);
    } else {
      localStorage.removeItem('access_token');
    }
  }

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    const token = this.getToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let res: Response;
    try {
      res = await fetch(`${API_BASE}${path}`, {
        ...options,
        headers,
        credentials: 'include',
      });
    } catch {
      throw new Error(`后端服务不可达：${API_BASE}。请确认已执行 pnpm dev，且后端 4000 端口正在运行。`);
    }

    if (res.status === 401) {
      this.setToken(null);
      if (typeof window !== 'undefined' && !isLocalHost() && !window.location.pathname.startsWith('/login')) {
        window.location.href = '/login';
      }
      throw new Error('登录已过期，请重新登录');
    }

    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || `请求失败 (${res.status})`);
    }

    return res.json();
  }

  // --- 项目 ---

  async getProjects() {
    return this.request<any[]>('/api/projects');
  }

  async getProject(id: string) {
    return this.request<any>(`/api/projects/${id}?storyboard=true`);
  }

  async createProject(data: any) {
    return this.request<any>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateProject(id: string, data: any) {
    return this.request<any>(`/api/projects/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async updateCharacterVoice(projectId: string, characterId: string, voiceConfig: any) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/characters/${characterId}/voice`,
      { method: 'PATCH', body: JSON.stringify(voiceConfig) },
    );
  }

  async createCharacter(projectId: string, data: { name: string; type?: string; description?: string }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/characters`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async updateCharacter(projectId: string, characterId: string, data: { name?: string; type?: string; description?: string }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/characters/${characterId}`,
      { method: 'PATCH', body: JSON.stringify(data) },
    );
  }

  async deleteCharacter(projectId: string, characterId: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/characters/${characterId}`,
      { method: 'DELETE' },
    );
  }

  async updateAppearanceDescription(projectId: string, appearanceId: string, description: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/appearances/${appearanceId}`,
      { method: 'PATCH', body: JSON.stringify({ description }) },
    );
  }

  async updateSceneDescription(projectId: string, sceneId: string, description: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scenes/${sceneId}`,
      { method: 'PATCH', body: JSON.stringify({ description }) },
    );
  }

  async createScene(projectId: string, data: { name: string; description?: string }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scenes`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async updateScene(projectId: string, sceneId: string, data: { name?: string; description?: string }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scenes/${sceneId}`,
      { method: 'PATCH', body: JSON.stringify(data) },
    );
  }

  async deleteScene(projectId: string, sceneId: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scenes/${sceneId}`,
      { method: 'DELETE' },
    );
  }

  async updatePropDescription(projectId: string, propId: string, description: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/props/${propId}`,
      { method: 'PATCH', body: JSON.stringify({ description }) },
    );
  }

  async createProp(projectId: string, data: { name: string; description?: string; category?: string }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/props`,
      { method: 'POST', body: JSON.stringify(data) },
    );
  }

  async updateProp(projectId: string, propId: string, data: { name?: string; description?: string; category?: string; relatedCharacterIds?: string[] }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/props/${propId}`,
      { method: 'PATCH', body: JSON.stringify(data) },
    );
  }

  async deleteProp(projectId: string, propId: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/props/${propId}`,
      { method: 'DELETE' },
    );
  }

  async updateEpisodeScript(projectId: string, episodeId: string, data: { scriptContent?: string; title?: string }) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/episodes/${episodeId}/script`,
      { method: 'PATCH', body: JSON.stringify(data) },
    );
  }

  async updateAppearanceReferenceImages(projectId: string, appearanceId: string, referenceImages: string[]) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/appearances/${appearanceId}`,
      { method: 'PATCH', body: JSON.stringify({ referenceImages }) },
    );
  }

  async updateSheetDescription(projectId: string, appearanceId: string, sheetDescription: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/appearances/${appearanceId}`,
      { method: 'PATCH', body: JSON.stringify({ sheetDescription }) },
    );
  }

  async updateSceneAssetReferenceImages(projectId: string, assetId: string, referenceImages: string[]) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scene-assets/${assetId}`,
      { method: 'PATCH', body: JSON.stringify({ referenceImages }) },
    );
  }

  async updateSceneAssetImage(projectId: string, assetId: string, imageUrl: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scene-assets/${assetId}`,
      { method: 'PATCH', body: JSON.stringify({ imageUrl, status: 'completed' }) },
    );
  }

  async deleteSceneAsset(projectId: string, assetId: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/scene-assets/${assetId}`,
      { method: 'DELETE' },
    );
  }

  /** 批量保存全景图拆分出的 N 张面（前端 three.js 渲染上传后调用） */
  async savePanoramaSlices(
    projectId: string,
    sceneId: string,
    body: {
      slices: Array<{ imageUrl: string; azimuth: number; elevation: number; fov: number }>;
      panoramaAssetId?: string;
      replace?: boolean;
    },
  ) {
    return this.request<{ success: boolean; count: number; slices: Array<{ id: string; viewType: string; azimuth: number }>; error?: string }>(
      `/api/projects/${projectId}/scenes/${sceneId}/panorama-slices`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  }

  // 恢复 AI 初次生成的描述（用户编辑后撤销）
  async restoreSceneDescription(projectId: string, sceneId: string) {
    return this.request<{ success: boolean; description?: string; error?: string }>(
      `/api/projects/${projectId}/scenes/${sceneId}/restore-description`,
      { method: 'POST' },
    );
  }
  async restorePropDescription(projectId: string, propId: string) {
    return this.request<{ success: boolean; description?: string; error?: string }>(
      `/api/projects/${projectId}/props/${propId}/restore-description`,
      { method: 'POST' },
    );
  }
  async restoreAppearanceDescription(projectId: string, appearanceId: string) {
    return this.request<{ success: boolean; description?: string; error?: string }>(
      `/api/projects/${projectId}/appearances/${appearanceId}/restore-description`,
      { method: 'POST' },
    );
  }

  async updatePropAssetReferenceImages(projectId: string, assetId: string, referenceImages: string[]) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/prop-assets/${assetId}`,
      { method: 'PATCH', body: JSON.stringify({ referenceImages }) },
    );
  }

  async updatePropAssetImage(projectId: string, assetId: string, imageUrl: string) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/prop-assets/${assetId}`,
      { method: 'PATCH', body: JSON.stringify({ imageUrl, status: 'completed' }) },
    );
  }

  async updateShotReferenceImages(projectId: string, shotId: string, referenceImages: string[]) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/shots/${shotId}`,
      { method: 'PATCH', body: JSON.stringify({ referenceImages }) },
    );
  }

  async updateShot(
    projectId: string,
    shotId: string,
    patch: {
      description?: string;
      referenceImages?: string[];
      shotType?: string;
      cameraMovement?: string;
      colorMood?: string;
      cameraSetup?: any;
      characterOverlays?: any[];
      backgroundCropUrl?: string | null;
    },
  ) {
    return this.request<{ success: boolean }>(
      `/api/projects/${projectId}/shots/${shotId}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    );
  }

  async deleteProject(id: string) {
    return this.request<any>(`/api/projects/${id}`, { method: 'DELETE' });
  }

  // --- AI Pipeline ---

  async startPipeline(projectId: string, options?: { enhance?: boolean }) {
    return this.request<any>(`/api/pipeline/${projectId}/start`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    });
  }

  async confirmScript(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/confirm-script`, { method: 'POST' });
  }

  async confirmRevision(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/confirm-revision`, { method: 'POST' });
  }

  async diffStructurize(projectId: string) {
    return this.request<import('@/types/project').AssetDiffResult>(
      `/api/pipeline/${projectId}/diff-structurize`,
      { method: 'POST' },
    );
  }

  async applyStructurize(projectId: string, decisions: import('@/types/project').ApplyDecisions) {
    return this.request<{ success: boolean; message: string }>(
      `/api/pipeline/${projectId}/apply-structurize`,
      { method: 'POST', body: JSON.stringify(decisions) },
    );
  }

  async reparseScript(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/reparse-script`, { method: 'POST' });
  }

  async approveAction(projectId: string, actionId: string) {
    return this.request<{ success: boolean; result?: any }>(
      `/api/pipeline/${projectId}/approve-action`,
      { method: 'POST', body: JSON.stringify({ actionId }) },
    );
  }

  async rejectAction(projectId: string, actionId: string) {
    return this.request<{ success: boolean }>(
      `/api/pipeline/${projectId}/reject-action`,
      { method: 'POST', body: JSON.stringify({ actionId }) },
    );
  }

  async startStep2Assets(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/step2-assets`, { method: 'POST' });
  }

  async startStep3Storyboard(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/step3-storyboard`, { method: 'POST' });
  }

  async startStep4Videos(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/step4-videos`, { method: 'POST' });
  }

  async getPipelineProgress(projectId: string) {
    return this.request<any>(`/api/pipeline/${projectId}/progress`);
  }

  async getAppearanceMap(projectId: string) {
    return this.request<{ characterMap: Record<string, string[]>; sceneMap: Record<string, string[]>; propMap: Record<string, string[]> }>(
      `/api/pipeline/${projectId}/appearance-map`,
    );
  }

  async retryStage(projectId: string, stageId: string) {
    return this.request<{ success: boolean; detail?: string }>(
      `/api/pipeline/${projectId}/retry-stage`,
      { method: 'POST', body: JSON.stringify({ stageId }) },
    );
  }

  async regenerateAsset(
    projectId: string, assetType: string, assetId: string, imageModel?: string,
    viewMode?: 'front' | 'three-views' | 'character-three-views' | 'custom' | 'single-view' | 'crop' | 'edit-sheet',
    customPrompt?: string,
    annotatedImageUrl?: string,
    extra?: { cropImageUrl?: string; cropRegion?: { x: number; y: number; width: number; height: number }; targetViewType?: string; useCustomPromptVerbatim?: boolean },
  ) {
    // 默认 verbatim:true — 用户在编辑器写的 prompt 就是最终 prompt，不再二次翻译。
    // 调用方如显式传 false 才会走 LLM 扩写/翻译路径（一般只有"初次自动生成"内部调用才需要）。
    const verbatim = extra?.useCustomPromptVerbatim ?? true;
    const { useCustomPromptVerbatim: _ignore, ...restExtra } = extra || {};
    return this.request<{ success: boolean; imageUrl?: string; error?: string; status?: string }>(
      `/api/pipeline/${projectId}/regenerate-asset`,
      {
        method: 'POST',
        body: JSON.stringify({
          assetType, assetId, imageModel, viewMode, customPrompt, annotatedImageUrl,
          useCustomPromptVerbatim: verbatim,
          ...restExtra,
        }),
      },
    );
  }

  async previewPrompt(projectId: string, description: string, visualStyle: string, enhance: boolean, assetType?: string) {
    return this.request<{ prompt: string }>(
      `/api/pipeline/${projectId}/preview-prompt`,
      { method: 'POST', body: JSON.stringify({ description, visualStyle, enhance, assetType }) },
    );
  }

  async translatePrompt(projectId: string, prompt: string) {
    return this.request<{ translation: string }>(
      `/api/pipeline/${projectId}/translate-prompt`,
      { method: 'POST', body: JSON.stringify({ prompt }) },
    );
  }

  async sendChatMessage(projectId: string, message: string, stage?: string) {
    return this.request<{ reply: string }>(`/api/pipeline/${projectId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message, stage }),
    });
  }

  async getChatHistory(projectId: string) {
    return this.request<Array<{ id: string; role: string; name: string; content: string; createdAt: string }>>(`/api/pipeline/${projectId}/chat-history`);
  }

  async formatEpisodeScript(projectId: string, episodeId: string) {
    return this.request<{ success: boolean; scriptContent?: string; originalScriptContent?: string }>(
      `/api/pipeline/${projectId}/episodes/${episodeId}/format-script`,
      { method: 'POST' },
    );
  }

  async formatAllScripts(projectId: string) {
    return this.request<{ success: boolean; results: { episodeId: string; success: boolean }[] }>(
      `/api/pipeline/${projectId}/format-all-scripts`,
      { method: 'POST' },
    );
  }

  // --- 创作圣经 ---

  async getBible(projectId: string) {
    return this.request<{ exists: boolean; bible?: any }>(`/api/pipeline/${projectId}/bible`);
  }

  async patchBible(projectId: string, patch: Record<string, any>) {
    return this.request<{ success: boolean; bible: any }>(`/api/pipeline/${projectId}/bible`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  // --- 文件 ---

  async uploadFile(file: File | Blob, folder: string, filename?: string) {
    const formData = new FormData();
    if (file instanceof File) {
      formData.append('file', file);
    } else {
      const name = filename || `upload-${Date.now()}.png`;
      formData.append('file', file, name);
    }

    const res = await fetch(`${API_BASE}/api/files/upload?folder=${folder}`, {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || '上传失败');
    }

    return res.json() as Promise<{ key: string; url: string; originalName: string; size: number }>;
  }

  async getPresignedUpload(folder: string, filename: string, contentType: string) {
    return this.request<{ uploadUrl: string; key: string }>(
      `/api/files/presigned-upload?folder=${folder}&filename=${encodeURIComponent(filename)}&contentType=${encodeURIComponent(contentType)}`,
    );
  }

  async getPresignedDownload(key: string) {
    return this.request<{ url: string }>(
      `/api/files/presigned-download?key=${encodeURIComponent(key)}`,
    );
  }

  async transcribeAudio(audioBlob: Blob, provider?: string): Promise<{ text: string }> {
    const formData = new FormData();
    formData.append('audio', audioBlob, 'recording.webm');
    if (provider) formData.append('provider', provider);

    const res = await fetch(`${API_BASE}/api/speech/transcribe`, {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || '语音识别失败');
    }

    return res.json();
  }

  async getSttProviders() {
    return this.request<{ id: string; name: string; available: boolean }[]>(
      '/api/speech/providers',
    );
  }

  // --- 模型管理 ---

  async getModels() {
    return this.request<{
      models: { id: string; name: string; provider: string; description: string }[];
      active: { id: string; name: string; provider: string; description: string };
    }>('/api/models');
  }

  async setActiveModel(modelId: string) {
    return this.request<{ id: string; name: string; provider: string; description: string }>(
      `/api/models/${modelId}/activate`,
      { method: 'PUT' },
    );
  }

  // --- Intake：让编剧老赵给出初步分析 ---

  async analyzeIntake(
    input: string,
    options?: {
      previousAnalysis?: Partial<IntakeAnalysisResult>;
      userAnswers?: Array<{ question: string; answer: string }>;
    },
  ) {
    return this.request<IntakeAnalysisResult>('/api/intake/analyze', {
      method: 'POST',
      body: JSON.stringify({ input, ...options }),
    });
  }

  // --- 音色管理 ---

  async getVoices(provider: string) {
    return this.request<{
      provider: string;
      voices: Array<{
        id: string;
        name: string;
        provider: string;
        gender?: string;
        genderLabel?: string;
        age?: string;
        language?: string;
        previewUrl?: string;
        tags?: string[];
      }>;
      categories?: any[];
    }>(`/api/speech/voices?provider=${provider}`);
  }

  async refreshVoices(provider: string) {
    return this.request<{ success: boolean; refreshed: string[]; data: any }>(
      `/api/speech/voices/refresh?provider=${provider}`,
      { method: 'POST' },
    );
  }

  async previewVoice(provider: string, voiceId: string, text?: string) {
    return this.request<{ audioUrl: string }>('/api/speech/tts-preview', {
      method: 'POST',
      body: JSON.stringify({ provider, voiceId, text }),
    });
  }

  async getMyVoices(provider: string, source?: string) {
    const params = new URLSearchParams({ provider });
    if (source) params.set('source', source);
    return this.request<{
      provider: string;
      voices: Array<{ id: string; name: string; provider: string; source?: string; previewUrl?: string }>;
      total: number;
    }>(`/api/speech/my-voices?${params}`);
  }

  async cloneVoiceMinimax(voiceName: string, prompt: string, previewText: string, description?: string) {
    return this.request<{ success: boolean; voiceId: string; previewAudioUrl?: string }>(
      '/api/speech/clone/minimax',
      { method: 'POST', body: JSON.stringify({ voiceName, prompt, previewText, description }) },
    );
  }

  async cloneVoiceApeman(formData: FormData) {
    const res = await fetch(`${API_BASE}/api/speech/clone/apeman`, { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || '音色克隆失败');
    }
    return res.json() as Promise<{ success: boolean; audioUrl: string; audioDuration?: number }>;
  }

  async cloneVoiceIndextts(formData: FormData) {
    const res = await fetch(`${API_BASE}/api/speech/clone/indextts`, { method: 'POST', body: formData });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || 'IndexTTS 克隆失败');
    }
    return res.json() as Promise<{ success: boolean; audioUrl: string; filename: string; voiceId?: string }>;
  }

  async indexttsHealth() {
    return this.request<{ available: boolean }>('/api/speech/indextts/health');
  }

  async ttsIndextts(voiceId: string, text: string) {
    return this.request<{ success: boolean; audioUrl: string; filename: string }>(
      '/api/speech/tts/indextts',
      { method: 'POST', body: JSON.stringify({ voiceId, text }) },
    );
  }

  async deleteMyVoice(voiceId: string, provider: string) {
    return this.request<{ success: boolean }>(
      `/api/speech/my-voices/${voiceId}?provider=${provider}`,
      { method: 'DELETE' },
    );
  }

  // Visual Director
  async getVisualAnalysis(projectId: string, refresh = false) {
    const query = refresh ? '?refresh=true' : '';
    return this.request<any>(`/api/visual-director/${projectId}/analyze${query}`);
  }

  async getStyleGuide(projectId: string) {
    return this.request<any>(`/api/visual-director/${projectId}/style-guide`);
  }

  async listDeliverables(projectId: string, category?: string) {
    const query = category ? `?category=${category}` : '';
    return this.request<any[]>(`/api/visual-director/${projectId}/deliverables${query}`);
  }

  async generateDeliverable(projectId: string, type: string, params?: Record<string, any>) {
    return this.request<any>(`/api/visual-director/${projectId}/generate`, {
      method: 'POST',
      body: JSON.stringify({ type, params }),
    });
  }

  async reviseDeliverable(deliverableId: string, revisionNotes: string) {
    return this.request<any>(`/api/visual-director/revise/${deliverableId}`, {
      method: 'POST',
      body: JSON.stringify({ revisionNotes }),
    });
  }

  async cancelDeliverable(deliverableId: string) {
    return this.request<any>(`/api/visual-director/cancel/${deliverableId}`, {
      method: 'POST',
    });
  }

  async regenerateDeliverable(deliverableId: string) {
    return this.request<any>(`/api/visual-director/regenerate/${deliverableId}`, {
      method: 'POST',
    });
  }

  async deleteDeliverable(deliverableId: string) {
    return this.request<any>(`/api/visual-director/deliverable/${deliverableId}`, {
      method: 'DELETE',
    });
  }

  async runQualityCheck(projectId: string) {
    return this.request<{ issues: any[]; score: number; summary: string }>(`/api/visual-director/${projectId}/qc`);
  }

  // --- Visual Styles ---

  async analyzeVisualStyle(imageUrls: string[], mode: 'semantic' | 'img2prompt' | 'gemini-reverse' | 'gemini-direct' | 'mj-describe' = 'semantic') {
    return this.request<{
      name: string;
      description: string;
      styleGuide: Record<string, any>;
      thumbnailUrl: string;
    }>('/api/visual-styles/analyze', {
      method: 'POST',
      body: JSON.stringify({ imageUrls, mode }),
    });
  }

  async getCustomStyles() {
    return this.request<any[]>('/api/visual-styles');
  }

  async saveCustomStyle(data: {
    name: string;
    description: string;
    thumbnailUrl: string;
    referenceImageUrls: string[];
    styleGuide: Record<string, any>;
  }) {
    return this.request<any>('/api/visual-styles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async generateAnchorImage(styleId: string) {
    return this.request<{ anchorImageUrl: string }>(`/api/visual-styles/${styleId}/generate-anchor`, {
      method: 'POST',
    });
  }

  async updateAnchorImage(styleId: string, anchorImageUrl: string) {
    return this.request<{ success: boolean; anchorImageUrl: string }>(`/api/visual-styles/${styleId}/anchor`, {
      method: 'POST',
      body: JSON.stringify({ anchorImageUrl }),
    });
  }

  async deleteCustomStyle(id: string) {
    return this.request<{ success: boolean }>(`/api/visual-styles/${id}`, {
      method: 'DELETE',
    });
  }

  // --- 认证 ---

  async login(emailOrPhone: string, password: string) {
    const result = await this.request<{ accessToken: string; user: any }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ emailOrPhone, password }),
    });
    this.setToken(result.accessToken);
    return result;
  }

  async register(data: { email?: string; phone?: string; password: string; nickname?: string }) {
    const result = await this.request<{ accessToken: string; user: any }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    this.setToken(result.accessToken);
    return result;
  }

  async setupInitialAdmin(data: { phone: string; password: string; nickname?: string }) {
    const result = await this.request<{ accessToken: string; user: any }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    this.setToken(result.accessToken);
    return result;
  }

  async getAuthConfig() {
    return this.request<{ authMode: 'dev' | 'local'; initializationRequired: boolean }>('/api/auth/config');
  }

  async devLogin() {
    const result = await this.request<{ accessToken: string; user: any }>('/api/auth/dev-login', {
      method: 'POST',
    });
    this.setToken(result.accessToken);
    return result;
  }

  async getProfile() {
    return this.request<any>('/api/auth/profile');
  }

  async getCredits() {
    return this.request<{ credits: number; membership: string }>('/api/auth/credits');
  }

  logout() {
    this.setToken(null);
  }

  // --- 创意画布 ---

  async listCanvasFolders(params?: { scope?: CanvasFolderScope }): Promise<CanvasFolderApiItem[]> {
    const query = new URLSearchParams();
    if (params?.scope) query.set('scope', params.scope);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.request(`/api/canvas/folders${suffix}`);
  }

  async createCanvasFolder(
    name: string,
    options?: {
      scope?: CanvasFolderScope;
      parentId?: string | null;
      description?: string | null;
      coverUrl?: string | null;
      colorTag?: string | null;
      visibility?: 'team' | 'private';
      permissions?: Partial<NonNullable<CanvasFolderApiItem['permissions']>> | null;
    },
  ): Promise<CanvasFolderApiItem> {
    return this.request('/api/canvas/folders', {
      method: 'POST',
      body: JSON.stringify({ name, ...options }),
    });
  }

  async renameCanvasFolder(
    id: string,
    data:
      | string
      | {
          name?: string;
          parentId?: string | null;
          description?: string | null;
          coverUrl?: string | null;
          colorTag?: string | null;
          visibility?: 'team' | 'private';
          permissions?: Partial<NonNullable<CanvasFolderApiItem['permissions']>> | null;
        },
  ): Promise<CanvasFolderApiItem> {
    const body = typeof data === 'string' ? { name: data } : data;
    return this.request(`/api/canvas/folders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  async deleteCanvasFolder(id: string): Promise<void> {
    return this.request(`/api/canvas/folders/${id}`, { method: 'DELETE' });
  }

  async listCanvasProjects(
    paramsOrFolderId?:
      | string
      | null
      | {
          folderId?: string | null;
          scope?: CanvasFolderScope;
        },
  ): Promise<CanvasProjectApiItem[]> {
    const query = new URLSearchParams();
    if (typeof paramsOrFolderId === 'string') {
      query.set('folderId', paramsOrFolderId);
    } else if (paramsOrFolderId && typeof paramsOrFolderId === 'object') {
      if (paramsOrFolderId.scope) query.set('scope', paramsOrFolderId.scope);
      if (paramsOrFolderId.folderId !== undefined) {
        query.set('folderId', paramsOrFolderId.folderId || '');
      }
    }
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.request(`/api/canvas/projects${suffix}`);
  }

  async createCanvasProject(data: {
    name: string;
    projectId?: string;
    scope?: CanvasFolderScope;
    folderId?: string;
  }): Promise<CanvasProjectApiItem> {
    return this.request('/api/canvas/projects', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async getCanvasProject(id: string): Promise<CanvasProjectApiItem> {
    return this.request(`/api/canvas/projects/${id}`);
  }

  async saveCanvas(
    id: string,
    data: { nodes: any[]; edges: any[]; viewport: any; version: number },
  ): Promise<any> {
    return this.request(`/api/canvas/projects/${id}/save`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async updateCanvasProject(id: string, data: { name?: string; folderId?: string | null }): Promise<any> {
    return this.request(`/api/canvas/projects/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteCanvasProject(id: string): Promise<void> {
    return this.request(`/api/canvas/projects/${id}`, { method: 'DELETE' });
  }

  // --- 资产库 ---

  async listAssets(params?: AssetApiQuery): Promise<AssetApiItem[]> {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.request(`/api/assets${suffix}`);
  }

  async getAsset(id: string): Promise<AssetApiItem> {
    return this.request(`/api/assets/${id}`);
  }

  async createAsset(data: Record<string, unknown>): Promise<AssetApiItem> {
    return this.request('/api/assets', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listAssetCandidates(
    params?: AssetCandidateApiQuery,
  ): Promise<AssetCandidateApiItem[]> {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.request(`/api/assets/candidates${suffix}`);
  }

  async createAssetCandidate(
    data: Record<string, unknown>,
  ): Promise<AssetCandidateApiItem> {
    return this.request('/api/assets/candidates', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async uploadAsset(
    file: File,
    data?: {
      name?: string;
      scope?: string;
      projectId?: string;
      teamProjectId?: string;
      canvasProjectId?: string;
      tags?: string[];
      description?: string;
    },
  ): Promise<AssetApiItem> {
    const formData = new FormData();
    formData.append('file', file);
    Object.entries(data || {}).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      formData.append(key, Array.isArray(value) ? JSON.stringify(value) : String(value));
    });

    const headers: Record<string, string> = {};
    const token = this.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}/api/assets/upload`, {
      method: 'POST',
      body: formData,
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(error.message || '上传资产失败');
    }
    return res.json();
  }

  async updateAsset(
    id: string,
    data: Record<string, unknown>,
  ): Promise<AssetApiItem> {
    return this.request(`/api/assets/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async approveAssetCandidate(
    id: string,
    reviewNote?: string,
  ): Promise<{ candidate: AssetCandidateApiItem; asset: AssetApiItem }> {
    return this.request(`/api/assets/candidates/${id}/approve`, {
      method: 'PATCH',
      body: JSON.stringify({ reviewNote }),
    });
  }

  async rejectAssetCandidate(
    id: string,
    reviewNote?: string,
  ): Promise<AssetCandidateApiItem> {
    return this.request(`/api/assets/candidates/${id}/reject`, {
      method: 'PATCH',
      body: JSON.stringify({ reviewNote }),
    });
  }

  async archiveAsset(id: string): Promise<AssetApiItem> {
    return this.request(`/api/assets/${id}/archive`, { method: 'PATCH' });
  }

  async restoreAsset(id: string): Promise<AssetApiItem> {
    return this.request(`/api/assets/${id}/restore`, { method: 'PATCH' });
  }

  async listArchivedAssets(params?: AssetApiQuery): Promise<AssetApiItem[]> {
    const query = new URLSearchParams();
    Object.entries(params || {}).forEach(([key, value]) => {
      if (value) query.set(key, value);
    });
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.request(`/api/assets/archived${suffix}`);
  }

  async canvasGenerate(data: {
    mode: string;
    model: string;
    prompt: string;
    referenceImages?: string[];
    batchCount?: number;
    nodeId: string;
    canvasProjectId: string;
    aspectRatio?: string;
    duration?: number;
    resolution?: string;
    params?: {
      aspectRatio?: string;
      imageSize?: string;
      size?: string;
      quality?: string;
      count?: number;
      negativePrompt?: string;
    };
  }): Promise<any> {
    return this.request('/api/canvas/generate', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** Reverse-engineer a prompt from an image (Gemini single / MJ 4 candidates). */
  async canvasReversePrompt(imageUrl: string, method: 'gemini' | 'mj' = 'gemini'): Promise<{ prompts: string[] }> {
    return this.request('/api/canvas/image/reverse-prompt', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, method }),
    });
  }

  /** Upscale one cell of a Midjourney 4-grid (gridIndex 1-4). */
  async canvasUpscale(parentTaskId: string, gridIndex: number): Promise<{ imageUrl: string }> {
    return this.request('/api/canvas/image/upscale', {
      method: 'POST',
      body: JSON.stringify({ parentTaskId, gridIndex }),
    });
  }

  /** Midjourney blend of 2-5 images. */
  async canvasBlend(imageUrls: string[], aspectRatio?: string): Promise<any> {
    return this.request('/api/canvas/image/blend', {
      method: 'POST',
      body: JSON.stringify({ imageUrls, aspectRatio }),
    });
  }

  /** Remove the background of an image, returns a transparent PNG URL. */
  async canvasRemoveBg(
    imageUrl: string,
    provider: 'conan' | 'volcengine' = 'conan',
    scene?: 'general' | 'human' | 'product',
  ): Promise<{ imageUrl: string }> {
    return this.request('/api/canvas/image/remove-bg', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, provider, scene }),
    });
  }

  /**
   * Interactive cutout: click the subject; SAM segments it → transparent PNG.
   * `clicks` are `[x, y, isPositive]` in ORIGINAL image pixels.
   */
  async canvasCutout(
    imageUrl: string,
    clicks: [number, number, number][],
  ): Promise<{ imageUrl: string }> {
    return this.request('/api/canvas/image/cutout', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, clicks }),
    });
  }

  /** Live preview overlay (translucent fill + edge) for the click-to-cutout UI. */
  async canvasCutoutPreview(
    imageUrl: string,
    clicks: [number, number, number][],
  ): Promise<{ maskUrl: string }> {
    return this.request('/api/canvas/image/cutout-preview', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, clicks }),
    });
  }

  /** LaMa object erase. `mask` is a base64 PNG (white = region to erase). */
  async canvasErase(imageUrl: string, mask: string): Promise<{ imageUrl: string }> {
    return this.request('/api/canvas/image/erase', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, mask }),
    });
  }

  /** RealESRGAN super-resolution (scale 2-4). */
  async canvasSuperRes(imageUrl: string, scale = 2): Promise<{ imageUrl: string }> {
    return this.request('/api/canvas/image/super-res', {
      method: 'POST',
      body: JSON.stringify({ imageUrl, scale }),
    });
  }

  async canvasPollTask(taskId: string): Promise<{
    status: 'processing' | 'succeeded' | 'failed';
    videoUrl?: string;
    progress?: number;
    error?: string;
  }> {
    return this.request('/api/canvas/poll-task', {
      method: 'POST',
      body: JSON.stringify({ taskId }),
    });
  }

  async getCanvasHistory(canvasProjectId: string): Promise<any[]> {
    return this.request(`/api/canvas/projects/${canvasProjectId}/history`);
  }

  // ─── Volcengine media editing (async submit + poll) ─────

  async canvasVideoEditSubmit(
    operation: string,
    params: Record<string, any>,
  ): Promise<{ taskId: string; providerTaskId?: string; operation: string; status: string; pollUrl?: string }> {
    return this.request('/api/canvas/video-edit', {
      method: 'POST',
      body: JSON.stringify({ operation, params }),
    });
  }

  async canvasVideoEditPoll(taskId: string): Promise<{
    status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled';
    resultFiles: string[];
    metadata?: Record<string, any>;
    error?: string;
  }> {
    return this.request(`/api/canvas/video-edit/task?taskId=${encodeURIComponent(taskId)}`);
  }

  // ─── Settings: Model Providers ──────────────────────────

  async listModelProviders(): Promise<any[]> {
    return this.request('/api/settings/model-providers');
  }

  async createModelProvider(data: any): Promise<any> {
    return this.request('/api/settings/model-providers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateModelProvider(id: string, data: any): Promise<any> {
    return this.request(`/api/settings/model-providers/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async deleteModelProvider(id: string): Promise<void> {
    return this.request(`/api/settings/model-providers/${id}`, { method: 'DELETE' });
  }

  async testModelProvider(id: string): Promise<{ success: boolean; latencyMs: number; models?: string[]; error?: string }> {
    return this.request(`/api/settings/model-providers/${id}/test`, { method: 'POST' });
  }

  async getActiveModels(): Promise<any[]> {
    return this.request('/api/settings/models/active');
  }
}

export interface IntakeAnalysisResult {
  inferredContentDef: {
    totalDurationSec: number | null;
    episodeCount: number | null;
    avgEpisodeDurationSec: number | null;
    aspectRatio: string | null;
    narrativePace: string | null;
    episodeStructure: string | null;
    tone: string | null;
    genres: string[] | null;
  };
  firstImpression: {
    protagonist: string;
    coreConflict: string;
    genreAndTone: string;
    paceSuggestion: string;
  };
  warnings: Array<{
    severity: 'high' | 'medium' | 'low';
    title: string;
    detail: string;
  }>;
  missingInfo: string[];
  nextStepSuggestion: string;
  complexityScore: number;
}

export const api = new ApiClient();
