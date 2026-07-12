// Frontend mirror of the backend conan ModAI image registry — used to decide
// which parameter controls (aspect ratio / size / quality) to show for a model.

export type ModaiFamily = "gemini" | "gpt" | "mj";

export interface ModaiUiModel {
  family: ModaiFamily;
  /** Aspect ratios (Gemini / MJ). */
  ratios?: string[];
  /** Gemini size buckets. */
  imageSizes?: string[];
  /** GPT size presets — value is "WxH", label is friendly. */
  gptSizes?: { value: string; label: string }[];
  /** GPT quality buckets. */
  qualities?: string[];
  blend?: boolean;
  describe?: boolean;
}

const GEMINI: ModaiUiModel = {
  family: "gemini",
  ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3", "21:9", "4:5", "5:4"],
  imageSizes: ["1K", "2K", "4K"],
};

const GPT: ModaiUiModel = {
  family: "gpt",
  gptSizes: [
    { value: "1024x1024", label: "1:1 · 1024×1024" },
    { value: "1536x1024", label: "3:2 · 1536×1024" },
    { value: "1024x1536", label: "2:3 · 1024×1536" },
    { value: "2560x1440", label: "16:9 · 2560×1440" },
    { value: "3824x2144", label: "16:9 · 3824×2144" },
  ],
  qualities: ["low", "medium", "high"],
};

const MJ: ModaiUiModel = {
  family: "mj",
  ratios: ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"],
  blend: true,
  describe: true,
};

// Maps frontend model ids (and aliases) to their UI definition.
const BY_ID: Record<string, ModaiUiModel> = {
  "gemini-3-pro-image-preview": GEMINI,
  gemini: GEMINI,
  "gemini-pro": GEMINI,
  "gemini-3-pro": GEMINI,
  "gemini-3-pro-image": GEMINI,
  "gemini-flash": GEMINI,
  "gpt-image-2": GPT,
  "gpt-image": GPT,
  "gpt-image-3": GPT,
  "midjourney-v8.1": MJ,
  mj: MJ,
  midjourney: MJ,
  "midjourney-v8": MJ,
};

export function resolveUiModel(modelId: string): ModaiUiModel | null {
  if (!modelId) return null;
  if (BY_ID[modelId]) return BY_ID[modelId];
  // Heuristic fallback for arbitrary DB ids.
  const id = modelId.toLowerCase();
  if (id.includes("midjourney") || id === "mj") return MJ;
  if (id.includes("gpt")) return GPT;
  if (id.includes("gemini")) return GEMINI;
  return null;
}
