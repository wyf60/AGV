"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { PanelLeftClose, Send, RotateCw, Loader2, ShieldCheck, ShieldAlert, Check, X } from "lucide-react";
import {
  connectSocket,
  subscribeToProject,
  type AIChatEvent,
  type AIChatDeltaEvent,
} from "@/lib/socket";
import { useAuth } from "@/contexts/AuthContext";
import { api } from "@/lib/api";
import type { Project, AgentAction } from "@/types/project";

interface AIChatPanelProps {
  project: Project;
  onToggle: () => void;
  stage?: string;
}

interface ChatMessage {
  id: string;
  role: string;
  name: string;
  content: string;
  timestamp: string;
  pendingActions?: AgentAction[];
}

const ROLE_COLORS: Record<string, string> = {
  "美术": "border-violet-200/18 bg-violet-200/10 text-violet-100/82",
  "导演": "border-cyan-200/18 bg-cyan-200/10 text-cyan-100/82",
  "编剧": "border-amber-200/18 bg-amber-200/10 text-amber-100/82",
  "user": "border-indigo-200/18 bg-indigo-200/10 text-indigo-100/82",
  "system": "border-white/10 bg-white/[0.06] text-white/65",
};

const ROLE_AVATARS: Record<string, string> = {
  "美术": "bg-violet-500",
  "导演": "bg-blue-500",
  "编剧": "bg-amber-500",
  "user": "bg-indigo-500",
  "system": "bg-gray-500",
};

function buildHistoryMessages(project: Project): ChatMessage[] {
  const msgs: ChatMessage[] = [];
  const ts = project.updatedAt || new Date().toISOString();

  if (project.episodes.length > 0) {
    msgs.push({
      id: "h-1",
      role: "编剧",
      name: "编剧老赵",
      content: `剧本创作完成（${project.episodes.length}集），开始为您深度解读...`,
      timestamp: ts,
    });
  }

  if (project.characters.length > 0) {
    const names = project.characters.map((c) => c.name).join("、");
    msgs.push({
      id: "h-2",
      role: "美术",
      name: "视觉总监陈墨",
      content: `开始角色提取、场景识别、道具提取`,
      timestamp: ts,
    });
    msgs.push({
      id: "h-3",
      role: "导演",
      name: "导演James",
      content: `角色提取完成，共发现 ${project.characters.length} 个角色：${names}`,
      timestamp: ts,
    });
  }

  if (project.scenes.length > 0) {
    const names = project.scenes.map((s) => s.name).join("、");
    msgs.push({
      id: "h-4",
      role: "导演",
      name: "导演James",
      content: `场景识别完成，共发现 ${project.scenes.length} 个场景：${names}`,
      timestamp: ts,
    });
  }

  if (project.props.length > 0) {
    const names = project.props.map((p) => p.name).join("、");
    msgs.push({
      id: "h-5",
      role: "导演",
      name: "导演James",
      content: `道具提取完成，共发现 ${project.props.length} 个道具：${names}`,
      timestamp: ts,
    });
  }

  if (project.characters.length > 0 && project.scenes.length > 0) {
    msgs.push({
      id: "h-6",
      role: "美术",
      name: "视觉总监陈墨",
      content: `这个本子非常有意思，角色的视觉设计我已经有了构想。我会从整体风格一致性出发，规划好角色比例、场景氛围和色彩脚本。`,
      timestamp: ts,
    });
  }

  return msgs;
}

export function AIChatPanel({ project, onToggle, stage }: AIChatPanelProps) {
  const params = useParams();
  const projectId = params.id as string;
  const { isAuthenticated } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [restarting, setRestarting] = useState(false);
  const [inputText, setInputText] = useState("");
  const [sending, setSending] = useState(false);
  const [revisingMsgId, setRevisingMsgId] = useState<string | null>(null);
  const [confirmingScript, setConfirmingScript] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    async function loadHistory() {
      try {
        const history = await api.getChatHistory(projectId);
        if (cancelled) return;
        if (history && history.length > 0) {
          const msgs: ChatMessage[] = history.map((h: any) => ({
            id: h.id,
            role: h.role,
            name: h.name,
            content: h.content,
            timestamp: h.createdAt,
          }));
          setMessages(msgs);
          initializedRef.current = true;
          return;
        }
      } catch (err) {
        console.warn('加载聊天历史失败:', err);
      }

      if (cancelled) return;
      const hasData = project.characters.length > 0 || project.episodes.length > 0;
      if (hasData && !initializedRef.current) {
        setMessages(buildHistoryMessages(project));
        initializedRef.current = true;
      }
    }

    loadHistory();
    return () => { cancelled = true; };
  }, [projectId]);

  useEffect(() => {
    if (!isAuthenticated || !projectId) return;

    let sock: ReturnType<typeof connectSocket> | null = null;
    try {
      sock = connectSocket();
    } catch {
      return;
    }

    subscribeToProject(projectId);

    const handler = (data: AIChatEvent) => {
      if (data.projectId !== projectId) return;
      initializedRef.current = true;
      if (data.content?.includes('剧本已修改完成') || data.content?.includes('修改剧本时出了点问题')) {
        setRevisingMsgId(null);
      }
      if (data.content?.includes('分析完成') || data.content?.includes('下一步')) {
        setConfirmingScript(false);
      }
      setMessages((prev) => {
        const existing = prev.find((m) => m.id.startsWith('stream-') && m.role === data.role && m.name === data.name);
        if (existing) {
          return prev.map((m) => m.id === existing.id ? { ...m, content: data.content, id: `${data.timestamp}-${Math.random().toString(36).slice(2, 8)}` } : m);
        }
        return [
          ...prev,
          {
            id: `${data.timestamp}-${Math.random().toString(36).slice(2, 8)}`,
            role: data.role,
            name: data.name,
            content: data.content,
            timestamp: data.timestamp,
          },
        ];
      });
    };

    const deltaHandler = (data: AIChatDeltaEvent) => {
      console.log('[AIChatPanel] delta:', data.name, data.delta?.slice(0, 20), 'done:', data.done);
      if (data.projectId !== projectId) return;
      initializedRef.current = true;
      const streamId = `stream-${data.messageId}`;

      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === streamId);
        if (idx >= 0) {
          const updated = [...prev];
          const fullContent = updated[idx].content + data.delta;
          updated[idx] = {
            ...updated[idx],
            content: fullContent,
          };
          if (data.done) {
            updated[idx] = { ...updated[idx], id: `done-${data.messageId}` };
            if (fullContent.includes('剧本已修改完成') || fullContent.includes('修改剧本时出了点问题')) {
              setRevisingMsgId(null);
            }
            if (fullContent.includes('分析完成') || fullContent.includes('下一步')) {
              setConfirmingScript(false);
            }
          }
          return updated;
        }
        return [
          ...prev,
          {
            id: streamId,
            role: data.role,
            name: data.name,
            content: data.delta,
            timestamp: new Date().toISOString(),
          },
        ];
      });
    };

    sock.on('ai:chat', handler);
    sock.on('ai:chat:delta', deltaHandler);

    return () => {
      sock?.off('ai:chat', handler);
      sock?.off('ai:chat:delta', deltaHandler);
    };
  }, [isAuthenticated, projectId]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const isEmpty = messages.length === 0;
  const hasProjectData = project.characters.length > 0 || project.episodes.length > 0;

  return (
    <div className="agv-glass-panel flex h-full flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <span className="text-sm font-medium text-white/78">AI 创作协助</span>
        <button onClick={onToggle} className="text-white/38 transition-colors hover:text-white/72">
          <PanelLeftClose className="h-4 w-4" />
        </button>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-4">
        {isEmpty && !hasProjectData && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-white/42">
            <p>AI 正在准备中...</p>
            <p className="text-xs text-white/30">创作过程中会实时显示进展</p>
            <button
              disabled={restarting}
              onClick={async () => {
                setRestarting(true);
                try {
                  await api.startPipeline(projectId);
                } catch {}
                setTimeout(() => setRestarting(false), 3000);
              }}
              className="mt-2 flex items-center gap-1.5 rounded-full border border-cyan-100/20 bg-cyan-100/[0.08] px-3 py-1.5 text-xs text-cyan-50/78 transition-colors hover:bg-cyan-100/[0.13] disabled:opacity-50"
            >
              <RotateCw className={cn("h-3 w-3", restarting && "animate-spin")} />
              {restarting ? "启动中..." : "重新启动 AI 创作"}
            </button>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.id} className="flex gap-3 animate-in fade-in slide-in-from-bottom-2 duration-300">
            <div
              className={cn(
                "h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-white text-xs font-medium",
                ROLE_AVATARS[msg.role] || "bg-gray-500"
              )}
            >
              {msg.name.charAt(0)}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-medium text-white/82">{msg.name}</span>
                <span className={cn("rounded-full border px-1.5 py-0.5 text-[10px]", ROLE_COLORS[msg.role] || "border-white/10 bg-white/[0.06] text-white/65")}>
                  {msg.role}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/52">
                {msg.content}
                {msg.id.startsWith('stream-') && (
                  <span className="inline-block w-1.5 h-4 bg-indigo-500 ml-0.5 animate-pulse align-text-bottom rounded-sm" />
                )}
              </p>
              {msg.content?.includes('需要我现在修改剧本吗') && !msg.id.startsWith('stream-') && (
                revisingMsgId === msg.id ? (
                  <div className="mt-2 flex items-center gap-2 text-xs text-indigo-600">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    老赵正在修改剧本……
                  </div>
                ) : revisingMsgId ? null : (
                  <button
                    onClick={async () => {
                      setRevisingMsgId(msg.id);
                      try {
                        await api.confirmRevision(projectId);
                      } catch (err) {
                        console.error('确认修改失败:', err);
                        setRevisingMsgId(null);
                      }
                    }}
                    className="mt-2 px-4 py-1.5 bg-indigo-600 text-white text-xs font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
                  >
                    ✓ 确认修改
                  </button>
                )
              )}
              {msg.content?.includes('确认剧本') && !msg.content?.includes('需要我现在修改剧本吗') && !msg.id.startsWith('stream-') && !confirmingScript && project.characters.length === 0 && (
                <button
                  onClick={async () => {
                    setConfirmingScript(true);
                    try {
                      await api.confirmScript(projectId);
                    } catch (err) {
                      console.error('确认剧本失败:', err);
                      setConfirmingScript(false);
                    }
                  }}
                  className="mt-2 px-4 py-1.5 bg-green-600 text-white text-xs font-medium rounded-lg hover:bg-green-700 transition-colors shadow-sm"
                >
                  ✓ 确认剧本，开始解析
                </button>
              )}
              {confirmingScript && msg.content?.includes('确认剧本') && !msg.content?.includes('需要我现在修改剧本吗') && !msg.id.startsWith('stream-') && (
                <div className="mt-2 flex items-center gap-2 text-xs text-green-600">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  正在进行结构化分析……
                </div>
              )}
              {msg.pendingActions && msg.pendingActions.length > 0 && (
                <div className="mt-3 space-y-2">
                  {msg.pendingActions.map((action) => (
                    <ActionCard
                      key={action.id}
                      action={action}
                      onApprove={async () => {
                        try {
                          await api.approveAction(projectId, action.id);
                          setMessages(prev => prev.map(m => {
                            if (m.id !== msg.id || !m.pendingActions) return m;
                            return { ...m, pendingActions: m.pendingActions.map(a => a.id === action.id ? { ...a, status: 'executed' as const } : a) };
                          }));
                        } catch (err) {
                          console.error('批准操作失败:', err);
                        }
                      }}
                      onReject={async () => {
                        try {
                          await api.rejectAction(projectId, action.id);
                          setMessages(prev => prev.map(m => {
                            if (m.id !== msg.id || !m.pendingActions) return m;
                            return { ...m, pendingActions: m.pendingActions.map(a => a.id === action.id ? { ...a, status: 'rejected' as const } : a) };
                          }));
                        } catch (err) {
                          console.error('拒绝操作失败:', err);
                        }
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-white/10 bg-black/10 p-3">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!inputText.trim() || sending) return;
            const text = inputText.trim();
            setInputText("");
            setSending(true);
            try {
              await api.sendChatMessage(projectId, text, stage);
            } catch {
              setMessages((prev) => [
                ...prev,
                {
                  id: `err-${Date.now()}`,
                  role: "system",
                  name: "系统",
                  content: "发送失败，请重试",
                  timestamp: new Date().toISOString(),
                },
              ]);
            } finally {
              setSending(false);
            }
          }}
          className="flex items-end gap-2"
        >
          <textarea
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder="输入修改意见..."
            disabled={sending}
            rows={4}
            className="min-h-[88px] flex-1 resize-none overflow-y-auto rounded-xl border border-white/10 bg-white/[0.055] px-3 py-2 text-sm text-white/82 outline-none placeholder:text-white/30 focus:border-cyan-100/30 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || sending}
            className="rounded-full border border-cyan-100/24 bg-cyan-100/[0.12] px-3 py-2 text-sm text-cyan-50 shadow-[0_0_24px_rgba(103,232,249,0.1)] transition-colors hover:bg-cyan-100/[0.18] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

function ActionCard({
  action,
  onApprove,
  onReject,
}: {
  action: AgentAction;
  onApprove: () => void;
  onReject: () => void;
}) {
  const [processing, setProcessing] = useState(false);
  const isHigh = action.riskLevel === "high";
  const isPending = action.status === "pending";
  const isExecuted = action.status === "executed";
  const isRejected = action.status === "rejected";

  return (
    <div className={cn(
      "rounded-lg border p-3 text-xs transition-all",
      isPending && isHigh && "border-amber-300 bg-amber-50",
      isPending && !isHigh && "border-blue-200 bg-blue-50",
      isExecuted && "border-green-200 bg-green-50 opacity-70",
      isRejected && "border-gray-200 bg-gray-50 opacity-70",
    )}>
      <div className="flex items-start gap-2">
        {isHigh ? (
          <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
        ) : (
          <ShieldCheck className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-gray-800">{action.toolName}</span>
            {isHigh && <span className="text-[9px] px-1 py-0 rounded bg-amber-200 text-amber-800">高风险</span>}
          </div>
          <p className="mt-1 text-gray-600 leading-relaxed">{action.description}</p>
          {action.parameters && Object.keys(action.parameters).length > 0 && (
            <div className="mt-1.5 rounded bg-white/60 px-2 py-1 text-[10px] text-gray-500 font-mono">
              {Object.entries(action.parameters).map(([k, v]) => (
                <div key={k}>{k}: {typeof v === 'string' ? v : JSON.stringify(v)}</div>
              ))}
            </div>
          )}
        </div>
      </div>
      {isPending && (
        <div className="flex items-center gap-2 mt-2.5 pt-2 border-t border-gray-200/60">
          <button
            onClick={async () => {
              setProcessing(true);
              await onApprove();
              setProcessing(false);
            }}
            disabled={processing}
            className="flex items-center gap-1 rounded-md bg-green-600 px-2.5 py-1 text-white hover:bg-green-700 disabled:opacity-50 transition-colors"
          >
            {processing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
            批准执行
          </button>
          <button
            onClick={async () => {
              setProcessing(true);
              await onReject();
              setProcessing(false);
            }}
            disabled={processing}
            className="flex items-center gap-1 rounded-md border border-gray-300 px-2.5 py-1 text-gray-600 hover:bg-gray-100 disabled:opacity-50 transition-colors"
          >
            <X className="h-3 w-3" />
            拒绝
          </button>
        </div>
      )}
      {isExecuted && (
        <div className="mt-2 flex items-center gap-1 text-green-600">
          <Check className="h-3 w-3" />
          <span>已执行</span>
        </div>
      )}
      {isRejected && (
        <div className="mt-2 flex items-center gap-1 text-gray-500">
          <X className="h-3 w-3" />
          <span>已拒绝</span>
        </div>
      )}
    </div>
  );
}
