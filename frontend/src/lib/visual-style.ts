const STYLE_LABELS: Record<string, string> = {
  realistic: "真人实拍",
  anime: "动漫",
  "anime-2d": "2D动漫",
  "3d-beautiful": "3D欧美",
  "3d-realistic": "3D真实",
  "3d-fantasy": "3D玄幻",
  cyberpunk: "赛博朋克",
  versatile: "多元风格",
};

let cachedCustomStyles: Record<string, string> | null = null;

export function setCustomStyleCache(styles: { id: string; name: string }[]) {
  cachedCustomStyles = {};
  for (const s of styles) {
    cachedCustomStyles[s.id] = s.name;
  }
}

export function getStyleLabel(style: string): string {
  if (!style) return "未设置";
  if (STYLE_LABELS[style]) return STYLE_LABELS[style];
  if (cachedCustomStyles?.[style]) return cachedCustomStyles[style];
  if (style.match(/^[0-9a-f]{8}-/)) return "自定义风格";
  return style;
}
