"use client";

import { useCallback, useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useDropzone } from "react-dropzone";
import { Upload, FileText, Loader2, Palette, ChevronDown, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { VisualStylePicker, PRESET_STYLES, type VisualStyle } from "./VisualStylePicker";
import { DirectorReadoutButton } from "./DirectorReadout";
import { ModelSelector } from "@/components/project/ModelSelector";
import { extractTextFromFile } from "@/lib/file-parser";
import { useDraft } from "@/hooks/useDraft";

const RATIO_OPTIONS = [
  { id: "9:16", name: "9:16 竖屏" },
  { id: "16:9", name: "16:9 横屏" },
];

interface UploadDraft {
  scriptText: string;
  fileName: string;
  styleId: string;
  ratioId: string;
  episodes: number;
}

const UPLOAD_DRAFT_DEFAULT: UploadDraft = {
  scriptText: "",
  fileName: "",
  styleId: PRESET_STYLES[3].id,
  ratioId: RATIO_OPTIONS[0].id,
  episodes: 1,
};

function estimateDuration(charCount: number, episodes: number, ratio: string): string {
  const charsPerMin = ratio === '9:16' ? 250 : 170;
  const totalMin = charCount / charsPerMin;
  const perEp = episodes > 0 ? totalMin / episodes : totalMin;
  if (totalMin < 1) return `预估总时长 ${Math.round(totalMin * 60)}秒`;
  if (episodes <= 1) return `预估总时长 ${totalMin.toFixed(1)}分钟`;
  return `预估总时长 ${totalMin.toFixed(1)}分钟（单集约${perEp.toFixed(1)}分钟）`;
}

export function ScriptUploadTab() {
  const router = useRouter();
  const [draft, setDraft, clearDraft, hasDraft] = useDraft<UploadDraft>("upload", UPLOAD_DRAFT_DEFAULT);

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const scriptText = draft.scriptText;
  const setScriptText = useCallback((text: string) => setDraft((d) => ({ ...d, scriptText: text })), [setDraft]);

  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const [selectedStyle, setSelectedStyleRaw] = useState<VisualStyle>(PRESET_STYLES[3]);
  const setSelectedStyle = useCallback((s: VisualStyle) => {
    setSelectedStyleRaw(s);
    setDraft((d) => ({ ...d, styleId: s.id }));
  }, [setDraft]);

  const [selectedRatio, setSelectedRatioRaw] = useState(RATIO_OPTIONS[0]);
  const setSelectedRatio = useCallback((r: { id: string; name: string }) => {
    setSelectedRatioRaw(r);
    setDraft((d) => ({ ...d, ratioId: r.id }));
  }, [setDraft]);

  const [episodes, setEpisodesRaw] = useState(UPLOAD_DRAFT_DEFAULT.episodes);
  const setEpisodes = useCallback((n: number) => {
    setEpisodesRaw(n);
    setDraft((d) => ({ ...d, episodes: n }));
  }, [setDraft]);

  useEffect(() => {
    if (hasDraft) {
      setSelectedStyleRaw(PRESET_STYLES.find((s) => s.id === draft.styleId) || PRESET_STYLES[3]);
      setSelectedRatioRaw(RATIO_OPTIONS.find((r) => r.id === draft.ratioId) || RATIO_OPTIONS[0]);
      setEpisodesRaw(draft.episodes);
    }
  }, [hasDraft]);

  const [showStylePicker, setShowStylePicker] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [showDraftHint, setShowDraftHint] = useState(false);

  useEffect(() => {
    if (hasDraft && !!draft.scriptText) {
      setShowDraftHint(true);
    }
  }, [hasDraft, draft.scriptText]);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length > 0) {
      const file = acceptedFiles[0];
      setUploadedFile(file);
      setError("");
      setShowDraftHint(false);
      setParsing(true);

      try {
        const text = await extractTextFromFile(file);
        setScriptText(text || "");
        setDraft((d) => ({ ...d, fileName: file.name }));
        if (!text?.trim()) {
          setError("文件内容为空，请检查文件格式是否正确");
        }
      } catch (err: any) {
        setError(err.message || "文件解析失败");
        setScriptText("");
      } finally {
        setParsing(false);
      }
    }
  }, [setScriptText, setDraft]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      "text/plain": [".txt"],
      "application/pdf": [".pdf"],
      "application/msword": [".doc"],
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
      "text/markdown": [".md"],
    },
    maxSize: 10 * 1024 * 1024,
    multiple: false,
  });

  async function handleParse(enhance = false) {
    if (!scriptText) return;

    setCreating(true);
    setError("");

    try {
      const rawName = uploadedFile?.name || draft.fileName || "未命名剧本";
      const projectName = rawName.replace(/\.[^.]+$/, "").slice(0, 30);

      const project = await api.createProject({
        name: projectName,
        visualStyle: selectedStyle.id,
        aspectRatio: selectedRatio.id,
        episodeDuration: "auto",
        episodeCount: episodes,
        userPrompt: scriptText.slice(0, 500),
      });

      await api.updateProject(project.id, {
        originalScript: scriptText,
      });

      await api.startPipeline(project.id, enhance ? { enhance: true } : undefined);
      clearDraft();
      router.push(`/project/${project.id}`);
    } catch (err: any) {
      setError(err.message || "创建失败，请重试");
    } finally {
      setCreating(false);
    }
  }

  const restoredFileName = !uploadedFile && draft.fileName && draft.scriptText ? draft.fileName : "";

  return (
    <div className="flex flex-col text-left">
      {showDraftHint && (
        <div className="mb-3 flex items-center justify-between rounded-2xl border border-cyan-200/15 bg-cyan-200/10 px-3 py-2">
          <p className="text-xs text-cyan-100/80">
            已自动恢复上次未完成的内容{restoredFileName ? `（${restoredFileName}）` : ""}
          </p>
          <button
            onClick={() => { clearDraft(); setShowDraftHint(false); setUploadedFile(null); }}
            className="flex items-center gap-1 text-xs text-cyan-100/55 transition-colors hover:text-white"
          >
            <X className="h-3 w-3" />
            清除草稿
          </button>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-white/32">
          上传已有剧本，自动解析角色、场景与分镜线索。
        </p>
        <ModelSelector variant="glass" />
      </div>

      <div
        {...getRootProps()}
        className={cn(
          "w-full cursor-pointer rounded-[1.35rem] border border-dashed p-6 text-center transition-all duration-200",
          isDragActive
            ? "border-cyan-100/32 bg-cyan-100/[0.075]"
            : "border-white/[0.09] bg-black/18 hover:border-cyan-100/22 hover:bg-white/[0.075]"
        )}
      >
        <input {...getInputProps()} />
        {uploadedFile || restoredFileName ? (
          <div className="flex flex-col items-center gap-2">
            {parsing ? (
              <>
                <Loader2 className="h-10 w-10 animate-spin text-cyan-100/78" />
                <p className="font-medium text-cyan-100/78">正在解析文件内容...</p>
              </>
            ) : (
              <>
                <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.065] shadow-sm">
                  <FileText className="h-5 w-5 text-white/62" />
                </div>
                <p className="font-medium text-white/74">{uploadedFile?.name || restoredFileName}</p>
                <p className="text-sm text-white/38">
                  {uploadedFile ? `${(uploadedFile.size / 1024).toFixed(1)} KB · ` : ""}
                  {scriptText ? `${scriptText.length} 字` : ""} · 点击重新选择
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.065] shadow-sm">
              <Upload className="h-5 w-5 text-white/52" />
            </div>
            <p className="text-sm font-medium text-white/68">
              {isDragActive ? "释放文件到此处" : "拖拽文件到此处，或点击上传"}
            </p>
            <p className="text-xs text-white/32">
              支持 .txt、.docx、.pdf、.md、.doc 格式，最大 10MB，剧本不超过10w字符
            </p>
          </div>
        )}
      </div>

      {error && (
        <p className="mt-3 w-full rounded-lg border border-red-300/20 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      )}

      {(uploadedFile || restoredFileName) && (
        <>
          {/* 参数选择行 */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowStylePicker(true)}
              className="flex h-9 items-center gap-2 rounded-full border border-white/[0.09] bg-black/18 px-3 text-xs font-medium text-white/58 backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/78"
            >
              <Palette className="h-3.5 w-3.5" />
              {selectedStyle.preview ? (
                <img
                  src={selectedStyle.preview}
                  alt={selectedStyle.name}
                  className="h-5 w-5 rounded object-cover"
                />
              ) : (
                <div className={cn("h-4 w-4 rounded bg-gradient-to-br", selectedStyle.color)} />
              )}
              <span>{selectedStyle.name}</span>
              <ChevronDown className="h-3 w-3" />
            </button>

            <DropdownPill options={RATIO_OPTIONS} value={selectedRatio} onChange={setSelectedRatio} />

            <div className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.09] bg-black/18 px-3 text-xs font-medium text-white/58 backdrop-blur-xl">
              <span>集数</span>
              <input
                type="number"
                value={episodes}
                onChange={(e) => setEpisodes(Math.max(1, Math.min(100, Number(e.target.value))))}
                min={1}
                max={100}
                className="w-9 border-none bg-transparent text-center text-xs font-semibold text-white/76 outline-none"
              />
            </div>

            {scriptText && (
              <span className="rounded-full border border-white/[0.09] bg-black/18 px-3 py-2 text-xs text-white/38 backdrop-blur-xl">
                {estimateDuration(scriptText.length, episodes, selectedRatio.id)}
              </span>
            )}

            <div className="ml-auto flex items-center gap-2">
              <DirectorReadoutButton getInput={() => scriptText} />

              <button
                onClick={() => handleParse(false)}
                disabled={creating}
                className="flex h-10 items-center gap-2 rounded-full border border-white/[0.09] bg-black/18 px-4 text-sm font-medium text-white/62 backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/82 disabled:opacity-60"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>创建中...</span>
                  </>
                ) : (
                  <span>开始解析剧本</span>
                )}
              </button>

              <button
                onClick={() => handleParse(true)}
                disabled={creating}
                title="按影视剧本规范补充环境描写、情绪标注、镜头语言和音效提示"
                className="flex h-10 items-center gap-2 rounded-full border border-cyan-100/20 bg-cyan-100/[0.105] px-5 text-sm font-medium text-white/82 shadow-[0_0_22px_rgba(103,232,249,0.10),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl transition-all hover:-translate-y-0.5 hover:bg-cyan-100/16 hover:text-white disabled:bg-white/[0.065] disabled:text-white/32 disabled:opacity-60"
              >
                {creating ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>创建中...</span>
                  </>
                ) : (
                  <span>专业增强解析</span>
                )}
              </button>
            </div>
          </div>
        </>
      )}

      {showStylePicker && (
        <VisualStylePicker
          selected={selectedStyle}
          onSelect={(style) => {
            setSelectedStyle(style);
            setShowStylePicker(false);
          }}
          onClose={() => setShowStylePicker(false)}
        />
      )}
    </div>
  );
}

function DropdownPill({
  options,
  value,
  onChange,
}: {
  options: { id: string; name: string }[];
  value: { id: string; name: string };
  onChange: (opt: { id: string; name: string }) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.09] bg-black/18 px-3 text-xs font-medium text-white/58 backdrop-blur-xl transition-all hover:border-cyan-100/22 hover:bg-white/[0.075] hover:text-white/78"
      >
        <span>{value.name}</span>
        <ChevronDown className={cn("h-3 w-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-20 mt-2 min-w-[132px] rounded-xl border border-white/10 bg-[#111418]/95 py-1 shadow-2xl shadow-black/40 backdrop-blur-xl">
          {options.map((opt) => (
            <button
              key={opt.id}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              className={cn(
                "w-full px-4 py-2 text-left text-sm text-white/58 transition-colors hover:bg-white/[0.07] hover:text-white/78",
                value.id === opt.id && "bg-cyan-200/8 text-cyan-100/78 font-medium"
              )}
            >
              {opt.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
