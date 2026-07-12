"use client";

import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
  Trash2,
  Check,
  X,
  Eye,
  EyeOff,
  Loader2,
  Zap,
  AlertCircle,
  Server,
  Image as ImageIcon,
  Video,
  Type,
  ChevronDown,
  ChevronUp,
  Settings2,
  Brain,
  Mic,
  Music,
  AudioLines,
} from "lucide-react";
import { api } from "@/lib/api";
import { AppSidebar } from "@/components/layout/AppSidebar";

type ProviderType = "image" | "video" | "text" | "llm" | "tts" | "music" | "sfx";
type ProviderProtocol = "openai" | "modai";

interface ModelEntry {
  id: string;
  label: string;
  type: ProviderType;
  isDefault?: boolean;
}

interface ModelProvider {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  protocol: ProviderProtocol;
  models: ModelEntry[];
  capabilities: ProviderType[];
  isActive: boolean;
  sortOrder: number;
  headers: Record<string, string> | null;
  notes: string | null;
}

const TYPE_ICONS: Record<ProviderType, typeof ImageIcon> = {
  image: ImageIcon,
  video: Video,
  text: Type,
  llm: Brain,
  tts: Mic,
  music: Music,
  sfx: AudioLines,
};

const TYPE_LABELS: Record<ProviderType, string> = {
  image: "图片",
  video: "视频",
  text: "文本",
  llm: "推理",
  tts: "语音",
  music: "音乐",
  sfx: "音效",
};

const TYPE_COLORS: Record<ProviderType, string> = {
  image: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  video: "text-violet-400 bg-violet-500/10 border-violet-500/20",
  text: "text-sky-400 bg-sky-500/10 border-sky-500/20",
  llm: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  tts: "text-pink-400 bg-pink-500/10 border-pink-500/20",
  music: "text-orange-400 bg-orange-500/10 border-orange-500/20",
  sfx: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
};

const ALL_TYPES: ProviderType[] = ["image", "video", "text", "llm", "tts", "music", "sfx"];

const PROTOCOL_LABELS: Record<ProviderProtocol, string> = {
  openai: "OpenAI 兼容",
  modai: "聚合媒体接口",
};

export default function SettingsPage() {
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editingProvider, setEditingProvider] = useState<Partial<ModelProvider> | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ id: string; success: boolean; latencyMs: number; error?: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const loadProviders = useCallback(async () => {
    try {
      const data = await api.listModelProviders();
      setProviders(data);
    } catch (err) {
      console.error("Failed to load providers:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  const handleTest = async (id: string) => {
    setTesting(id);
    setTestResult(null);
    try {
      const result = await api.testModelProvider(id);
      setTestResult({ id, ...result });
    } catch (err: any) {
      setTestResult({ id, success: false, latencyMs: 0, error: err.message });
    } finally {
      setTesting(null);
    }
  };

  const handleToggleActive = async (provider: ModelProvider) => {
    try {
      const updated = await api.updateModelProvider(provider.id, { isActive: !provider.isActive });
      setProviders((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      console.error("Toggle failed:", err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("确定删除这个模型提供商？删除后使用该提供商模型的生成将不可用。")) return;
    try {
      await api.deleteModelProvider(id);
      setProviders((prev) => prev.filter((p) => p.id !== id));
    } catch (err) {
      console.error("Delete failed:", err);
    }
  };

  const handleSaveNew = async (data: any) => {
    setSaving(true);
    try {
      const created = await api.createModelProvider(data);
      setProviders((prev) => [...prev, created]);
      setShowAddForm(false);
    } catch (err) {
      console.error("Create failed:", err);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (id: string, data: any) => {
    setSaving(true);
    try {
      const updated = await api.updateModelProvider(id, data);
      setProviders((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      setEditingProvider(null);
    } catch (err) {
      console.error("Update failed:", err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="agv-cinematic-page">
      <AppSidebar />

      <div className="relative z-10 ml-24 max-w-4xl px-8 py-8">
        {/* Description */}
        <p className="text-sm text-slate-500 mb-6">
          管理 AI 模型提供商，配置 API 地址、密钥和可用模型。生成时后端会自动从这里读取配置。
        </p>

        {/* Add button */}
        <div className="flex justify-end mb-4">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => setShowAddForm(true)}
            className="flex items-center gap-2 rounded-full border border-cyan-100/30 bg-cyan-100/18 px-5 py-2.5 text-sm font-medium text-white shadow-[0_0_28px_rgba(103,232,249,0.14),inset_0_1px_0_rgba(255,255,255,0.22)] backdrop-blur-xl transition-all hover:bg-cyan-100/25"
          >
            <Plus className="h-4 w-4" />
            添加提供商
          </motion.button>
        </div>

        {/* Add form */}
        <AnimatePresence>
          {showAddForm && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden mb-4"
            >
              <ProviderForm
                onSave={handleSaveNew}
                onCancel={() => setShowAddForm(false)}
                saving={saving}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-indigo-500/50" />
          </div>
        )}

        {/* Empty */}
        {!loading && providers.length === 0 && !showAddForm && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="relative mb-6">
              <div className="absolute inset-0 blur-2xl bg-indigo-500/10 rounded-full" />
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.06] backdrop-blur-xl">
                <Server className="h-9 w-9 text-white/35" />
              </div>
            </div>
            <h3 className="text-lg font-medium text-slate-300 mb-2">暂无模型提供商</h3>
            <p className="text-sm text-slate-600 mb-4">点击「添加提供商」配置你的第一个 AI 模型 API</p>
          </div>
        )}

        {/* Provider list */}
        <div className="space-y-3">
          <AnimatePresence>
            {providers.map((provider) => (
              <motion.div
                key={provider.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="agv-glass-panel overflow-hidden rounded-2xl"
              >
                {editingProvider?.id === provider.id ? (
                  <div className="p-5">
                    <ProviderForm
                      initial={provider}
                      onSave={(data) => handleSaveEdit(provider.id, data)}
                      onCancel={() => setEditingProvider(null)}
                      saving={saving}
                    />
                  </div>
                ) : (
                  <>
                    {/* Provider header */}
                    <div
                      className="flex items-center gap-3 p-4 cursor-pointer hover:bg-white/[0.02] transition-colors"
                      onClick={() => setExpandedId(expandedId === provider.id ? null : provider.id)}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div className={`h-2 w-2 rounded-full ${provider.isActive ? "bg-emerald-400 shadow-lg shadow-emerald-400/30" : "bg-slate-600"}`} />
                        <h3 className="text-sm font-medium text-white truncate">{provider.name}</h3>
                        <span className="rounded border border-white/[0.08] px-1.5 py-0.5 text-[10px] text-slate-500">
                          {PROTOCOL_LABELS[provider.protocol || "openai"]}
                        </span>
                        <span className="text-[11px] text-slate-600 truncate">{provider.baseUrl}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {provider.capabilities.map((cap) => {
                          const Icon = TYPE_ICONS[cap];
                          return (
                            <span key={cap} className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] ${TYPE_COLORS[cap]}`}>
                              <Icon className="h-3 w-3" />
                              {TYPE_LABELS[cap]}
                            </span>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => { e.stopPropagation(); handleTest(provider.id); }}
                          disabled={testing === provider.id}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-indigo-400"
                          title="测试连通性"
                        >
                          {testing === provider.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleToggleActive(provider); }}
                          className={`flex h-7 w-7 items-center justify-center rounded-lg transition-colors ${provider.isActive ? "text-emerald-400 hover:bg-emerald-500/10" : "text-slate-600 hover:bg-white/[0.06]"}`}
                          title={provider.isActive ? "禁用" : "启用"}
                        >
                          {provider.isActive ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); setEditingProvider(provider); }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-white"
                          title="编辑"
                        >
                          <Settings2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDelete(provider.id); }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-red-500/10 hover:text-red-400"
                          title="删除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        {expandedId === provider.id ? (
                          <ChevronUp className="h-4 w-4 text-slate-600" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-600" />
                        )}
                      </div>
                    </div>

                    {/* Test result inline */}
                    {testResult && testResult.id === provider.id && (
                      <div className={`mx-4 mb-3 rounded-lg px-3 py-2 text-xs ${testResult.success ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" : "bg-red-500/10 text-red-400 border border-red-500/20"}`}>
                        {testResult.success ? (
                          <span>连接成功 · 延迟 {testResult.latencyMs}ms</span>
                        ) : (
                          <span className="flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" />
                            连接失败: {testResult.error}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Expanded models */}
                    <AnimatePresence>
                      {expandedId === provider.id && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden border-t border-white/[0.04]"
                        >
                          <div className="px-4 py-3">
                            <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-2">
                              可用模型 ({provider.models.length})
                            </div>
                            {provider.models.length === 0 ? (
                              <p className="text-xs text-slate-600 py-2">暂无模型，点击编辑添加</p>
                            ) : (
                              <div className="grid gap-1.5">
                                {provider.models.map((m) => {
                                  const Icon = TYPE_ICONS[m.type];
                                  return (
                                    <div
                                      key={m.id}
                                      className="flex items-center gap-2 rounded-lg bg-white/[0.02] px-3 py-2"
                                    >
                                      <Icon className={`h-3.5 w-3.5 ${TYPE_COLORS[m.type]?.split(" ")[0] || "text-slate-400"}`} />
                                      <span className="text-xs font-mono text-slate-300">{m.id}</span>
                                      <span className="text-[11px] text-slate-500">{m.label}</span>
                                      {m.isDefault && (
                                        <span className="ml-auto rounded bg-indigo-500/10 border border-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-400">默认</span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {provider.apiKey && (
                              <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-600">
                                <span>API Key:</span>
                                <code className="font-mono text-slate-500">{provider.apiKey}</code>
                              </div>
                            )}

                            {provider.notes && (
                              <p className="mt-2 text-xs text-slate-600">{provider.notes}</p>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// ─── Provider Form Component ────────────────────────────────

function ProviderForm({
  initial,
  onSave,
  onCancel,
  saving,
}: {
  initial?: Partial<ModelProvider>;
  onSave: (data: any) => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const [name, setName] = useState(initial?.name || "");
  const [baseUrl, setBaseUrl] = useState(initial?.baseUrl || "https://");
  const [apiKey, setApiKey] = useState("");
  const [protocol, setProtocol] = useState<ProviderProtocol>(initial?.protocol || "openai");
  const [showKey, setShowKey] = useState(false);
  const [capabilities, setCapabilities] = useState<ProviderType[]>(initial?.capabilities || ["image"]);
  const [models, setModels] = useState<ModelEntry[]>(initial?.models || []);
  const [headersText, setHeadersText] = useState(
    initial?.headers ? JSON.stringify(initial.headers, null, 2) : "",
  );
  const [notes, setNotes] = useState(initial?.notes || "");
  const [formError, setFormError] = useState("");

  const [newModelId, setNewModelId] = useState("");
  const [newModelLabel, setNewModelLabel] = useState("");
  const [newModelType, setNewModelType] = useState<ProviderType>("image");

  const toggleCap = (cap: ProviderType) => {
    setCapabilities((prev) =>
      prev.includes(cap) ? prev.filter((c) => c !== cap) : [...prev, cap]
    );
  };

  const addModel = () => {
    if (!newModelId.trim()) return;
    setModels((prev) => [
      ...prev,
      { id: newModelId.trim(), label: newModelLabel.trim() || newModelId.trim(), type: newModelType },
    ]);
    setNewModelId("");
    setNewModelLabel("");
  };

  const removeModel = (id: string) => {
    setModels((prev) => prev.filter((m) => m.id !== id));
  };

  const toggleDefault = (id: string) => {
    setModels((prev) =>
      prev.map((m) => ({
        ...m,
        isDefault: m.id === id ? !m.isDefault : m.isDefault,
      }))
    );
  };

  const handleSubmit = () => {
    if (!name.trim() || !baseUrl.trim()) return;
    let headers: Record<string, string> | null = null;
    if (headersText.trim()) {
      try {
        const parsed: unknown = JSON.parse(headersText);
        if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
          throw new Error("请求头必须是 JSON 对象");
        }
        headers = Object.fromEntries(
          Object.entries(parsed).map(([key, value]) => [key, String(value)]),
        );
      } catch (error) {
        setFormError(error instanceof Error ? error.message : "请求头 JSON 格式不正确");
        return;
      }
    }
    setFormError("");
    const data: any = {
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      protocol,
      capabilities,
      models,
      headers,
      notes: notes.trim() || null,
    };
    if (apiKey) data.apiKey = apiKey;
    else if (!initial) return;
    onSave(data);
  };

  return (
    <div className="space-y-4 rounded-2xl border border-cyan-100/15 bg-white/[0.055] p-5 shadow-[0_18px_58px_rgba(0,0,0,0.24)] backdrop-blur-2xl">
      <div className="grid grid-cols-3 gap-4">
        <div>
          <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
            名称
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="如：Model 平台"
            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
            API Base URL
          </label>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="https://api.example.com/v1"
            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-white font-mono placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
            接口协议
          </label>
          <select
            value={protocol}
            onChange={(e) => setProtocol(e.target.value as ProviderProtocol)}
            className="w-full rounded-lg border border-white/[0.08] bg-[#141420] px-3 py-2 text-sm text-slate-300 outline-none focus:border-indigo-500/40"
          >
            <option value="openai">OpenAI 兼容</option>
            <option value="modai">聚合媒体接口</option>
          </select>
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
          API Key {initial && <span className="text-slate-600 normal-case">(留空保持不变)</span>}
        </label>
        <div className="relative">
          <input
            type={showKey ? "text" : "password"}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={initial ? "••••••••" : "sk-..."}
            className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 pr-10 text-sm text-white font-mono placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-white transition-colors"
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div>
        <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
          自定义请求头 <span className="text-slate-600 normal-case">(可选 JSON)</span>
        </label>
        <textarea
          value={headersText}
          onChange={(e) => setHeadersText(e.target.value)}
          placeholder={'{\n  "X-Project-Id": "local"\n}'}
          rows={3}
          className="w-full resize-y rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-xs text-white font-mono placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
        />
        {formError && <p className="mt-1.5 text-xs text-red-400">{formError}</p>}
      </div>

      {/* Capabilities */}
      <div>
        <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
          能力类型
        </label>
        <div className="flex flex-wrap gap-2">
          {ALL_TYPES.map((cap) => {
            const active = capabilities.includes(cap);
            const Icon = TYPE_ICONS[cap];
            return (
              <button
                key={cap}
                type="button"
                onClick={() => toggleCap(cap)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors ${active ? TYPE_COLORS[cap] : "border-white/[0.08] text-slate-600 hover:border-white/[0.15]"}`}
              >
                <Icon className="h-3.5 w-3.5" />
                {TYPE_LABELS[cap]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Models */}
      <div>
        <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
          模型列表
        </label>
        {models.length > 0 && (
          <div className="space-y-1 mb-3">
            {models.map((m) => {
              const Icon = TYPE_ICONS[m.type];
              return (
                <div key={m.id} className="flex items-center gap-2 rounded-lg bg-white/[0.02] px-3 py-1.5">
                  <Icon className={`h-3 w-3 ${TYPE_COLORS[m.type]?.split(" ")[0] || "text-slate-400"}`} />
                  <code className="text-xs text-slate-300 font-mono">{m.id}</code>
                  <span className="text-[11px] text-slate-500">{m.label}</span>
                  <button
                    type="button"
                    onClick={() => toggleDefault(m.id)}
                    className={`ml-auto text-[10px] rounded px-1.5 py-0.5 transition-colors ${m.isDefault ? "bg-indigo-500/20 text-indigo-400 border border-indigo-500/30" : "text-slate-600 hover:text-slate-400"}`}
                  >
                    {m.isDefault ? "默认" : "设为默认"}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeModel(m.id)}
                    className="text-slate-600 hover:text-red-400 transition-colors"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="text"
            value={newModelId}
            onChange={(e) => setNewModelId(e.target.value)}
            placeholder="模型 ID (如 gpt-image-2)"
            className="flex-1 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs text-white font-mono placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
            onKeyDown={(e) => e.key === "Enter" && addModel()}
          />
          <input
            type="text"
            value={newModelLabel}
            onChange={(e) => setNewModelLabel(e.target.value)}
            placeholder="显示名称"
            className="w-32 rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
            onKeyDown={(e) => e.key === "Enter" && addModel()}
          />
          <select
            value={newModelType}
            onChange={(e) => setNewModelType(e.target.value as ProviderType)}
            className="w-20 rounded-lg border border-white/[0.08] bg-[#141420] px-2 py-1.5 text-xs text-slate-300 outline-none focus:border-indigo-500/40"
          >
            {ALL_TYPES.map((t) => (
              <option key={t} value={t}>{TYPE_LABELS[t]}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={addModel}
            disabled={!newModelId.trim()}
            className="flex items-center justify-center rounded-lg border border-white/[0.08] px-3 py-1.5 text-xs text-slate-400 transition-colors hover:border-indigo-500/30 hover:text-indigo-400 disabled:opacity-40"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Notes */}
      <div>
        <label className="block text-[11px] font-medium text-slate-500 uppercase tracking-wider mb-1.5">
          备注 <span className="text-slate-600 normal-case">(可选)</span>
        </label>
        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="如：主力图片生成平台"
          className="w-full rounded-lg border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-slate-600 outline-none focus:border-indigo-500/40 transition-colors"
        />
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-2 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-white/[0.08] px-4 py-2 text-sm text-slate-400 transition-colors hover:border-white/[0.15] hover:text-white"
        >
          取消
        </button>
        <button
          type="button"
          onClick={handleSubmit}
          disabled={saving || !name.trim() || !baseUrl.trim()}
          className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {initial ? "保存修改" : "创建"}
        </button>
      </div>
    </div>
  );
}
