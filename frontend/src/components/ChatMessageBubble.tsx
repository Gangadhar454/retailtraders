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

export function ChatMessageBubble({
  message,
  mine,
  showSender = false,
}: {
  message: DirectMessage;
  mine: boolean;
  showSender?: boolean;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const type = message.message_type || "text";

  return (
    <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
      <div
        className={`max-w-[85%] overflow-hidden rounded-2xl shadow-2xs ${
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

        {type === "image" && message.media_url && (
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
          </div>
        )}

        {message.body && (
          <p className="px-3.5 py-2 text-[12.5px] leading-snug whitespace-pre-wrap break-words">
            {message.body}
          </p>
        )}
      </div>

      <span className="mt-0.5 px-1 text-[10px] text-muted">
        {shortTime(message.created_at)}
      </span>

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
