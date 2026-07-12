export type ProjectStatus = "draft" | "script_ready" | "assets_ready" | "storyboard_ready" | "video_ready" | "completed";
export type VisualStyle = "realistic" | "anime" | "3d-beautiful" | "3d-realistic" | "versatile";
export type AspectRatio = "9:16" | "16:9";
export type CharacterType = "主角" | "配角" | "龙套";
export type AssetStatus = "pending" | "generating" | "completed" | "failed";

export interface Project {
  id: string;
  name: string;
  status: ProjectStatus;
  currentStep: 1 | 2 | 3 | 4;
  settings: ProjectSettings;
  scriptSummary: ScriptSummary;
  characters: Character[];
  scenes: Scene[];
  locations: Location[];
  props: Prop[];
  episodes: Episode[];
  createdAt: string;
  updatedAt: string;
  rawUserDescription?: string | null;
  contentDef?: any;
  complexityScore?: number;
  intakeAnalysis?: any;
}

export interface ProjectSettings {
  visualStyle: VisualStyle;
  visualStyleName?: string | null;
  aspectRatio: AspectRatio;
  episodeDuration: "1min" | "7min";
  episodeCount: number;
}

export interface ScriptSummary {
  protagonists: string;
  storyType: string;
  synopsis: string;
  background: string;
  setting: string;
  coreConflict?: string;
  theme?: string;
  tone?: string;
  narrativeStyle?: string;
  visualKeywords?: string;
}

export interface Character {
  id: string;
  name: string;
  type: CharacterType;
  description: string;
  originalDescription?: string | null;
  archived?: boolean;
  voiceConfig: VoiceConfig | null;
  appearances: CharacterAppearance[];
}

export interface CharacterAppearance {
  id: string;
  name: string;
  type: "基础形象" | "造型变体";
  description: string;
  originalDescription?: string | null;  // AI 初次生成的描述快照
  imageUrl: string | null;
  sideImageUrl?: string | null;
  backImageUrl?: string | null;
  faceCloseupUrl?: string | null;
  characterSheetUrl?: string | null;
  referenceImages: string[];
  episodeIds: string[];
  parentId?: string | null;
  status: AssetStatus;
  errorMessage?: string | null;
  lastPrompt?: string | null;
  sheetDescription?: string | null;
}

export interface VoiceConfig {
  type: "public" | "cloned" | "custom";
  voiceId: string;
  voiceName: string;
  gender: "男" | "女";
  tags: string[];
  provider?: string;
}

export interface Location {
  id: string;
  name: string;
  locationType: string | null;
  fixedDescription: string | null;
  originalFixedDescription?: string | null;
  canonicalImageUrl: string | null;
  birdEyeUrl: string | null;
  scenes: Scene[];
}

export interface Scene {
  id: string;
  name: string;
  description: string;
  originalDescription?: string | null;
  instanceDescription?: string | null;
  locationId?: string | null;
  location?: Location | null;
  timeOfDay?: string | null;
  weather?: string | null;
  crowdLevel?: string | null;
  archived?: boolean;
  episodeIds: string[];
  assets: SceneAsset[];
}

export interface SceneAsset {
  id: string;
  name: string;
  imageUrl: string | null;
  viewType?: string;
  description?: string | null;
  errorMessage?: string | null;
  lastPrompt?: string | null;
  parentAssetId?: string | null;
  cropRegion?: { x: number; y: number; width: number; height: number } | null;
  referenceImages?: string[] | null;
  episodeIds: string[];
  status: AssetStatus;
}

export interface Prop {
  id: string;
  name: string;
  description: string;
  originalDescription?: string | null;
  category?: string;
  relatedCharacterIds?: string[];
  sourceSheetCropUrl?: string | null;
  canonicalImageUrl?: string | null;
  archived?: boolean;
  episodeIds: string[];
  assets: PropAsset[];
}

export interface PropAsset {
  id: string;
  name: string;
  imageUrl: string | null;
  viewType?: string;
  description?: string | null;
  errorMessage?: string | null;
  lastPrompt?: string | null;
  referenceImages?: string[] | null;
  episodeIds: string[];
  status: AssetStatus;
}

export interface ScriptBlock {
  type:
    | 'scene'        // 场景头：location/time/setting 字段有值
    | 'dialogue'     // 对白：character + content（+ emotion）
    | 'narration'    // 旁白：character='旁白' 或 undefined + content
    | 'action'       // 动作 / 场景内描述
    | 'environment'  // 环境描写：场景视觉氛围（光线/天气/空间/物件）
    | 'camera'       // 画面 / 镜头指令（"镜头反打"、"特写"等）
    | 'sfx'          // 音效 / 音乐提示（"♪ 远处传来狗吠"）
    | 'label'        // 屏幕标签 / 字幕（"出人名标签【...】"）
    | 'thought'      // 内心独白
    | 'transition'   // 转场标记
    | 'description'  // 兼容老数据
    | 'unknown';     // 兼容老数据
  content: string;
  character?: string;
  emotion?: string;
  location?: string;
  time?: string;
  setting?: string;
  sceneNumber?: number;
  cutNumber?: number;
  _needsAI?: boolean;
  aiEnhanced?: boolean;
}


export interface StructuredContent {
  blocks: ScriptBlock[];
  characters: Array<{
    name: string;
    description: string | null;
    appearsIn: number[];
    _needsAI: boolean;
  }>;
  scenes: Array<{
    location: string;
    time: string | null;
    setting: string | null;
    description: string | null;
    _needsAI: boolean;
  }>;
}

export interface Episode {
  id: string;
  number: number;
  title: string;
  characters: string[];
  scenes: string[];
  props: string[];
  scriptContent: string;
  originalScriptContent?: string;
  structuredContent?: StructuredContent;
  storyboard: StoryboardShot[];
  videoUrl: string | null;
  duration: number;
  status: AssetStatus;
}

export type ShotType = "特写" | "近景" | "中景" | "全景" | "远景" | "俯拍" | "仰拍";
export type CameraMovement = "固定" | "推进" | "拉远" | "左摇" | "右摇" | "跟踪" | "环绕" | "手持";
export type ColorMood = "暖调" | "冷调" | "暗调" | "明亮" | "柔光" | "高对比" | "复古" | "梦幻";

export interface CameraSetup {
  panoramaAssetId?: string;
  azimuth: number;     // 0-360（循环）
  elevation: number;   // -30~60
  distance: number;    // 0.6-1.4
}

export interface CharacterOverlay {
  characterId: string;
  appearanceId?: string;
  x: number;          // 0-1 归一化
  y: number;
  scale: number;      // 0.3-2.0
  flipX?: boolean;
}

export interface StoryboardShot {
  id: string;
  order: number;
  sceneNumber?: number;
  cutNumber?: number;
  subCut?: string;
  shotLabel?: string;
  description: string;
  characterIds: string[];
  sceneId: string;
  shotType: ShotType;
  cameraMovement: CameraMovement;
  colorMood: ColorMood;
  duration: number;
  dialogue: string | null;
  narration: string | null;
  soundEffects: string[];
  bgmNote: string;
  transition: "硬切" | "淡入淡出" | "溶解" | "划像" | "黑场";
  referenceImages?: string[] | null;
  cameraSetup?: CameraSetup | null;
  characterOverlays?: CharacterOverlay[];
  backgroundCropUrl?: string | null;
  imageUrl: string | null;
  videoUrl: string | null;
  status: AssetStatus;
}

export interface AIMessage {
  id: string;
  role: "美术" | "导演" | "编剧" | "system";
  name: string;
  content: string;
  timestamp: string;
}

// ─── Diff 提取相关类型 ───

export interface AssetDiffEntry {
  id?: string;
  name: string;
  type?: string;
  hasImages?: boolean;
  changes?: string[];
  oldDescription?: string;
  newDescription?: string;
}

export interface AssetDiffCategory {
  kept: AssetDiffEntry[];
  updated: AssetDiffEntry[];
  added: AssetDiffEntry[];
  disappeared: AssetDiffEntry[];
}

export interface AssetDiffResult {
  characters: AssetDiffCategory;
  scenes: AssetDiffCategory;
  props: AssetDiffCategory;
  locations: AssetDiffCategory;
}

export type DisappearedDecision = "archive" | "keep" | "delete";

export interface ApplyDecisions {
  disappearedCharacters: Record<string, DisappearedDecision>;
  disappearedScenes: Record<string, DisappearedDecision>;
  disappearedProps: Record<string, DisappearedDecision>;
  skipUpdates?: string[];
}

// ─── Agent Action 相关类型 ───

export interface AgentAction {
  id: string;
  toolName: string;
  parameters: Record<string, any>;
  riskLevel: "low" | "high";
  description: string;
  status: "pending" | "approved" | "rejected" | "executed";
}

export interface ChatReplyWithActions {
  reply: string;
  pendingActions?: AgentAction[];
  executedActions?: AgentAction[];
}
