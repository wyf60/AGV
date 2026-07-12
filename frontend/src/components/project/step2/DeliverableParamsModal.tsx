"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, Sparkles, X } from "lucide-react";

interface HeightChartParams {
  characters: { id: string; name: string; hasImage: boolean }[];
  heights: Record<string, string>;
  selectedIds: Set<string>;
}

interface ExpressionParams {
  characterId: string;
  characterName: string;
  expressions: string[];
}

interface DeliverableParamsModalProps {
  type: string;
  title: string;
  params: Record<string, any>;
  onConfirm: (enrichedParams: Record<string, any>) => void;
  onClose: () => void;
  generating?: boolean;
}

const DEFAULT_EXPRESSIONS = [
  "喜（开心）",
  "怒（愤怒）",
  "哀（悲伤）",
  "惧（恐惧）",
  "惊（惊讶）",
  "平静",
];

const EXTRA_EXPRESSIONS = [
  "狡黠",
  "轻蔑",
  "坚毅",
  "温柔微笑",
  "羞涩",
  "厌恶",
  "忧虑",
  "得意",
  "阴沉",
  "疑惑",
];

export function DeliverableParamsModal({
  type,
  title,
  params,
  onConfirm,
  onClose,
  generating,
}: DeliverableParamsModalProps) {
  if (type === "height-chart") {
    return (
      <HeightChartModal
        title={title}
        params={params}
        onConfirm={onConfirm}
        onClose={onClose}
        generating={generating}
      />
    );
  }

  if (type === "expression-sheet") {
    return (
      <ExpressionModal
        title={title}
        params={params}
        onConfirm={onConfirm}
        onClose={onClose}
        generating={generating}
      />
    );
  }

  onConfirm(params);
  return null;
}

function HeightChartModal({
  title,
  params,
  onConfirm,
  onClose,
  generating,
}: Omit<DeliverableParamsModalProps, "type">) {
  const characterIds: string[] = params.characterIds || [];
  const [heights, setHeights] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(characterIds));

  const handleToggle = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = () => {
    onConfirm({
      ...params,
      characterIds: Array.from(selectedIds),
      heights,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4 overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800">{title} - 参数设置</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
          <p className="text-xs text-gray-500">选择要包含的角色，并设置身高（可选）：</p>
          {characterIds.map((id: string) => (
            <div key={id} className="flex items-center gap-3">
              <input
                type="checkbox"
                className="rounded border-gray-300 text-violet-600"
                checked={selectedIds.has(id)}
                onChange={() => handleToggle(id)}
              />
              <span className="text-sm text-gray-700 flex-1">{id.slice(0, 8)}...</span>
              <input
                type="number"
                className="w-20 rounded-md border border-gray-200 px-2 py-1 text-xs text-center"
                placeholder="身高cm"
                value={heights[id] || ""}
                onChange={(e) =>
                  setHeights((prev) => ({ ...prev, [id]: e.target.value }))
                }
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end gap-2 p-4 border-t border-gray-100">
          <Button size="sm" variant="outline" className="text-xs rounded-lg" onClick={onClose}>
            取消
          </Button>
          <Button
            size="sm"
            className="text-xs rounded-lg bg-violet-500 hover:bg-violet-600 text-white"
            disabled={selectedIds.size < 2 || generating}
            onClick={handleSubmit}
          >
            {generating ? (
              <><Loader2 className="h-3 w-3 mr-1 animate-spin" />生成中</>
            ) : (
              <><Sparkles className="h-3 w-3 mr-1" />确认生成</>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

function ExpressionModal({
  title,
  params,
  onConfirm,
  onClose,
  generating,
}: Omit<DeliverableParamsModalProps, "type">) {
  const [selectedExprs, setSelectedExprs] = useState<string[]>([...DEFAULT_EXPRESSIONS]);
  const [customExpr, setCustomExpr] = useState("");

  const handleToggleExtra = (expr: string) => {
    setSelectedExprs((prev) =>
      prev.includes(expr) ? prev.filter((e) => e !== expr) : [...prev, expr]
    );
  };

  const handleAddCustom = () => {
    if (customExpr.trim() && !selectedExprs.includes(customExpr.trim())) {
      setSelectedExprs((prev) => [...prev, customExpr.trim()]);
      setCustomExpr("");
    }
  };

  const handleSubmit = () => {
    onConfirm({
      ...params,
      expressions: selectedExprs,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4 overflow-hidden">
        <div className="flex items-center justify-between p-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-800">{title} - 表情选择</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 space-y-4 max-h-[60vh] overflow-y-auto">
          <div>
            <p className="text-xs text-gray-500 mb-2">基础表情（默认包含）：</p>
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_EXPRESSIONS.map((expr) => (
                <span
                  key={expr}
                  className="px-2 py-1 rounded-md bg-violet-50 text-violet-700 text-xs border border-violet-200"
                >
                  {expr}
                </span>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs text-gray-500 mb-2">性格特征表情（AI推荐，可选）：</p>
            <div className="flex flex-wrap gap-1.5">
              {EXTRA_EXPRESSIONS.map((expr) => (
                <button
                  key={expr}
                  onClick={() => handleToggleExtra(expr)}
                  className={`px-2 py-1 rounded-md text-xs border transition-all ${
                    selectedExprs.includes(expr)
                      ? "bg-violet-50 text-violet-700 border-violet-300"
                      : "bg-gray-50 text-gray-500 border-gray-200 hover:border-gray-300"
                  }`}
                >
                  {selectedExprs.includes(expr) ? "✓ " : ""}
                  {expr}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs text-gray-500 mb-2">自定义表情：</p>
            <div className="flex gap-2">
              <input
                type="text"
                className="flex-1 rounded-md border border-gray-200 px-2 py-1 text-xs"
                placeholder="输入表情名称"
                value={customExpr}
                onChange={(e) => setCustomExpr(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddCustom()}
              />
              <Button size="sm" variant="outline" className="text-xs" onClick={handleAddCustom}>
                添加
              </Button>
            </div>
          </div>
          <div>
            <p className="text-xs text-gray-400">
              当前已选 {selectedExprs.length} 种表情
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2 p-4 border-t border-gray-100">
          <Button size="sm" variant="outline" className="text-xs rounded-lg" onClick={onClose}>
            取消
          </Button>
          <Button
            size="sm"
            className="text-xs rounded-lg bg-violet-500 hover:bg-violet-600 text-white"
            disabled={selectedExprs.length < 3 || generating}
            onClick={handleSubmit}
          >
            {generating ? (
              <><Loader2 className="h-3 w-3 mr-1 animate-spin" />生成中</>
            ) : (
              <><Sparkles className="h-3 w-3 mr-1" />确认生成（{selectedExprs.length}个表情）</>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
