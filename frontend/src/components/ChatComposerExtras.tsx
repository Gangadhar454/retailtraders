"use client";

import { useEffect, useRef, useState } from "react";

import {
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_VIDEO_DURATION_SEC,
  readVideoDuration,
} from "@/components/ChatMessageBubble";
import { UserAvatar } from "@/components/UserAvatar";
import type { DirectMessage, GroupMember } from "@/lib/types";

export interface StagedMedia {
  file: File;
  previewUrl: string;
  type: "image" | "video";
  durationSec?: number;
}

export async function stageChatMedia(file: File): Promise<StagedMedia> {
  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");

  if (!isImage && !isVideo) {
    throw new Error("Please select an image or a short video (up to 1 minute).");
  }
  if (isImage && file.size > MAX_IMAGE_BYTES) {
    throw new Error("Image must be 10 MB or smaller.");
  }

  let durationSec: number | undefined;
  if (isVideo) {
    if (file.size > MAX_VIDEO_BYTES) {
      throw new Error("Video must be 50 MB or smaller.");
    }
    durationSec = await readVideoDuration(file);
    if (durationSec > MAX_VIDEO_DURATION_SEC) {
      throw new Error(
        `Video is ${durationSec}s long. Maximum allowed length is 60 seconds (1 minute).`,
      );
    }
  }

  return {
    file,
    previewUrl: URL.createObjectURL(file),
    type: isImage ? "image" : "video",
    durationSec,
  };
}

const EMOJI_CATEGORIES: { label: string; icon: string; emojis: string[] }[] = [
  {
    label: "Smileys",
    icon: "😀",
    emojis: [
      "😀", "😃", "😄", "😁", "😆", "😅", "😂", "🤣",
      "😊", "😇", "🙂", "😉", "😍", "🥰", "🤩", "😘",
      "😋", "😛", "😜", "🤪", "😎", "🤓", "🧐", "🤔",
      "🤨", "😐", "😑", "😶", "😏", "😒", "🙄", "😬",
      "😮", "😯", "😲", "😳", "🥺", "😢", "😭", "😤",
      "😠", "😡", "🤯", "🥳", "😴", "🤝", "🙏", "💪",
    ],
  },
  {
    label: "Trading",
    icon: "📈",
    emojis: [
      "📈", "📉", "📊", "💰", "💵", "💸", "💎", "🚀",
      "🎯", "🔥", "⚡", "🏆", "🥇", "🔔", "📢", "🧠",
      "🐂", "🐻", "🦈", "🐳", "⏳", "⏰", "✅", "❌",
      "⚠️", "💯", "📌", "🔍", "📝", "💼", "🏦", "🪙",
    ],
  },
  {
    label: "Gestures",
    icon: "👍",
    emojis: [
      "👍", "👎", "👏", "🙌", "🫶", "❤️", "🧡", "💛",
      "💚", "💙", "💜", "🖤", "🤍", "💔", "✨", "🎉",
      "🎊", "👌", "✌️", "🤞", "🤟", "🤙", "👋", "🫡",
    ],
  },
];

export function EmojiPickerPopover({
  onSelect,
  align = "left",
}: {
  onSelect: (emoji: string) => void;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [catIndex, setCatIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const activeCategory = EMOJI_CATEGORIES[catIndex] ?? EMOJI_CATEGORIES[0];

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Emojis"
        aria-label="Open emoji picker"
        className={`grid h-9 w-9 place-items-center rounded-xl border transition-colors cursor-pointer ${
          open
            ? "border-brand bg-brand-soft/50 text-brand"
            : "border-line bg-surface-alt text-ink-soft hover:border-brand/40 hover:text-brand"
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M8.5 14.5s1.3 2 3.5 2 3.5-2 3.5-2"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle cx="9" cy="10" r="1" fill="currentColor" />
          <circle cx="15" cy="10" r="1" fill="currentColor" />
        </svg>
      </button>

      {open && (
        <div
          className={`absolute bottom-full mb-2 z-40 w-68 rounded-2xl border border-line-strong bg-surface shadow-2xl overflow-hidden ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <div className="flex items-center gap-1 border-b border-line bg-surface-alt/60 px-2 py-1.5">
            {EMOJI_CATEGORIES.map((cat, idx) => (
              <button
                key={cat.label}
                type="button"
                onClick={() => setCatIndex(idx)}
                className={`flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                  catIndex === idx
                    ? "bg-brand text-white"
                    : "text-ink-soft hover:bg-surface-sunken"
                }`}
              >
                <span>{cat.icon}</span>
                <span>{cat.label}</span>
              </button>
            ))}
          </div>

          <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto p-2">
            {activeCategory.emojis.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => onSelect(em)}
                className="grid h-7.5 w-7.5 place-items-center rounded-lg text-[17px] hover:bg-surface-alt transition-colors cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function MediaPreviewScreen({
  staged,
  caption,
  onCaptionChange,
  onSend,
  onClear,
  sending,
}: {
  staged: StagedMedia;
  caption: string;
  onCaptionChange: (value: string) => void;
  onSend: () => void;
  onClear: () => void;
  sending: boolean;
}) {
  return (
    <div className="absolute inset-0 z-30 flex flex-col bg-surface">
      {/* Top Bar */}
      <div className="flex items-center justify-between border-b border-line bg-surface-alt/70 px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClear}
            disabled={sending}
            aria-label="Cancel media"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-sunken hover:text-foreground cursor-pointer"
          >
            ✕
          </button>
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-semibold text-foreground">
              {staged.file.name}
            </p>
            <p className="text-[10.5px] text-muted">
              {staged.type === "video" && staged.durationSec
                ? `Video · ${staged.durationSec}s`
                : "Photo preview"}
            </p>
          </div>
        </div>
      </div>

      {/* Centered Large Preview */}
      <div className="flex flex-1 items-center justify-center overflow-hidden bg-black/90 p-3">
        {staged.type === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={staged.previewUrl}
            alt="Selected preview"
            className="max-h-full max-w-full rounded-xl object-contain shadow-lg"
          />
        ) : (
          <video
            src={staged.previewUrl}
            controls
            playsInline
            className="max-h-full max-w-full rounded-xl shadow-lg"
          />
        )}
      </div>

      {/* Caption & Send Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSend();
        }}
        className="flex items-center gap-1.5 border-t border-line bg-surface p-2.5"
      >
        <EmojiPickerPopover
          onSelect={(emoji) => onCaptionChange(caption + emoji)}
        />
        <input
          type="text"
          value={caption}
          onChange={(e) => onCaptionChange(e.target.value)}
          placeholder="Add a caption..."
          maxLength={1000}
          autoFocus
          className="flex-1 min-w-0 rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] text-foreground placeholder:text-muted focus:border-brand focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send media"
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white transition-colors hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
        >
          {sending ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          )}
        </button>
      </form>
    </div>
  );
}

export function ReplyBanner({
  replyTo,
  onCancel,
}: {
  replyTo: DirectMessage;
  onCancel: () => void;
}) {
  const snippet =
    replyTo.body ||
    (replyTo.message_type === "image"
      ? "📷 Photo"
      : replyTo.message_type === "video"
        ? "🎬 Video"
        : "");

  return (
    <div className="flex items-center justify-between gap-2 border-t border-line bg-brand-soft/40 px-3.5 py-2">
      <div className="min-w-0 border-l-2 border-brand pl-2.5">
        <p className="truncate text-[11px] font-bold text-brand">
          Replying to {replyTo.sender_name || "message"}
        </p>
        <p className="truncate text-[11.5px] text-muted">{snippet}</p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel reply"
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-sunken hover:text-foreground cursor-pointer"
      >
        &times;
      </button>
    </div>
  );
}

export function EditBanner({
  editingMessage,
  onCancel,
}: {
  editingMessage: DirectMessage;
  onCancel: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line bg-amber-500/10 px-3.5 py-2">
      <div className="min-w-0 border-l-2 border-amber-500 pl-2.5">
        <p className="truncate text-[11px] font-bold text-amber-600 dark:text-amber-400">
          Editing message
        </p>
        <p className="truncate text-[11.5px] text-muted">
          {editingMessage.body}
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel edit"
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-sunken hover:text-foreground cursor-pointer"
      >
        &times;
      </button>
    </div>
  );
}

type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export function ResizeHandles({
  size,
  onResize,
  minW = 340,
  minH = 340,
  mode = "centered",
}: {
  size: { w: number; h: number };
  onResize: (next: { w: number; h: number }) => void;
  minW?: number;
  minH?: number;
  mode?: "centered" | "bottom-right";
}) {
  const dragRef = useRef<{
    dir: ResizeDir;
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  function startDrag(dir: ResizeDir, e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { dir, x: e.clientX, y: e.clientY, w: size.w, h: size.h };
  }

  function onMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const mult = mode === "centered" ? 2 : 1;
    let nextW = d.w;
    let nextH = d.h;

    if (d.dir.includes("e")) nextW = d.w + dx * mult;
    if (d.dir.includes("w")) nextW = d.w - dx * mult;
    if (d.dir.includes("s")) nextH = d.h + dy * mult;
    if (d.dir.includes("n")) nextH = d.h - dy * mult;

    const maxW = typeof window !== "undefined" ? window.innerWidth - 24 : 1400;
    const maxH = typeof window !== "undefined" ? window.innerHeight - 24 : 900;
    onResize({
      w: Math.round(Math.min(maxW, Math.max(minW, nextW))),
      h: Math.round(Math.min(maxH, Math.max(minH, nextH))),
    });
  }

  function endDrag() {
    dragRef.current = null;
  }

  const handles: { dir: ResizeDir; cls: string }[] =
    mode === "bottom-right"
      ? [
          { dir: "n", cls: "top-0 left-3 right-3 h-1.5 cursor-ns-resize" },
          { dir: "w", cls: "top-3 bottom-3 left-0 w-1.5 cursor-ew-resize" },
          { dir: "nw", cls: "top-0 left-0 h-3 w-3 cursor-nwse-resize" },
        ]
      : [
          { dir: "n", cls: "top-0 left-3 right-3 h-1.5 cursor-ns-resize" },
          { dir: "s", cls: "bottom-0 left-3 right-3 h-1.5 cursor-ns-resize" },
          { dir: "e", cls: "top-3 bottom-3 right-0 w-1.5 cursor-ew-resize" },
          { dir: "w", cls: "top-3 bottom-3 left-0 w-1.5 cursor-ew-resize" },
          { dir: "nw", cls: "top-0 left-0 h-3 w-3 cursor-nwse-resize" },
          { dir: "ne", cls: "top-0 right-0 h-3 w-3 cursor-nesw-resize" },
          { dir: "sw", cls: "bottom-0 left-0 h-3 w-3 cursor-nesw-resize" },
          { dir: "se", cls: "bottom-0 right-0 h-3 w-3 cursor-nwse-resize" },
        ];

  return (
    <>
      {handles.map((h) => (
        <div
          key={h.dir}
          onPointerDown={(e) => startDrag(h.dir, e)}
          onPointerMove={onMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className={`absolute z-40 touch-none ${h.cls}`}
        />
      ))}
    </>
  );
}

export function mergeLatestMessages(
  prev: DirectMessage[],
  incoming: DirectMessage[],
): DirectMessage[] {
  if (prev.length === 0) return incoming;
  const incomingMap = new Map(incoming.map((m) => [m.message_id, m]));
  const pendingLocal = prev.filter((m) => Boolean(m.client_status));
  const confirmedPrev = prev.filter((m) => !m.client_status);

  const updated = confirmedPrev.map((m) => incomingMap.get(m.message_id) ?? m);
  const existingIds = new Set(confirmedPrev.map((m) => m.message_id));
  const appended = incoming.filter((m) => !existingIds.has(m.message_id));
  const mergedConfirmed =
    appended.length > 0 ? [...updated, ...appended] : updated;

  mergedConfirmed.sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );

  return pendingLocal.length > 0
    ? [...mergedConfirmed, ...pendingLocal]
    : mergedConfirmed;
}

export function ConnectionStatusBar({
  state,
}: {
  state: "connected" | "connecting" | "reconnecting" | "offline";
}) {
  if (state === "connected") return null;
  const label =
    state === "offline"
      ? "No internet connection · Messages will send when online"
      : state === "reconnecting"
        ? "Reconnecting to chat..."
        : "Connecting...";
  return (
    <div
      className={`flex items-center justify-center gap-1.5 px-3 py-1 text-[11px] font-medium ${
        state === "offline"
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
          : "bg-brand/10 text-brand"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          state === "offline" ? "bg-amber-500" : "bg-brand animate-pulse"
        }`}
      />
      <span>{label}</span>
    </div>
  );
}

export function prependOlderMessages(
  prev: DirectMessage[],
  older: DirectMessage[],
): DirectMessage[] {
  if (older.length === 0) return prev;
  const existingIds = new Set(prev.map((m) => m.message_id));
  const uniqueOlder = older.filter((m) => !existingIds.has(m.message_id));
  return uniqueOlder.length > 0 ? [...uniqueOlder, ...prev] : prev;
}

export function MentionPickerPopover({
  members,
  activeIndex,
  onSelect,
}: {
  members: GroupMember[];
  activeIndex: number;
  onSelect: (username: string) => void;
}) {
  if (members.length === 0) return null;
  return (
    <div className="border-t border-line bg-surface px-2 py-1.5 shadow-lg max-h-44 overflow-y-auto">
      <p className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted">
        Mention member
      </p>
      <div className="space-y-0.5">
        {members.map((m, idx) => (
          <button
            key={m.user.user_id}
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              onSelect(m.user.username);
            }}
            className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer ${
              idx === activeIndex
                ? "bg-brand-soft text-brand"
                : "hover:bg-surface-alt text-foreground"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <UserAvatar user={m.user} className="h-6 w-6 shrink-0" />
              <span className="truncate text-[12px] font-semibold">
                {m.user.display_name}
              </span>
              <span className="truncate text-[11px] text-muted">
                @{m.user.username}
              </span>
            </div>
            {m.role === "admin" && (
              <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
                Admin
              </span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
