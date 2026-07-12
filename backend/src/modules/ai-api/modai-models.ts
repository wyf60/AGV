export type ModaiFamily = 'gemini' | 'gpt' | 'mj';

export interface ModaiModelDef {
  /** Canonical model id sent to the platform. */
  id: string;
  family: ModaiFamily;
  label: string;
  t2i: boolean;
  i2i: boolean;
  blend?: boolean;
  /** Supported aspect ratios (Gemini / MJ). */
  ratios?: string[];
  /** Supported size buckets — Gemini: 1K/2K/4K; GPT: WxH presets. */
  sizes?: string[];
  /** GPT quality buckets. */
  qualities?: string[];
  /** Max images per request. */
  maxCount?: number;
  /** Max reference images for i2i. */
  maxRefs?: number;
  /** Supports a negative prompt (Gemini T2I). */
  negative?: boolean;
}

export const MODAI_IMAGE_MODELS: Record<string, ModaiModelDef> = {
  'gemini-3-pro-image-preview': {
    id: 'gemini-3-pro-image-preview',
    family: 'gemini',
    label: 'Gemini 3 Pro Image',
    t2i: true,
    i2i: true,
    ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '4:5', '5:4'],
    sizes: ['1K', '2K', '4K'],
    maxCount: 4,
    maxRefs: 4,
    negative: true,
  },
  'gpt-image-2': {
    id: 'gpt-image-2',
    family: 'gpt',
    label: 'GPT Image',
    t2i: true,
    i2i: true,
    sizes: ['1024x1024', '1536x1024', '1024x1536', '2560x1440', '3824x2144'],
    qualities: ['low', 'medium', 'high'],
    maxCount: 10,
    maxRefs: 10,
  },
  'midjourney-v8.1': {
    id: 'midjourney-v8.1',
    family: 'mj',
    label: 'Midjourney v8.1',
    t2i: true,
    i2i: true,
    blend: true,
    ratios: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'],
    maxRefs: 5,
  },
};

const ALIASES: Record<string, string> = {
  gemini: 'gemini-3-pro-image-preview',
  'gemini-pro': 'gemini-3-pro-image-preview',
  'gemini-3-pro': 'gemini-3-pro-image-preview',
  'gemini-3-pro-image': 'gemini-3-pro-image-preview',
  'gemini-flash': 'gemini-3-pro-image-preview',
  'gpt-image': 'gpt-image-2',
  'gpt-image-3': 'gpt-image-2',
  mj: 'midjourney-v8.1',
  midjourney: 'midjourney-v8.1',
  'midjourney-v8': 'midjourney-v8.1',
};

export function resolveModaiModel(frontendId: string): ModaiModelDef | null {
  if (!frontendId) return null;
  const resolved = ALIASES[frontendId] || frontendId;
  return MODAI_IMAGE_MODELS[resolved] || null;
}
