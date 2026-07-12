"use client";

import { useState, useMemo } from "react";
import type {
  AssetDiffResult,
  AssetDiffEntry,
  AssetDiffCategory,
  ApplyDecisions,
  DisappearedDecision,
} from "@/types/project";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Plus,
  Pencil,
  AlertTriangle,
  Minus,
  ChevronDown,
  ChevronRight,
  Users,
  MapPin,
  Package,
  Loader2,
  Check,
  X,
  Archive,
  Shield,
  Trash2,
  Image as ImageIcon,
} from "lucide-react";

interface AssetDiffPreviewProps {
  data: AssetDiffResult;
  onConfirm: (decisions: ApplyDecisions) => void;
  onCancel: () => void;
  loading?: boolean;
}

type TabKey = "characters" | "scenes" | "props";

const TAB_CONFIG: { key: TabKey; label: string; icon: typeof Users }[] = [
  { key: "characters", label: "角色", icon: Users },
  { key: "scenes", label: "场景", icon: MapPin },
  { key: "props", label: "道具", icon: Package },
];

function countChanges(cat: AssetDiffCategory) {
  return cat.added.length + cat.updated.length + cat.disappeared.length;
}

function CollapsibleSection({
  title,
  icon: Icon,
  iconColor,
  count,
  defaultOpen = true,
  children,
}: {
  title: string;
  icon: typeof Plus;
  iconColor: string;
  count: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (count === 0) return null;

  return (
    <div className="mb-3">
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-gray-400" />
        ) : (
          <ChevronRight className="h-4 w-4 text-gray-400" />
        )}
        <Icon className={`h-4 w-4 ${iconColor}`} />
        <span>{title}</span>
        <Badge variant="secondary" className="ml-auto">
          {count}
        </Badge>
      </button>
      <div
        className={`overflow-hidden transition-all duration-200 ${
          open ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"
        }`}
      >
        <div className="space-y-1 px-2 pt-1">{children}</div>
      </div>
    </div>
  );
}

function AddedItem({ item }: { item: AssetDiffEntry }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-emerald-100 bg-emerald-50/50 px-4 py-2.5">
      <Plus className="h-4 w-4 shrink-0 text-emerald-600" />
      <span className="font-medium text-gray-800">{item.name}</span>
      {item.type && (
        <Badge variant="outline" className="text-emerald-700 border-emerald-200">
          {item.type}
        </Badge>
      )}
    </div>
  );
}

function UpdatedItem({
  item,
  skipped,
  onToggleSkip,
}: {
  item: AssetDiffEntry;
  skipped: boolean;
  onToggleSkip: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-blue-100 bg-blue-50/30">
      <div className="flex items-center gap-3 px-4 py-2.5">
        <Pencil className="h-4 w-4 shrink-0 text-blue-600" />
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex flex-1 items-center gap-2 text-left"
        >
          <span className="font-medium text-gray-800">{item.name}</span>
          {item.changes && item.changes.length > 0 && (
            <span className="text-xs text-blue-600">
              {item.changes.length} 项变更
            </span>
          )}
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-gray-400" />
          )}
        </button>
        <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-xs text-gray-500">
          <input
            type="checkbox"
            checked={skipped}
            onChange={onToggleSkip}
            className="h-3.5 w-3.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
          />
          跳过此更新
        </label>
      </div>
      <div
        className={`overflow-hidden transition-all duration-200 ${
          expanded ? "max-h-[500px] opacity-100" : "max-h-0 opacity-0"
        }`}
      >
        <div className="border-t border-blue-100 px-4 py-3 text-xs">
          {item.changes && item.changes.length > 0 && (
            <ul className="mb-2 space-y-1 text-gray-600">
              {item.changes.map((c, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <Minus className="mt-0.5 h-3 w-3 shrink-0 text-blue-400" />
                  {c}
                </li>
              ))}
            </ul>
          )}
          {(item.oldDescription || item.newDescription) && (
            <div className="space-y-2">
              {item.oldDescription && (
                <div className="rounded-md bg-red-50 px-3 py-2">
                  <span className="mr-1.5 font-medium text-red-600">旧:</span>
                  <span className="text-gray-700">{item.oldDescription}</span>
                </div>
              )}
              {item.newDescription && (
                <div className="rounded-md bg-emerald-50 px-3 py-2">
                  <span className="mr-1.5 font-medium text-emerald-600">新:</span>
                  <span className="text-gray-700">{item.newDescription}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DisappearedItem({
  item,
  decision,
  onDecisionChange,
}: {
  item: AssetDiffEntry;
  decision: DisappearedDecision;
  onDecisionChange: (d: DisappearedDecision) => void;
}) {
  const options: { value: DisappearedDecision; label: string; icon: typeof Archive }[] = [
    { value: "archive", label: "归档", icon: Archive },
    { value: "keep", label: "保留", icon: Shield },
    { value: "delete", label: "删除", icon: Trash2 },
  ];

  return (
    <div className="flex items-center gap-3 rounded-lg border border-amber-100 bg-amber-50/40 px-4 py-2.5">
      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
      <span className="font-medium text-gray-800">{item.name}</span>
      {item.hasImages && (
        <Badge variant="outline" className="border-amber-200 text-amber-700">
          <ImageIcon className="mr-0.5 h-3 w-3" />
          有图片
        </Badge>
      )}
      <div className="ml-auto flex shrink-0 gap-1">
        {options.map((opt) => {
          const disabled = opt.value === "delete" && item.hasImages;
          const active = decision === opt.value;
          return (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${
                disabled
                  ? "cursor-not-allowed opacity-40"
                  : active
                    ? opt.value === "delete"
                      ? "bg-red-100 text-red-700"
                      : opt.value === "archive"
                        ? "bg-amber-100 text-amber-700"
                        : "bg-blue-100 text-blue-700"
                    : "text-gray-500 hover:bg-gray-100"
              }`}
            >
              <input
                type="radio"
                name={`disappeared-${item.id}`}
                value={opt.value}
                checked={active}
                disabled={disabled}
                onChange={() => onDecisionChange(opt.value)}
                className="sr-only"
              />
              <opt.icon className="h-3 w-3" />
              {opt.label}
            </label>
          );
        })}
      </div>
    </div>
  );
}

function KeptItem({ item }: { item: AssetDiffEntry }) {
  return (
    <div className="flex items-center gap-3 px-4 py-1.5 text-sm text-gray-500">
      <Check className="h-3.5 w-3.5 text-gray-400" />
      <span>{item.name}</span>
    </div>
  );
}

export function AssetDiffPreview({
  data,
  onConfirm,
  onCancel,
  loading = false,
}: AssetDiffPreviewProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("characters");

  const [decisions, setDecisions] = useState<{
    disappearedCharacters: Record<string, DisappearedDecision>;
    disappearedScenes: Record<string, DisappearedDecision>;
    disappearedProps: Record<string, DisappearedDecision>;
    skipUpdates: string[];
  }>(() => {
    const initDisappeared = (items: AssetDiffEntry[]) => {
      const map: Record<string, DisappearedDecision> = {};
      for (const item of items) {
        map[item.id!] = item.hasImages ? "archive" : "delete";
      }
      return map;
    };
    return {
      disappearedCharacters: initDisappeared(data.characters.disappeared),
      disappearedScenes: initDisappeared(data.scenes.disappeared),
      disappearedProps: initDisappeared(data.props.disappeared),
      skipUpdates: [],
    };
  });

  const disappearedKeyMap: Record<TabKey, keyof typeof decisions> = {
    characters: "disappearedCharacters",
    scenes: "disappearedScenes",
    props: "disappearedProps",
  };

  const stats = useMemo(() => {
    const sum = (fn: (c: AssetDiffCategory) => number) =>
      fn(data.characters) + fn(data.scenes) + fn(data.props);
    return {
      added: sum((c) => c.added.length),
      updated: sum((c) => c.updated.length),
      disappeared: sum((c) => c.disappeared.length),
      kept: sum((c) => c.kept.length),
    };
  }, [data]);

  const totalChanges = stats.added + stats.updated + stats.disappeared;

  const handleDisappearedChange = (
    tab: TabKey,
    id: string,
    value: DisappearedDecision
  ) => {
    const key = disappearedKeyMap[tab];
    setDecisions((prev) => ({
      ...prev,
      [key]: { ...(prev[key] as Record<string, DisappearedDecision>), [id]: value },
    }));
  };

  const handleToggleSkip = (id: string) => {
    setDecisions((prev) => ({
      ...prev,
      skipUpdates: prev.skipUpdates.includes(id)
        ? prev.skipUpdates.filter((s) => s !== id)
        : [...prev.skipUpdates, id],
    }));
  };

  const handleConfirm = () => {
    onConfirm({
      disappearedCharacters: decisions.disappearedCharacters,
      disappearedScenes: decisions.disappearedScenes,
      disappearedProps: decisions.disappearedProps,
      skipUpdates: decisions.skipUpdates,
    });
  };

  const renderTabContent = (tab: TabKey) => {
    const category = data[tab];

    const noChanges =
      category.added.length === 0 &&
      category.updated.length === 0 &&
      category.disappeared.length === 0 &&
      category.kept.length === 0;

    if (noChanges) {
      return (
        <div className="flex flex-col items-center justify-center py-12 text-gray-400">
          <Package className="mb-2 h-8 w-8" />
          <span className="text-sm">暂无数据</span>
        </div>
      );
    }

    const dKey = disappearedKeyMap[tab] as
      | "disappearedCharacters"
      | "disappearedScenes"
      | "disappearedProps";

    return (
      <div className="space-y-1">
        <CollapsibleSection
          title="新增"
          icon={Plus}
          iconColor="text-emerald-600"
          count={category.added.length}
        >
          {category.added.map((item, i) => (
            <AddedItem key={item.id || i} item={item} />
          ))}
        </CollapsibleSection>

        <CollapsibleSection
          title="描述更新"
          icon={Pencil}
          iconColor="text-blue-600"
          count={category.updated.length}
        >
          {category.updated.map((item, i) => (
            <UpdatedItem
              key={item.id || i}
              item={item}
              skipped={decisions.skipUpdates.includes(item.id || "")}
              onToggleSkip={() => handleToggleSkip(item.id || "")}
            />
          ))}
        </CollapsibleSection>

        <CollapsibleSection
          title="已消失"
          icon={AlertTriangle}
          iconColor="text-amber-600"
          count={category.disappeared.length}
        >
          {category.disappeared.map((item, i) => (
            <DisappearedItem
              key={item.id || i}
              item={item}
              decision={decisions[dKey][item.id!] || "archive"}
              onDecisionChange={(v) =>
                handleDisappearedChange(tab, item.id!, v)
              }
            />
          ))}
        </CollapsibleSection>

        <CollapsibleSection
          title="保留"
          icon={Check}
          iconColor="text-gray-400"
          count={category.kept.length}
          defaultOpen={false}
        >
          {category.kept.map((item, i) => (
            <KeptItem key={item.id || i} item={item} />
          ))}
        </CollapsibleSection>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center animate-in fade-in duration-200">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onCancel}
      />
      <div className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl animate-in slide-in-from-bottom-4 duration-300">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
          <h2 className="text-lg font-semibold text-gray-900">资产变更预览</h2>
          <button
            onClick={onCancel}
            className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {totalChanges === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center py-16 text-gray-400">
            <Check className="mb-3 h-12 w-12 text-emerald-400" />
            <p className="text-base font-medium text-gray-600">没有检测到变化</p>
            <p className="mt-1 text-sm text-gray-400">当前剧本资产与之前一致</p>
          </div>
        ) : (
          <>
            {/* Tabs */}
            <div className="flex border-b border-gray-100 px-6">
              {TAB_CONFIG.map(({ key, label, icon: TabIcon }) => {
                const changeCount = countChanges(data[key]);
                const isActive = activeTab === key;
                return (
                  <button
                    key={key}
                    onClick={() => setActiveTab(key)}
                    className={`relative flex items-center gap-1.5 px-4 py-3 text-sm font-medium transition-colors ${
                      isActive
                        ? "text-indigo-600"
                        : "text-gray-500 hover:text-gray-700"
                    }`}
                  >
                    <TabIcon className="h-4 w-4" />
                    {label}
                    {changeCount > 0 && (
                      <span
                        className={`ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-medium ${
                          isActive
                            ? "bg-indigo-100 text-indigo-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {changeCount}
                      </span>
                    )}
                    {isActive && (
                      <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-indigo-600" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto px-6 py-4">
              {renderTabContent(activeTab)}
            </div>
          </>
        )}

        {/* Footer */}
        <div className="border-t border-gray-100 px-6 py-4">
          <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              新增 {stats.added} 项
            </span>
            <span className="text-gray-300">|</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-blue-500" />
              更新 {stats.updated} 项
            </span>
            <span className="text-gray-300">|</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-500" />
              消失 {stats.disappeared} 项
            </span>
            <span className="text-gray-300">|</span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-gray-400" />
              保留 {stats.kept} 项
            </span>
          </div>
          <div className="flex justify-end gap-3">
            <Button variant="outline" onClick={onCancel} disabled={loading}>
              取消
            </Button>
            <Button onClick={handleConfirm} disabled={loading}>
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  处理中…
                </>
              ) : (
                "确认变更"
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
