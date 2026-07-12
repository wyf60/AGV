export const FOLDER_COLOR_TAGS = [
  {
    value: null,
    label: "无标记",
    dotClass: "bg-white/[0.22] ring-white/20",
    buttonClass: "bg-white/[0.18] border-white/20",
  },
  {
    value: "red",
    label: "红色",
    dotClass: "bg-rose-400 ring-rose-200/30 shadow-[0_0_14px_rgba(251,113,133,0.45)]",
    buttonClass: "bg-rose-400 border-rose-200/50",
  },
  {
    value: "orange",
    label: "橙色",
    dotClass: "bg-orange-400 ring-orange-200/30 shadow-[0_0_14px_rgba(251,146,60,0.45)]",
    buttonClass: "bg-orange-400 border-orange-200/50",
  },
  {
    value: "yellow",
    label: "黄色",
    dotClass: "bg-amber-300 ring-amber-100/30 shadow-[0_0_14px_rgba(252,211,77,0.45)]",
    buttonClass: "bg-amber-300 border-amber-100/50",
  },
  {
    value: "green",
    label: "绿色",
    dotClass: "bg-emerald-400 ring-emerald-200/30 shadow-[0_0_14px_rgba(52,211,153,0.45)]",
    buttonClass: "bg-emerald-400 border-emerald-200/50",
  },
  {
    value: "blue",
    label: "蓝色",
    dotClass: "bg-sky-400 ring-sky-200/30 shadow-[0_0_14px_rgba(56,189,248,0.45)]",
    buttonClass: "bg-sky-400 border-sky-200/50",
  },
  {
    value: "purple",
    label: "紫色",
    dotClass: "bg-violet-400 ring-violet-200/30 shadow-[0_0_14px_rgba(167,139,250,0.45)]",
    buttonClass: "bg-violet-400 border-violet-200/50",
  },
  {
    value: "cyan",
    label: "青色",
    dotClass: "bg-cyan-300 ring-cyan-100/30 shadow-[0_0_14px_rgba(103,232,249,0.45)]",
    buttonClass: "bg-cyan-300 border-cyan-100/50",
  },
  {
    value: "gray",
    label: "灰色",
    dotClass: "bg-slate-400 ring-slate-100/30 shadow-[0_0_14px_rgba(148,163,184,0.36)]",
    buttonClass: "bg-slate-400 border-slate-100/50",
  },
] as const;

export type FolderColorTag = Exclude<(typeof FOLDER_COLOR_TAGS)[number]["value"], null>;

export function getFolderColorDotClass(colorTag?: string | null) {
  return (
    FOLDER_COLOR_TAGS.find((item) => item.value === colorTag)?.dotClass ||
    FOLDER_COLOR_TAGS[0].dotClass
  );
}

export function getFolderColorLabel(colorTag?: string | null) {
  return FOLDER_COLOR_TAGS.find((item) => item.value === colorTag)?.label || "无标记";
}
