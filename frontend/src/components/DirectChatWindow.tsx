"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import {
  ConnectionStatusBar,
  EditBanner,
  EmojiPickerPopover,
  MediaPreviewScreen,
  mergeLatestMessages,
  prependOlderMessages,
  ReplyBanner,
  ResizeHandles,
  stageChatMedia,
  type StagedMedia,
} from "@/components/ChatComposerExtras";
import {
  ChatMessageBubble,
  DateSeparatorPill,
  isSameDay,
} from "@/components/ChatMessageBubble";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { mediaApi, messagesApi, socialApi } from "@/lib/api";
import {
  generateClientMsgId,
  removeOutboxItem,
  upsertOutboxItem,
} from "@/lib/chatStorage";
import { avatarInk, avatarTint, initials } from "@/lib/format";
import type { DirectMessage, PublicUser } from "@/lib/types";
import { type ChatWsEvent, useChatSocket } from "@/lib/useChatSocket";

interface DirectChatWindowProps {
  peer: PublicUser;
  onClose: () => void;
}

function formatPresence(isOnline: boolean, lastSeenAt: string | null): string | null {
  if (isOnline) return "Online";
  if (!lastSeenAt) return null;
  const diffMs = Date.now() - new Date(lastSeenAt).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `Last seen ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Last seen ${hrs}h ago`;
  return `Last seen ${Math.floor(hrs / 24)}d ago`;
}

const QUICK_STARTERS = [
  "Hey! Great trading session today.",
  "Can you share your key levels?",
  "What setup did you trade today?",
];

export function DirectChatWindow({ peer, onClose }: DirectChatWindowProps) {
  const { user, isAuthenticated } = useAuth();
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [loadedPeer, setLoadedPeer] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const skipNextAutoScrollRef = useRef(false);
  const [isOnline, setIsOnline] = useState(false);
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stagedMedia, setStagedMedia] = useState<StagedMedia | null>(null);
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<DirectMessage | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [boxSize, setBoxSize] = useState({ w: 370, h: 430 });
  const [error, setError] = useState<string | null>(null);
  const messagesListRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isInitialLoadRef = useRef(true);
  const failedPayloadsRef = useRef<
    Map<string, { body: string; reply_to_id?: string | null }>
  >(new Map());

  useEffect(() => {
    isInitialLoadRef.current = true;
  }, [peer.username]);

  const loadThread = useCallback(async () => {
    if (!isAuthenticated) {
      try {
        const p = await socialApi.presence(peer.username);
        setIsOnline(p.is_online);
        setLastSeenAt(p.last_seen_at);
      } catch {
        // Ignore
      } finally {
        setLoading(false);
      }
      return;
    }
    try {
      const res = await messagesApi.threadWith(peer.username, 40);
      setConversationId(res.conversation_id);
      setLoadedPeer(peer.username);
      if (isInitialLoadRef.current) {
        setMessages(res.messages);
        setHasMore(Boolean(res.has_more));
        isInitialLoadRef.current = false;
      } else {
        setMessages((prev) => mergeLatestMessages(prev, res.messages));
      }
      setIsOnline(Boolean(res.is_online));
      setLastSeenAt(res.last_seen_at ?? null);
      setError(null);
    } catch {
      setError("Could not load conversation.");
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, peer.username]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadThread();
    });
    const interval = setInterval(() => {
      if (!document.hidden) void loadThread();
    }, 25_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [loadThread]);

  const sendEventRef = useRef<(payload: Record<string, unknown>) => boolean>(
    () => false,
  );

  const handleWsEvent = useCallback(
    (data: ChatWsEvent) => {
      if (
        data.type === "new_message" &&
        data.conversation_id === conversationId &&
        data.message
      ) {
        const incoming = data.message as DirectMessage;
        setMessages((prev) => {
          if (prev.some((m) => m.message_id === incoming.message_id)) {
            return prev;
          }
          if (incoming.client_msg_id && user?.user_id) {
            removeOutboxItem(user.user_id, incoming.client_msg_id);
            failedPayloadsRef.current.delete(incoming.client_msg_id);
            const byClientId = prev.findIndex(
              (m) =>
                m.client_msg_id === incoming.client_msg_id ||
                m.message_id === incoming.client_msg_id,
            );
            if (byClientId !== -1) {
              const next = [...prev];
              next[byClientId] = incoming;
              return next;
            }
          }
          if (incoming.sender_id === user?.user_id) {
            const optIdx = prev.findIndex(
              (m) =>
                m.client_status === "sending" &&
                m.sender_id === incoming.sender_id &&
                m.body === incoming.body &&
                (m.reply_to_id ?? null) === (incoming.reply_to_id ?? null),
            );
            if (optIdx !== -1) {
              const next = [...prev];
              next[optIdx] = incoming;
              return next;
            }
          }
          return mergeLatestMessages(prev, [incoming]);
        });
        if (
          incoming.sender_id !== user?.user_id &&
          typeof document !== "undefined" &&
          !document.hidden &&
          conversationId
        ) {
          const sentViaWs = sendEventRef.current({
            type: "mark_read",
            conversation_id: conversationId,
          });
          if (!sentViaWs) {
            void messagesApi.markRead(conversationId).catch(() => {});
          }
        }
      } else if (
        data.type === "message_edited" &&
        data.conversation_id === conversationId &&
        data.message
      ) {
        const edited = data.message as DirectMessage;
        setMessages((prev) =>
          prev.map((m) => (m.message_id === edited.message_id ? edited : m)),
        );
      } else if (
        data.type === "message_deleted" &&
        data.conversation_id === conversationId &&
        typeof data.message_id === "string"
      ) {
        setMessages((prev) =>
          prev.filter((m) => m.message_id !== data.message_id),
        );
      } else if (
        data.type === "messages_read" &&
        data.conversation_id === conversationId &&
        data.reader_id !== user?.user_id
      ) {
        setMessages((prev) =>
          prev.map((m) =>
            m.sender_id === user?.user_id ? { ...m, is_read: true } : m,
          ),
        );
      }
    },
    [conversationId, user?.user_id],
  );

  const retryFailedOutbox = useCallback(async () => {
    const entries = Array.from(failedPayloadsRef.current.entries());
    for (const [tempId, payload] of entries) {
      setMessages((prev) =>
        prev.map((m) =>
          m.message_id === tempId ? { ...m, client_status: "sending" } : m,
        ),
      );
      try {
        const sent = await messagesApi.sendTo(peer.username, {
          body: payload.body,
          reply_to_id: payload.reply_to_id ?? undefined,
          client_msg_id: tempId,
        });
        failedPayloadsRef.current.delete(tempId);
        if (user?.user_id) removeOutboxItem(user.user_id, tempId);
        setMessages((prev) => {
          const withoutTemp = prev.filter(
            (m) => m.message_id !== tempId && m.client_msg_id !== tempId,
          );
          return withoutTemp.some((m) => m.message_id === sent.message_id)
            ? withoutTemp
            : mergeLatestMessages(withoutTemp, [sent]);
        });
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.message_id === tempId ? { ...m, client_status: "failed" } : m,
          ),
        );
      }
    }
  }, [peer.username]);

  const handleResync = useCallback(() => {
    void loadThread();
    if (failedPayloadsRef.current.size > 0) {
      void retryFailedOutbox();
    }
  }, [loadThread, retryFailedOutbox]);

  const { connectionState, sendEvent } = useChatSocket({
    enabled: isAuthenticated && Boolean(conversationId),
    onEvent: handleWsEvent,
    onResync: handleResync,
  });
  useEffect(() => {
    sendEventRef.current = sendEvent;
  }, [sendEvent]);

  useEffect(() => {
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    const el = messagesListRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, peer.username]);

  async function loadOlderMessages() {
    const oldest = messages[0];
    const el = messagesListRef.current;
    if (!oldest || !hasMore || loadingOlder || !el) return;
    setLoadingOlder(true);
    const prevHeight = el.scrollHeight;
    try {
      const res = await messagesApi.threadWith(peer.username, 40, oldest.created_at);
      skipNextAutoScrollRef.current = true;
      setMessages((prev) => prependOlderMessages(prev, res.messages));
      setHasMore(Boolean(res.has_more));
      requestAnimationFrame(() => {
        if (messagesListRef.current) {
          messagesListRef.current.scrollTop =
            messagesListRef.current.scrollHeight - prevHeight;
        }
      });
    } catch {
      // Ignore
    } finally {
      setLoadingOlder(false);
    }
  }

  useEffect(() => {
    const url = stagedMedia?.previewUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [stagedMedia]);

  function clearStagedMedia() {
    if (stagedMedia) {
      URL.revokeObjectURL(stagedMedia.previewUrl);
      setStagedMedia(null);
    }
  }

  async function retryMessage(msg: DirectMessage) {
    const payload = failedPayloadsRef.current.get(msg.message_id) ?? {
      body: msg.body,
      reply_to_id: msg.reply_to_id,
    };
    setMessages((prev) =>
      prev.map((m) =>
        m.message_id === msg.message_id ? { ...m, client_status: "sending" } : m,
      ),
    );
    try {
      const sent = await messagesApi.sendTo(peer.username, {
        body: payload.body,
        reply_to_id: payload.reply_to_id ?? undefined,
      });
      failedPayloadsRef.current.delete(msg.message_id);
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.message_id !== msg.message_id);
        return withoutTemp.some((m) => m.message_id === sent.message_id)
          ? withoutTemp
          : mergeLatestMessages(withoutTemp, [sent]);
      });
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.message_id === msg.message_id ? { ...m, client_status: "failed" } : m,
        ),
      );
    }
  }

  async function sendText(text: string) {
    const trimmed = text.trim();
    if ((!trimmed && !stagedMedia) || sending || uploading) return;
    setError(null);

    if (editingMessage) {
      setSending(true);
      try {
        const updated = await messagesApi.editMessage(
          editingMessage.message_id,
          trimmed,
        );
        setMessages((prev) =>
          prev.map((m) => (m.message_id === updated.message_id ? updated : m)),
        );
        setDraft("");
        setEditingMessage(null);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to edit message. Please try again.",
        );
      } finally {
        setSending(false);
      }
      return;
    }

    // Optimistic instant send for text-only messages with persistent idempotency key
    if (!stagedMedia && user) {
      const tempId = generateClientMsgId();
      const replyId = replyTo?.message_id ?? null;
      const createdAt = new Date().toISOString();
      const optimistic: DirectMessage = {
        message_id: tempId,
        client_msg_id: tempId,
        conversation_id: conversationId ?? "",
        sender_id: user.user_id,
        sender_name: user.display_name,
        sender_username: user.username,
        recipient_id: peer.user_id,
        body: trimmed,
        message_type: "text",
        reply_to_id: replyId,
        is_read: false,
        created_at: createdAt,
        client_status: "sending",
      };
      upsertOutboxItem(user.user_id, {
        client_msg_id: tempId,
        convId: conversationId ?? null,
        username: peer.username,
        body: trimmed,
        reply_to_id: replyId,
        created_at: createdAt,
        status: "sending",
        attempts: 1,
      });
      setMessages((prev) => [...prev, optimistic]);
      setDraft("");
      setReplyTo(null);
      requestAnimationFrame(() => {
        const ta = document.querySelector<HTMLTextAreaElement>('textarea[data-chat-composer="direct"]');
        ta?.focus({ preventScroll: true });
      });

      try {
        const sent = await messagesApi.sendTo(peer.username, {
          body: trimmed,
          reply_to_id: replyId ?? undefined,
          client_msg_id: tempId,
        });
        removeOutboxItem(user.user_id, tempId);
        setMessages((prev) => {
          const withoutTemp = prev.filter(
            (m) => m.message_id !== tempId && m.client_msg_id !== tempId,
          );
          return withoutTemp.some((m) => m.message_id === sent.message_id)
            ? withoutTemp
            : mergeLatestMessages(withoutTemp, [sent]);
        });
      } catch {
        upsertOutboxItem(user.user_id, {
          client_msg_id: tempId,
          convId: conversationId ?? null,
          username: peer.username,
          body: trimmed,
          reply_to_id: replyId,
          created_at: createdAt,
          status: "failed",
          attempts: 1,
        });
        failedPayloadsRef.current.set(tempId, {
          body: trimmed,
          reply_to_id: replyId,
        });
        setMessages((prev) =>
          prev.map((m) =>
            m.message_id === tempId ? { ...m, client_status: "failed" } : m,
          ),
        );
      }
      return;
    }

    setSending(true);
    try {
      let mediaPayload:
        | {
            message_type: "image" | "video";
            media_url: string;
            duration_sec?: number;
          }
        | undefined;
      if (stagedMedia) {
        setUploading(true);
        const uploaded = await mediaApi.presignAndUpload(
          stagedMedia.file,
          stagedMedia.durationSec,
        );
        mediaPayload = {
          message_type: uploaded.message_type,
          media_url: uploaded.media_url,
          duration_sec: stagedMedia.durationSec,
        };
      }
      const sent = await messagesApi.sendTo(peer.username, {
        body: trimmed,
        ...(mediaPayload ?? {}),
        reply_to_id: replyTo?.message_id,
      });
      setMessages((prev) =>
        prev.some((m) => m.message_id === sent.message_id)
          ? prev
          : mergeLatestMessages(prev, [sent]),
      );
      setDraft("");
      clearStagedMedia();
      setReplyTo(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to send message. Please try again.",
      );
    } finally {
      setUploading(false);
      setSending(false);
    }
  }

  async function handleFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      const staged = await stageChatMedia(file);
      clearStagedMedia();
      setStagedMedia(staged);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not attach media.");
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendText(draft);
  }

  return (
    <div
      style={{
        width: `min(${boxSize.w}px, calc(100vw - 24px))`,
        height: `min(${boxSize.h}px, calc(100vh - 28px))`,
      }}
      className="fixed bottom-5 right-5 z-[90] flex flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-2xl"
    >
      <ResizeHandles
        size={boxSize}
        onResize={setBoxSize}
        minW={320}
        minH={340}
        mode="bottom-right"
      />
      {/* Person Header (1-on-1 DM style) */}
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-4 py-3 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            {peer.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={peer.avatar_url}
                alt={peer.display_name}
                className="h-9 w-9 rounded-full object-cover ring-2 ring-white/25"
              />
            ) : (
              <span
                className="grid h-9 w-9 place-items-center rounded-full text-[12px] font-bold ring-2 ring-white/25"
                style={{
                  background: avatarTint(peer.avatar_seed || peer.username),
                  color: avatarInk(peer.avatar_seed || peer.username),
                }}
              >
                {initials(peer.display_name)}
              </span>
            )}
            {isOnline && (
              <span
                title="Online"
                className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B1F44]"
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-[13.5px] font-bold text-white">
                {peer.display_name}
              </span>
              {peer.is_verified_publisher && (
                <VerifiedBadge size="sm" label="" />
              )}
              <TraderTag tag={peer.trader_tag} size="xs" />
            </div>
            <p className="truncate text-[11px] text-blue-200/85">
              {formatPresence(isOnline, lastSeenAt) || `@${peer.username}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !expanded;
              setExpanded(next);
              setBoxSize(next ? { w: 560, h: 580 } : { w: 370, h: 430 });
            }}
            title={expanded ? "Shrink chat" : "Enlarge chat"}
            aria-label={expanded ? "Shrink chat" : "Enlarge chat"}
            className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 cursor-pointer"
          >
            {expanded ? (
              <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                <path
                  d="M4 14h6v6M20 10h-6V4M14 10l7-7M10 14l-7 7"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                <path
                  d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close chat"
            className="grid h-7 w-7 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 cursor-pointer"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {/* Chat Body */}
      {!isAuthenticated ? (
        <div className="flex h-72 flex-col items-center justify-center p-6 text-center">
          <p className="text-[14px] font-bold text-foreground">
            Message {peer.display_name}
          </p>
          <p className="mt-1 text-[12.5px] text-muted">
            Sign in to send a direct message to @{peer.username}.
          </p>
          <Link
            href="/login"
            className="mt-4 rounded-xl bg-brand px-5 py-2 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark transition-colors"
          >
            Sign in to Chat
          </Link>
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col overflow-hidden">
          <ConnectionStatusBar state={connectionState} />
          {stagedMedia && (
            <MediaPreviewScreen
              staged={stagedMedia}
              caption={draft}
              onCaptionChange={setDraft}
              onSend={() => void sendText(draft)}
              onClear={clearStagedMedia}
              sending={sending || uploading}
            />
          )}
          <div
            ref={messagesListRef}
            onScroll={(e) => {
              if (e.currentTarget.scrollTop < 48 && hasMore && !loadingOlder) {
                void loadOlderMessages();
              }
            }}
            className="flex flex-1 flex-col gap-2.5 overflow-y-auto bg-surface-alt/50 p-3.5"
          >
            {loadingOlder && (
              <p className="py-1 text-center text-[11px] text-muted">
                Loading older messages...
              </p>
            )}
            {loading || loadedPeer !== peer.username ? (
              <div className="flex flex-1 items-center justify-center text-[12.5px] text-muted">
                Loading conversation...
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center px-3">
                <p className="text-[13px] font-semibold text-foreground">
                  Start a conversation with {peer.display_name}
                </p>
                <p className="mt-1 text-[11.5px] text-muted">
                  Send a message, image, or ≤1m video:
                </p>
                <div className="mt-3 flex flex-col gap-1.5 w-full">
                  {QUICK_STARTERS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void sendText(q)}
                      disabled={sending}
                      className="rounded-xl border border-line bg-surface px-3 py-1.5 text-left text-[12px] text-ink-soft transition-colors hover:border-brand/40 hover:bg-brand-soft/40 hover:text-foreground cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => {
                const showDate =
                  idx === 0 || !isSameDay(messages[idx - 1].created_at, m.created_at);
                const sameSenderAsPrev =
                  !showDate && messages[idx - 1].sender_id === m.sender_id;
                return (
                  <div key={m.message_id} className="flex flex-col">
                    {showDate && <DateSeparatorPill iso={m.created_at} />}
                    <ChatMessageBubble
                      message={m}
                      mine={m.sender_id === user?.user_id}
                      compactTop={sameSenderAsPrev}
                      replyToMessage={
                        m.reply_to_id
                          ? messages.find((r) => r.message_id === m.reply_to_id) ??
                            null
                          : null
                      }
                      onReply={(msg) => {
                        setEditingMessage(null);
                        setReplyTo(msg);
                      }}
                      onEdit={(msg) => {
                        setReplyTo(null);
                        clearStagedMedia();
                        setEditingMessage(msg);
                        setDraft(msg.body || "");
                      }}
                      canDelete={m.sender_id === user?.user_id}
                      onDelete={async (msg) => {
                        try {
                          await messagesApi.deleteMessage(msg.message_id);
                          setMessages((prev) =>
                            prev.filter((x) => x.message_id !== msg.message_id),
                          );
                        } catch {
                          setError("Could not delete message.");
                        }
                      }}
                      onRetry={(msg) => void retryMessage(msg)}
                      showReadReceipt={true}
                    />
                  </div>
                );
              })
            )}
          </div>

          {error && (
            <p className="border-t border-line bg-loss-soft px-3 py-1.5 text-[11.5px] font-medium text-loss">
              {error}
            </p>
          )}

          {editingMessage && (
            <EditBanner
              editingMessage={editingMessage}
              onCancel={() => {
                setEditingMessage(null);
                setDraft("");
              }}
            />
          )}
          {replyTo && (
            <ReplyBanner replyTo={replyTo} onCancel={() => setReplyTo(null)} />
          )}

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-1.5 border-t border-line bg-surface p-2.5"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/mp4,video/webm,video/quicktime"
              onChange={handleFilePicked}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading || sending}
              title="Attach image or ≤1 min video"
              aria-label="Attach image or video"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-line bg-surface-alt text-ink-soft hover:border-brand/40 hover:text-brand disabled:opacity-45 cursor-pointer"
            >
              {uploading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
              ) : (
                <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5">
                  <path
                    d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
            </button>

            <EmojiPickerPopover
              onSelect={(emoji) => setDraft((prev) => prev + emoji)}
            />

            <textarea
              rows={1}
              enterKeyHint="send"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                const el = e.currentTarget;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
                el.style.overflowY = el.scrollHeight > 128 ? "auto" : "hidden";
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  e.currentTarget.style.height = "auto";
                  e.currentTarget.style.overflowY = "hidden";
                  e.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder={
                stagedMedia
                  ? "Add a caption..."
                  : `Message ${peer.display_name}...`
              }
              maxLength={1000}
              autoFocus
              style={{ scrollbarWidth: "none" }}
              data-chat-composer="direct"
              className="flex-1 min-w-0 max-h-32 resize-none overflow-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-xl border border-line bg-surface-alt px-3 py-2 text-[16px] sm:text-[13px] leading-5 text-foreground placeholder:text-muted placeholder:truncate focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              disabled={sending || uploading || (!draft.trim() && !stagedMedia)}
              aria-label="Send message"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white transition-colors hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
              </svg>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
