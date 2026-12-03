"use client";

import { useState } from "react";

import { mediaApi } from "@/lib/api";
import type { DirectMessage } from "@/lib/types";

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_VIDEO_DURATION_SEC = 60;

export function readVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const dur = Math.ceil(video.duration || 0);
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read video metadata"));
    };
    video.src = url;
  });
}

export async function validateAndUploadChatMedia(file: File): Promise<{
  media_url: string;
  message_type: "image" | "video";
  duration_sec?: number;
}> {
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

  const uploaded = await mediaApi.presignAndUpload(file, durationSec);
  return {
    media_url: uploaded.media_url,
    message_type: uploaded.message_type,
    duration_sec: durationSec,
  };
}

function shortTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function isSameDay(isoA: string, isoB: string): boolean {
  const a = new Date(isoA);
  const b = new Date(isoB);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatDateSeparator(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const msgStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDays = Math.round(
    (todayStart.getTime() - msgStart.getTime()) / 86_400_000,
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays > 1 && diffDays < 7) {
    return d.toLocaleDateString([], { weekday: "long" });
  }
  return d.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function DateSeparatorPill({ iso }: { iso: string }) {
  return (
    <div className="my-1.5 flex justify-center">
      <span className="rounded-lg border border-line/70 bg-surface px-3 py-1 text-[11px] font-semibold text-muted shadow-2xs">
        {formatDateSeparator(iso)}
      </span>
    </div>
  );
}

export function ChatMessageBubble({
  message,
  mine,
  showSender = false,
  compactTop = false,
  replyToMessage = null,
  onReply,
  onEdit,
  showReadReceipt = false,
}: {
  message: DirectMessage;
  mine: boolean;
  showSender?: boolean;
  compactTop?: boolean;
  replyToMessage?: DirectMessage | null;
  onReply?: (m: DirectMessage) => void;
  onEdit?: (m: DirectMessage) => void;
  showReadReceipt?: boolean;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const type = message.message_type || "text";
  const replyPreviewText = replyToMessage
    ? replyToMessage.body?.trim() ||
      (replyToMessage.message_type === "image"
        ? "📷 Photo"
        : replyToMessage.message_type === "video"
          ? "🎬 Video"
          : "Message")
    : "";

  const hasMedia =
    (type === "image" || type === "video") && Boolean(message.media_url);

  const metaNode = (onMedia: boolean) => (
    <span
      className={`inline-flex items-center gap-1 text-[10px] leading-none select-none ${
        onMedia
          ? "rounded-md bg-black/55 px-1.5 py-0.5 text-white/95"
          : mine
            ? "text-white/75"
            : "text-muted"
      }`}
    >
      {message.edited_at && <span className="italic">edited</span>}
      <span>{shortTime(message.created_at)}</span>
      {mine && showReadReceipt && (
        <span
          title={message.is_read ? "Read" : "Sent"}
          className={`font-bold ${
            message.is_read
              ? onMedia || mine
                ? "text-sky-300"
                : "text-sky-500"
              : "opacity-75"
          }`}
        >
          {message.is_read ? "✓✓" : "✓"}
        </span>
      )}
    </span>
  );

  return (
    <div
      className={`group flex flex-col ${mine ? "items-end" : "items-start"} ${
        compactTop ? "-mt-1.5" : ""
      }`}
    >
      <div className={`flex max-w-[85%] items-center gap-1.5 ${mine ? "flex-row-reverse" : "flex-row"}`}>
        <div
          className={`relative overflow-hidden rounded-2xl shadow-2xs ${
            mine
              ? "rounded-br-sm bg-brand text-white"
              : "rounded-bl-sm border border-line bg-surface text-foreground"
          }`}
        >
          {showSender && !mine && message.sender_name && (
            <p className="px-3.5 pt-2 text-[10.5px] font-bold text-brand">
              {message.sender_name}
            </p>
          )}

          {replyToMessage && (
            <div
              className={`mx-2.5 mt-2 rounded-lg border-l-2 px-2.5 py-1.5 text-[11px] ${
                mine
                  ? "border-white/80 bg-black/15 text-white/90"
                  : "border-brand bg-surface-muted/80 text-foreground"
              }`}
            >
              <p className={`font-bold text-[10px] ${mine ? "text-white" : "text-brand"}`}>
                {replyToMessage.sender_name || "Trader"}
              </p>
              <p className="truncate opacity-85">{replyPreviewText}</p>
            </div>
          )}

          {type === "image" && message.media_url && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setLightboxOpen(true)}
                className="block w-full cursor-pointer overflow-hidden"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={message.media_url}
                  alt={message.body || "Shared image"}
                  className="max-h-60 w-full object-cover transition-transform hover:scale-[1.02]"
                />
              </button>
              {!message.body && (
                <div className="pointer-events-none absolute bottom-1.5 right-1.5">
                  {metaNode(true)}
                </div>
              )}
            </div>
          )}

          {type === "video" && message.media_url && (
            <div className="relative bg-black">
              <video
                src={message.media_url}
                controls
                playsInline
                preload="metadata"
                className="max-h-60 w-full"
              />
              {message.duration_sec ? (
                <span className="pointer-events-none absolute right-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                  {message.duration_sec}s
                </span>
              ) : null}
              {!message.body && (
                <div className="pointer-events-none absolute bottom-1.5 right-1.5">
                  {metaNode(true)}
                </div>
              )}
            </div>
          )}

          {message.body ? (
            <div className="px-3.5 py-2 text-[12.5px] leading-snug whitespace-pre-wrap break-words">
              <span>{message.body}</span>
              <span className="float-right ml-2.5 mt-1.5">{metaNode(false)}</span>
            </div>
          ) : !hasMedia ? (
            <div className="px-3 py-1.5">{metaNode(false)}</div>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          {onReply && (
            <button
              type="button"
              onClick={() => onReply(message)}
              title="Reply to message"
              className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[11px] text-muted shadow-2xs hover:border-brand/50 hover:text-foreground cursor-pointer"
            >
              ↩
            </button>
          )}
          {mine && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(message)}
              title="Edit message"
              className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[11px] text-muted shadow-2xs hover:border-brand/50 hover:text-foreground cursor-pointer"
            >
              ✎
            </button>
          )}
        </div>
      </div>

      {lightboxOpen && message.media_url && (
        <div
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={message.media_url}
            alt={message.body || "Shared image"}
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
