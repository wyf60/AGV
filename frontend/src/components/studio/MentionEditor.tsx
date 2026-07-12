"use client";

import {
  forwardRef,
  useImperativeHandle,
  useRef,
  useCallback,
  useEffect,
} from "react";

// Keys handled by the mention popover; they don't change the query text, so we
// must not re-detect (which would reset the highlighted item) on their keyup.
const MENTION_NAV_KEYS = new Set(["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"]);

export interface MentionRefInfo {
  url: string;
  type: "image" | "video";
  label: string;
}

export type MentionNavAction = "up" | "down" | "enter" | "escape";

export interface MentionEditorHandle {
  focus: () => void;
  /** Insert a mention chip for a stable ref key at the current caret. */
  insertMention: (key: string, info?: MentionRefInfo) => void;
  /** Replace the active "@query" with a mention chip (inline @ flow). */
  commitMention: (key: string, info?: MentionRefInfo) => void;
}

interface MentionEditorProps {
  value: string;
  /** Map of stable ref key -> { url, type, label } for chip rendering. */
  refMap: Record<string, MentionRefInfo>;
  onChange: (value: string) => void;
  /** Fired while an inline @mention is active; carries the current query text. */
  onMentionQuery: (query: string) => void;
  onMentionClose: () => void;
  /** Keyboard navigation while the mention popover is open. */
  onMentionNav: (action: MentionNavAction) => void;
  onEnterGenerate?: () => void;
  onBlur?: () => void;
  onPasteImages?: (files: File[]) => void;
  placeholder?: string;
  className?: string;
}

// Tokens use guillemets (‹ ›) as delimiters — they never appear in user text or URLs.
const TOKEN_RE = /@‹([^›]+)›/g;
const tokenForKey = (key: string) => `@‹${key}›`;

function createChip(key: string, info?: MentionRefInfo): HTMLElement {
  const chip = document.createElement("span");
  chip.className = "agv-mention-chip";
  chip.dataset.token = tokenForKey(key);
  chip.contentEditable = "false";
  if (info?.type === "image" && info.url) {
    const img = document.createElement("img");
    img.src = info.url;
    img.className = "agv-mention-chip__thumb";
    img.draggable = false;
    chip.appendChild(img);
  } else if (info?.type === "video") {
    const dot = document.createElement("span");
    dot.className = "agv-mention-chip__dot";
    chip.appendChild(dot);
  }
  const text = document.createElement("span");
  if (info) {
    text.textContent = info.label;
  } else {
    chip.classList.add("agv-mention-chip--stale");
    text.textContent = "已删除";
  }
  chip.appendChild(text);
  return chip;
}

function buildContent(root: HTMLElement, value: string, refMap: Record<string, MentionRefInfo>) {
  root.textContent = "";
  let last = 0;
  let m: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((m = TOKEN_RE.exec(value))) {
    const key = m[1];
    const start = m.index;
    if (start > last) root.appendChild(document.createTextNode(value.slice(last, start)));
    root.appendChild(createChip(key, refMap[key]));
    last = start + m[0].length;
  }
  if (last < value.length) root.appendChild(document.createTextNode(value.slice(last)));
}

function serialize(root: HTMLElement): string {
  let out = "";
  root.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.textContent || "";
    } else if (node.nodeName === "BR") {
      out += "\n";
    } else if (node instanceof HTMLElement) {
      if (node.dataset.token) {
        out += node.dataset.token;
      } else if (node.nodeName === "DIV") {
        out += "\n" + serialize(node);
      } else {
        out += serialize(node);
      }
    }
  });
  return out;
}

export const MentionEditor = forwardRef<MentionEditorHandle, MentionEditorProps>(
  function MentionEditor(
    {
      value,
      refMap,
      onChange,
      onMentionQuery,
      onMentionClose,
      onMentionNav,
      onEnterGenerate,
      onBlur,
      onPasteImages,
      placeholder,
      className,
    },
    ref,
  ) {
    const rootRef = useRef<HTMLDivElement>(null);
    const lastEmittedRef = useRef<string>("");
    // Position of the active "@" (text node + index of the @ char).
    const atAnchorRef = useRef<{ node: Node; atOffset: number } | null>(null);
    const mentionActiveRef = useRef(false);

    const refMapRef = useRef(refMap);
    refMapRef.current = refMap;

    const syncEmptyState = useCallback(() => {
      const root = rootRef.current;
      if (!root) return;
      root.dataset.empty = serialize(root).trim().length === 0 ? "true" : "false";
    }, []);

    useEffect(() => {
      if (value === lastEmittedRef.current) return;
      const root = rootRef.current;
      if (!root) return;
      buildContent(root, value, refMapRef.current);
      lastEmittedRef.current = value;
      syncEmptyState();
    }, [value, syncEmptyState]);

    const emit = useCallback(() => {
      const root = rootRef.current;
      if (!root) return;
      const v = serialize(root);
      lastEmittedRef.current = v;
      syncEmptyState();
      onChange(v);
    }, [onChange, syncEmptyState]);

    const placeCaretAfter = useCallback((node: Node) => {
      const sel = window.getSelection();
      if (!sel) return;
      const range = document.createRange();
      range.setStartAfter(node);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }, []);

    const insertChipAtRange = useCallback(
      (range: Range, key: string, info?: MentionRefInfo) => {
        const chip = createChip(key, info ?? refMapRef.current[key]);
        const space = document.createTextNode("\u00a0");
        range.insertNode(space);
        range.insertNode(chip);
        placeCaretAfter(space);
        emit();
      },
      [emit, placeCaretAfter],
    );

    const insertMention = useCallback(
      (key: string, info?: MentionRefInfo) => {
        const root = rootRef.current;
        if (!root) return;
        root.focus();
        const sel = window.getSelection();
        let range: Range;
        if (sel && sel.rangeCount && root.contains(sel.anchorNode)) {
          range = sel.getRangeAt(0);
          range.deleteContents();
        } else {
          range = document.createRange();
          range.selectNodeContents(root);
          range.collapse(false);
        }
        insertChipAtRange(range, key, info);
      },
      [insertChipAtRange],
    );

    const closeMention = useCallback(() => {
      atAnchorRef.current = null;
      mentionActiveRef.current = false;
      onMentionClose();
    }, [onMentionClose]);

    const commitMention = useCallback(
      (key: string, info?: MentionRefInfo) => {
        const root = rootRef.current;
        if (!root) return;
        const anchor = atAnchorRef.current;
        closeMention();
        root.focus();
        if (anchor && root.contains(anchor.node) && anchor.node.nodeType === Node.TEXT_NODE) {
          const text = anchor.node.textContent || "";
          const matched = text.slice(anchor.atOffset).match(/^@[^\s‹›@]*/);
          const end = anchor.atOffset + (matched ? matched[0].length : 1);
          const range = document.createRange();
          range.setStart(anchor.node, anchor.atOffset);
          range.setEnd(anchor.node, Math.min(end, text.length));
          range.deleteContents();
          insertChipAtRange(range, key, info);
        } else {
          insertMention(key, info);
        }
      },
      [closeMention, insertChipAtRange, insertMention],
    );

    useImperativeHandle(
      ref,
      () => ({
        focus: () => rootRef.current?.focus(),
        insertMention,
        commitMention,
      }),
      [insertMention, commitMention],
    );

    const detectMention = useCallback(() => {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) {
        if (mentionActiveRef.current) closeMention();
        return;
      }
      const range = sel.getRangeAt(0);
      const node = range.startContainer;
      if (node.nodeType !== Node.TEXT_NODE) {
        if (mentionActiveRef.current) closeMention();
        return;
      }
      const text = node.textContent || "";
      const offset = range.startOffset;
      const before = text.slice(0, offset);
      const atIdx = before.lastIndexOf("@");
      if (atIdx === -1) {
        if (mentionActiveRef.current) closeMention();
        return;
      }
      const query = before.slice(atIdx + 1);
      // Active only if the run after "@" has no whitespace or another "@".
      if (/[\s‹›@]/.test(query)) {
        if (mentionActiveRef.current) closeMention();
        return;
      }
      atAnchorRef.current = { node, atOffset: atIdx };
      mentionActiveRef.current = true;
      onMentionQuery(query);
    }, [closeMention, onMentionQuery]);

    const handleInput = useCallback(() => {
      emit();
      detectMention();
    }, [emit, detectMention]);

    const handleDrop = useCallback(
      (e: React.DragEvent) => {
        const key = e.dataTransfer.getData("application/agv-ref-mention");
        if (!key) return; // let file drops bubble to the panel
        e.preventDefault();
        e.stopPropagation();
        const root = rootRef.current;
        if (!root) return;
        let range: Range | null = null;
        const doc = document as Document & {
          caretRangeFromPoint?: (x: number, y: number) => Range | null;
          caretPositionFromPoint?: (
            x: number,
            y: number,
          ) => { offsetNode: Node; offset: number } | null;
        };
        if (doc.caretRangeFromPoint) {
          range = doc.caretRangeFromPoint(e.clientX, e.clientY);
        } else if (doc.caretPositionFromPoint) {
          const pos = doc.caretPositionFromPoint(e.clientX, e.clientY);
          if (pos) {
            range = document.createRange();
            range.setStart(pos.offsetNode, pos.offset);
          }
        }
        if (range && root.contains(range.startContainer)) {
          range.collapse(true);
          insertChipAtRange(range, key);
        } else {
          insertMention(key);
        }
      },
      [insertChipAtRange, insertMention],
    );

    const handleDragOver = useCallback((e: React.DragEvent) => {
      if (Array.from(e.dataTransfer.types).includes("application/agv-ref-mention")) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
      }
    }, []);

    const handlePaste = useCallback(
      (e: React.ClipboardEvent) => {
        const items = e.clipboardData?.items;
        const imageFiles: File[] = [];
        if (items) {
          for (const item of Array.from(items)) {
            if (item.type.startsWith("image/")) {
              const f = item.getAsFile();
              if (f) imageFiles.push(f);
            }
          }
        }
        if (imageFiles.length > 0 && onPasteImages) {
          e.preventDefault();
          onPasteImages(imageFiles);
          return;
        }
        e.preventDefault();
        const text = e.clipboardData.getData("text/plain");
        if (text) document.execCommand("insertText", false, text);
      },
      [onPasteImages],
    );

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        // While the mention popover is open, intercept navigation keys.
        if (mentionActiveRef.current) {
          if (e.key === "ArrowDown") { e.preventDefault(); onMentionNav("down"); return; }
          if (e.key === "ArrowUp") { e.preventDefault(); onMentionNav("up"); return; }
          if (e.key === "Enter") { e.preventDefault(); onMentionNav("enter"); return; }
          if (e.key === "Tab") { e.preventDefault(); onMentionNav("enter"); return; }
          if (e.key === "Escape") { e.preventDefault(); onMentionNav("escape"); return; }
        }
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          onEnterGenerate?.();
        }
      },
      [onMentionNav, onEnterGenerate],
    );

    // Re-detect on selection changes (e.g. arrow/click moving the caret out of a
    // mention). Skip the popover navigation keys — they don't change the query
    // text, and re-detecting would reset the highlighted item back to the first.
    const handleKeyUp = useCallback(
      (e: React.KeyboardEvent) => {
        if (!mentionActiveRef.current) return;
        if (MENTION_NAV_KEYS.has(e.key)) return;
        detectMention();
      },
      [detectMention],
    );

    return (
      <div
        ref={rootRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        data-placeholder={placeholder || ""}
        data-empty="true"
        onInput={handleInput}
        onBlur={onBlur}
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        className={className}
      />
    );
  },
);
