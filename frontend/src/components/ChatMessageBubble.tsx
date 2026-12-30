"use client";

import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { BrokerIcon } from "@/components/BrokerIcon";
import { TradeDetailsChips } from "@/components/TradeDetailsChips";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { mediaApi } from "@/lib/api";
import { formatDate, formatSignedINR } from "@/lib/format";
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
  onDelete,
  canDelete = false,
  onRetry,
  showReadReceipt = false,
  currentUsername,
  selected = false,
  onLongPressSelect,
  isNearBottom = false,
}: {
  message: DirectMessage;
  mine: boolean;
  showSender?: boolean;
  compactTop?: boolean;
  replyToMessage?: DirectMessage | null;
  onReply?: (m: DirectMessage) => void;
  onEdit?: (m: DirectMessage) => void;
  onDelete?: (m: DirectMessage) => void;
  canDelete?: boolean;
  onRetry?: (m: DirectMessage) => void;
  showReadReceipt?: boolean;
  currentUsername?: string | null;
  selected?: boolean;
  onLongPressSelect?: (m: DirectMessage) => void;
  isNearBottom?: boolean;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [swipeX, setSwipeX] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastTouchTimeRef = useRef<number>(0);
  const swipeAxisRef = useRef<"x" | "y" | null>(null);
  const swipeTriggeredRef = useRef(false);
  const type = message.message_type || "text";

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const vibrateOnce = (ms = 14) => {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignore
      }
    }
  };

  const canSwipeEdit = Boolean(mine && onEdit && !message.client_status);

  const handleTouchStart = (e: React.TouchEvent) => {
    lastTouchTimeRef.current = Date.now();
    const touch = e.touches[0];
    if (touch) {
      touchStartRef.current = { x: touch.clientX, y: touch.clientY };
      swipeAxisRef.current = null;
      swipeTriggeredRef.current = false;
    }
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      vibrateOnce(15);
      if (onLongPressSelect) {
        onLongPressSelect(message);
      } else {
        setMenuOpen(true);
      }
    }, 360);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const touch = e.touches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearLongPress();
    }

    if (!swipeAxisRef.current) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) + 4) {
        swipeAxisRef.current = "x";
      } else if (Math.abs(dy) > 10) {
        swipeAxisRef.current = "y";
      }
    }

    if (swipeAxisRef.current === "x") {
      let nextX = 0;
      if (dx > 0 && onReply) {
        nextX = Math.min(68, dx * 0.72);
      } else if (dx < 0 && canSwipeEdit) {
        nextX = Math.max(-68, dx * 0.72);
      }
      if (!swipeTriggeredRef.current && Math.abs(nextX) >= 48) {
        swipeTriggeredRef.current = true;
        vibrateOnce(12);
      }
      setSwipeX(nextX);
    }
  };

  const handleTouchEnd = () => {
    clearLongPress();
    if (swipeX >= 48 && onReply) {
      onReply(message);
    } else if (swipeX <= -48 && canSwipeEdit && onEdit) {
      onEdit(message);
    }
    touchStartRef.current = null;
    swipeAxisRef.current = null;
    swipeTriggeredRef.current = false;
    setSwipeX(0);
  };

  const hasActions = Boolean(
    onReply ||
      message.body?.trim() ||
      (mine && onEdit && !message.client_status) ||
      (canDelete && onDelete && !message.client_status),
  );
  const replyPreviewText = replyToMessage
    ? replyToMessage.body?.trim() ||
      (replyToMessage.message_type === "image"
        ? "📷 Photo"
        : replyToMessage.message_type === "video"
          ? "🎬 Video"
          : replyToMessage.message_type === "pnl"
            ? "📊 Shared P&L"
            : "Message")
    : "";

  const hasMedia =
    (type === "image" || type === "video") && Boolean(message.media_url);
  const isPnlCard = type === "pnl" && Boolean(message.pnl_data);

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
      {mine && message.client_status === "sending" && (
        <span title="Sending..." className="opacity-75">
          ⏱
        </span>
      )}
      {mine && message.client_status === "failed" && (
        <button
          type="button"
          onClick={() => onRetry?.(message)}
          title="Failed to send. Tap to retry"
          className="font-semibold text-rose-300 underline decoration-rose-300/80 hover:text-white cursor-pointer"
        >
          Failed · Retry
        </button>
      )}
      {mine && !message.client_status && showReadReceipt && (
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
      onClick={() => {
        if (selected && onLongPressSelect) {
          onLongPressSelect(message);
        }
      }}
      className={`group relative flex flex-col transition-colors ${mine ? "items-end" : "items-start"} ${
        compactTop ? "-mt-1.5" : ""
      } ${selected ? "rounded-xl bg-brand/15 px-1.5 py-1 -mx-1.5" : ""}`}
    >
      {/* WhatsApp Swipe-to-Reply / Swipe-to-Edit Visual Indicators */}
      {swipeX > 12 && (
        <span
          style={{ opacity: Math.min(1, swipeX / 48) }}
          className="pointer-events-none absolute left-1 top-1/2 -translate-y-1/2 grid h-8 w-8 place-items-center rounded-full bg-surface text-[14px] text-brand shadow-md border border-line"
        >
          ↩
        </span>
      )}
      {swipeX < -12 && (
        <span
          style={{ opacity: Math.min(1, Math.abs(swipeX) / 48) }}
          className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2 grid h-8 w-8 place-items-center rounded-full bg-surface text-[14px] text-brand shadow-md border border-line"
        >
          ✎
        </span>
      )}

      <div
        ref={menuRef}
        style={
          swipeX !== 0
            ? { transform: `translateX(${swipeX}px)` }
            : undefined
        }
        className={`relative flex max-w-[85%] items-center gap-1.5 ${
          swipeX === 0 ? "transition-transform duration-150" : ""
        } ${mine ? "flex-row-reverse" : "flex-row"}`}
      >
        <div
          data-message-id={message.message_id}
          onContextMenu={(e) => {
            if (!hasActions) return;
            e.preventDefault();
            // On touch devices, long-press already opens the WhatsApp top action bar
            if (onLongPressSelect && Date.now() - lastTouchTimeRef.current < 1000) {
              return;
            }
            setMenuOpen(true);
          }}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={handleTouchEnd}
          className={`relative overflow-hidden rounded-2xl shadow-2xs transition-transform ${
            menuOpen || selected ? "ring-2 ring-brand/45" : ""
          } ${
            mine
              ? "rounded-br-sm bg-brand text-white"
              : "rounded-bl-sm border border-line bg-surface text-foreground"
          }`}
        >
          {hasActions && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((prev) => !prev);
              }}
              aria-label="Message options"
              className={`hidden sm:group-hover:grid sm:focus:grid absolute right-1.5 top-1 z-10 h-5 w-5 place-items-center rounded-full text-[11px] transition-opacity cursor-pointer ${
                mine
                  ? "bg-black/25 text-white/95 hover:bg-black/40"
                  : "bg-surface-alt/95 text-ink-soft hover:bg-surface-alt"
              }`}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3 w-3">
                <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
          {showSender && !mine && message.sender_name && (
            <p className="px-3.5 pt-2 text-[10.5px] font-bold text-brand">
              {message.sender_name}
            </p>
          )}

          {replyToMessage && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const id = replyToMessage.message_id;
                const esc =
                  typeof CSS !== "undefined" && typeof CSS.escape === "function"
                    ? CSS.escape(id)
                    : id.replace(/"/g, '\\"');
                const target = document.querySelector<HTMLElement>(
                  `[data-message-id="${esc}"]`,
                );
                if (!target) return;
                target.scrollIntoView({ behavior: "smooth", block: "center" });
                target.classList.add("ring-2", "ring-amber-400");
                window.setTimeout(() => {
                  target.classList.remove("ring-2", "ring-amber-400");
                }, 1400);
              }}
              className={`mx-2.5 mt-2 block w-[calc(100%-1.25rem)] rounded-lg border-l-2 px-2.5 py-1.5 text-left text-[11px] transition-opacity hover:opacity-90 active:scale-[0.99] cursor-pointer ${
                mine
                  ? "border-white/80 bg-black/15 text-white/90"
                  : "border-brand bg-surface-muted/80 text-foreground"
              }`}
            >
              <p className={`font-bold text-[10px] ${mine ? "text-white" : "text-brand"}`}>
                {replyToMessage.sender_name || "Trader"}
              </p>
              <p className="truncate opacity-85">{replyPreviewText}</p>
            </button>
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

          {isPnlCard && message.pnl_data && (
            <div
              className={`min-w-[190px] w-full max-w-[260px] overflow-hidden rounded-xl border ${
                mine
                  ? "border-white/20 bg-white/10 text-white"
                  : "border-line bg-surface-alt/70 text-foreground"
              }`}
            >
              <div
                className={`flex items-center justify-between gap-2 px-3 py-1.5 text-[10.5px] font-bold ${
                  message.pnl_data.net_pnl >= 0
                    ? mine
                      ? "bg-emerald-500/25 text-emerald-100"
                      : "bg-profit-soft text-profit"
                    : mine
                      ? "bg-rose-500/25 text-rose-100"
                      : "bg-loss-soft text-loss"
                }`}
              >
                <span className="inline-flex items-center gap-1">
                  {message.pnl_data.is_verified ? (
                    <>
                      <VerifiedBadge size="sm" label="" />
                      <span>Verified P&amp;L</span>
                    </>
                  ) : (
                    <span>Self-Reported P&amp;L</span>
                  )}
                </span>
                <span className="opacity-85">
                  {formatDate(message.pnl_data.date)}
                </span>
              </div>

              <div className="px-3 py-2.5">
                <p
                  className={`numeric text-[22px] font-extrabold tracking-tight ${
                    message.pnl_data.net_pnl >= 0
                      ? mine
                        ? "text-emerald-200"
                        : "text-profit"
                      : mine
                        ? "text-rose-200"
                        : "text-loss"
                  }`}
                >
                  {formatSignedINR(message.pnl_data.net_pnl)}
                </p>
                <div
                  className={`mt-0.5 flex items-center gap-1.5 text-[11px] ${
                    mine ? "text-white/75" : "text-muted"
                  }`}
                >
                  <span>
                    {message.pnl_data.trade_count}{" "}
                    {message.pnl_data.trade_count === 1 ? "trade" : "trades"}
                  </span>
                  {message.pnl_data.broker_source && (
                    <>
                      <span>·</span>
                      <BrokerIcon
                        brokerSource={message.pnl_data.broker_source}
                        size="xs"
                      />
                      <span>{message.pnl_data.broker_source}</span>
                    </>
                  )}
                </div>
                {message.pnl_data.notes && !message.body && (
                  <p
                    className={`mt-1.5 text-[11.5px] leading-snug ${
                      mine ? "text-white/90" : "text-ink-soft"
                    }`}
                  >
                    {message.pnl_data.notes}
                  </p>
                )}
                {message.pnl_data.trade_details && message.pnl_data.trade_details.length > 0 && (
                  <div className="mt-1.5 text-foreground">
                    <TradeDetailsChips details={message.pnl_data.trade_details} compact />
                  </div>
                )}
              </div>

              {message.sender_username && (
                <div
                  className={`flex items-center justify-between border-t px-3 py-1.5 text-[10.5px] ${
                    mine
                      ? "border-white/15 text-white/80"
                      : "border-line text-muted"
                  }`}
                >
                  <Link
                    href={`/u/${encodeURIComponent(message.sender_username)}`}
                    className="font-semibold hover:underline"
                  >
                    View @{message.sender_username} &rarr;
                  </Link>
                  {!message.body && metaNode(false)}
                </div>
              )}
            </div>
          )}

          {message.body ? (
            <div className="px-3.5 py-2 text-[12.5px] leading-snug whitespace-pre-wrap break-words">
              <span>
                {renderBodyWithMentions(message.body, mine, currentUsername)}
              </span>
              <span className="float-right ml-2.5 mt-1.5">{metaNode(false)}</span>
            </div>
          ) : !hasMedia && !isPnlCard ? (
            <div className="px-3 py-1.5">{metaNode(false)}</div>
          ) : isPnlCard && !message.sender_username ? (
            <div className="px-3 py-1.5">{metaNode(false)}</div>
          ) : null}
        </div>

        {/* WhatsApp-style Context Menu (hover chevron, right-click, or mobile long-press) */}
        {menuOpen && hasActions && (
          <div
            className={`absolute z-40 w-40 overflow-hidden rounded-2xl border border-line bg-surface py-1 text-[13px] text-foreground shadow-xl ${
              isNearBottom ? "bottom-full mb-1" : "top-full mt-1"
            } ${mine ? "right-0" : "left-0"}`}
          >
            {onReply && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReply(message);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-surface-alt cursor-pointer"
              >
                <span className="text-[14px]">↩</span>
                <span>Reply</span>
              </button>
            )}
            {message.body?.trim() && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(message.body || "");
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1200);
                  } catch {
                    // Ignore
                  }
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-surface-alt cursor-pointer"
              >
                <span className="text-[13px]">📋</span>
                <span>{copied ? "Copied!" : "Copy"}</span>
              </button>
            )}
            {mine && onEdit && !message.client_status && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit(message);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left hover:bg-surface-alt cursor-pointer"
              >
                <span className="text-[13px]">✎</span>
                <span>Edit</span>
              </button>
            )}
            {canDelete && onDelete && !message.client_status && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(message);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-loss hover:bg-loss-soft/50 cursor-pointer"
              >
                <span className="text-[13px]">🗑</span>
                <span>Delete</span>
              </button>
            )}
          </div>
        )}
      </div>

      {lightboxOpen && message.media_url && typeof document !== "undefined" &&
        createPortal(
          <ImageLightboxModal
            src={message.media_url}
            alt={message.body || "Shared image"}
            onClose={() => setLightboxOpen(false)}
          />,
          document.body,
        )}
    </div>
  );
}

function renderBodyWithMentions(
  body: string,
  mine: boolean,
  currentUsername?: string | null,
) {
  const parts = body.split(/(@[a-zA-Z0-9_]{2,32})/g);
  return parts.map((part, idx) => {
    if (!part.startsWith("@")) {
      return <Fragment key={idx}>{part}</Fragment>;
    }
    const handle = part.slice(1);
    const isSelf =
      Boolean(currentUsername) &&
      handle.toLowerCase() === currentUsername!.toLowerCase();
    return (
      <Link
        key={idx}
        href={`/u/${encodeURIComponent(handle)}`}
        className={`rounded px-1 py-0.25 font-semibold hover:underline ${
          mine
            ? "bg-white/20 text-white"
            : isSelf
              ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
              : "bg-brand-soft text-brand"
        }`}
      >
        {part}
      </Link>
    );
  });
}

function ImageLightboxModal({
  src,
  alt,
  onClose,
}: {
  src: string;
  alt: string;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null,
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function setZoomClamped(next: number) {
    const clamped = Math.min(4, Math.max(1, Number(next.toFixed(2))));
    setZoom(clamped);
    if (clamped === 1) setPan({ x: 0, y: 0 });
  }

  return (
    <div
      onClick={onClose}
      onWheel={(e) => {
        e.preventDefault();
        setZoomClamped(zoom + (e.deltaY < 0 ? 0.25 : -0.25));
      }}
      className="fixed inset-0 z-[120] flex flex-col bg-black/90 backdrop-blur-xs select-none"
    >
      {/* Top Toolbar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex items-center justify-between px-4 py-3 text-white"
      >
        <span className="truncate text-[12.5px] text-white/80 max-w-md">
          {alt}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoomClamped(zoom - 0.5)}
            disabled={zoom <= 1}
            title="Zoom out"
            className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-base font-bold hover:bg-white/20 disabled:opacity-40 cursor-pointer"
          >
            &minus;
          </button>
          <button
            type="button"
            onClick={() => setZoomClamped(1)}
            title="Reset zoom"
            className="rounded-lg bg-white/10 px-2.5 py-1 text-[12px] font-semibold hover:bg-white/20 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoomClamped(zoom + 0.5)}
            disabled={zoom >= 4}
            title="Zoom in"
            className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-base font-bold hover:bg-white/20 disabled:opacity-40 cursor-pointer"
          >
            +
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image"
            className="ml-2 grid h-8 w-8 place-items-center rounded-lg bg-white/15 text-sm font-bold hover:bg-white/25 cursor-pointer"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Image Canvas */}
      <div className="flex flex-1 items-center justify-center overflow-hidden p-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setZoomClamped(zoom > 1 ? 1 : 2);
          }}
          onPointerDown={(e) => {
            if (zoom <= 1) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current || zoom <= 1) return;
            setPan({
              x: dragRef.current.px + (e.clientX - dragRef.current.x),
              y: dragRef.current.py + (e.clientY - dragRef.current.y),
            });
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
          className={`max-h-[85vh] max-w-[92vw] rounded-xl object-contain shadow-2xl transition-transform duration-75 ${
            zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"
          }`}
        />
      </div>
    </div>
  );
}
