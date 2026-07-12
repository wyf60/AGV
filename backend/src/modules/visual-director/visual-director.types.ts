export interface VisualStyleGuide {
  palette: string[];
  lightingLanguage: string;
  materialPreference: string;
  eraConstraints: string[];
  forbidden: string[];
  cameraStyle: string;
  referenceKeywords: string[];
  tone: string;
}

export type ArtDeliverableType =
  | 'height-chart'
  | 'char-prop-scale'
  | 'char-scene-scale'
  | 'lineup'
  | 'costume-overview'
  | 'color-script'
  | 'turnaround'
  | 'expression-sheet'
  | 'character-design-sheet'
  | 'panorama-equirect'
  | 'panorama-cubemap';

export interface ArtDeliverableSuggestion {
  type: ArtDeliverableType;
  title: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  params: Record<string, any>;
}

export interface VisualAnalysisResult {
  styleGuide: VisualStyleGuide;
  suggestions: ArtDeliverableSuggestion[];
  warnings: VisualWarning[];
}

export interface VisualWarning {
  severity: 'error' | 'warning' | 'info';
  category: 'consistency' | 'era' | 'proportion' | 'missing' | 'forbidden';
  message: string;
  relatedAssets?: string[];
}

export interface DeliverablePromptTemplate {
  type: ArtDeliverableType;
  size: string;
  promptTemplate: string;
  useImg2Img: boolean;
  referenceImageStrategy?: 'character-fronts' | 'scene-wide' | 'prop-main' | 'all-costumes';
}

export const DELIVERABLE_SPECS: Record<ArtDeliverableType, { size: string; label: string; description: string; requiresRef: boolean; category: 'character' | 'scene' | 'prop' | 'visual' }> = {
  'height-chart': {
    size: '1792x1024',
    label: '多角色身高比例图',
    description: '所有主要角色并排站立，展示身高对比关系',
    requiresRef: true,
    category: 'character',
  },
  'expression-sheet': {
    size: '1792x1024',
    label: '角色表情图示',
    description: '角色6-8种表情变化参考（含性格特征表情）',
    requiresRef: true,
    category: 'character',
  },
  'character-design-sheet': {
    size: '2560x1440',
    label: '角色设定图',
    description: '综合设定图：全身+转面+表情+细节+色板（单角色或多变体）',
    requiresRef: true,
    category: 'character',
  },
  'char-prop-scale': {
    size: '1024x1024',
    label: '角色-道具比例图',
    description: '角色持有/使用道具，展示正确的尺寸比例关系',
    requiresRef: true,
    category: 'prop',
  },
  'char-scene-scale': {
    size: '1792x1024',
    label: '角色-场景比例图',
    description: '角色在场景中的大小关系参考',
    requiresRef: true,
    category: 'scene',
  },
  'lineup': {
    size: '1792x1024',
    label: '多角色站位图',
    description: '场景中多角色的位置关系与调度参考',
    requiresRef: true,
    category: 'character',
  },
  'costume-overview': {
    size: '1792x1024',
    label: '角色多形象总览',
    description: '同一角色不同造型变体并排对比',
    requiresRef: true,
    category: 'character',
  },
  'color-script': {
    size: '1792x1024',
    label: '全剧色彩脚本',
    description: '按时间线展示全剧色彩情绪变化的缩略图序列',
    requiresRef: false,
    category: 'visual',
  },
  'turnaround': {
    size: '1792x1024',
    label: '角色转面图',
    description: '角色 5 角度标准 Turnaround Sheet',
    requiresRef: true,
    category: 'character',
  },
  'panorama-equirect': {
    size: '2560x1280',
    label: '场景全景图（720°全球面）',
    description: '720°等距柱状投影全景图，完整覆盖天顶与地面，可映射到球面交互查看',
    requiresRef: true,
    category: 'scene',
  },
  'panorama-cubemap': {
    size: '1024x1024',
    label: '场景全景图（六面体）',
    description: '6 面 cubemap 全景，拼合后可交互查看',
    requiresRef: true,
    category: 'scene',
  },
};
