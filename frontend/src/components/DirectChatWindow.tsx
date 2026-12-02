"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import {
  ChatMessageBubble,
  validateAndUploadChatMedia,
} from "@/components/ChatMessageBubble";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { getChatWebSocketUrl, messagesApi, socialApi } from "@/lib/api";
import { avatarInk, avatarTint, initials } from "@/lib/format";
import type { DirectMessage, PublicUser } from "@/lib/types";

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
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [isOnline, setIsOnline] = useState(false);
  const [lastSeenAt, setLastSeenAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!isAuthenticated) {
        try {
          const p = await socialApi.presence(peer.username);
          if (!cancelled) {
            setIsOnline(p.is_online);
            setLastSeenAt(p.last_seen_at);
          }
        } catch {
          // Ignore
        }
        return;
      }
      try {
        const res = await messagesApi.threadWith(peer.username);
        if (!cancelled) {
          setConversationId(res.conversation_id);
          setMessages(res.messages);
          setIsOnline(Boolean(res.is_online));
          setLastSeenAt(res.last_seen_at ?? null);
          setError(null);
        }
      } catch {
        if (!cancelled) setError("Could not load conversation.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    const interval = setInterval(load, 8_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isAuthenticated, peer.username]);

  // Real-time WebSocket updates
  useEffect(() => {
    if (!isAuthenticated || !conversationId) return;
    const wsUrl = getChatWebSocketUrl();
    if (!wsUrl) return;
    const ws = new WebSocket(wsUrl);
    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (
          data.type === "new_message" &&
          data.conversation_id === conversationId &&
          data.message
        ) {
          setMessages((prev) =>
            prev.some((m) => m.message_id === data.message.message_id)
              ? prev
              : [...prev, data.message],
          );
        }
      } catch {
        // Ignore
      }
    };
    return () => {
      ws.close();
    };
  }, [isAuthenticated, conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function sendText(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setError(null);
    try {
      const sent = await messagesApi.sendTo(peer.username, { body: trimmed });
      setMessages((prev) =>
        prev.some((m) => m.message_id === sent.message_id)
          ? prev
          : [...prev, sent],
      );
      setDraft("");
    } catch {
      setError("Failed to send message. Please try again.");
    } finally {
      setSending(false);
    }
  }

  async function handleFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const uploaded = await validateAndUploadChatMedia(file);
      const sent = await messagesApi.sendTo(peer.username, {
        body: draft.trim(),
        message_type: uploaded.message_type,
        media_url: uploaded.media_url,
        duration_sec: uploaded.duration_sec,
      });
      setMessages((prev) =>
        prev.some((m) => m.message_id === sent.message_id)
          ? prev
          : [...prev, sent],
      );
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload media.");
    } finally {
      setUploading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendText(draft);
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex w-[calc(100vw-2rem)] max-w-[370px] flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-2xl">
      {/* Person Header (1-on-1 DM style) */}
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-4 py-3 text-white">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            <span
              className="grid h-9 w-9 place-items-center rounded-full text-[12px] font-bold ring-2 ring-white/25"
              style={{
                background: avatarTint(peer.avatar_seed || peer.username),
                color: avatarInk(peer.avatar_seed || peer.username),
              }}
            >
              {initials(peer.display_name)}
            </span>
            {isOnline && (
              <span
                title="Online"
                className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B1F44]"
              />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[13.5px] font-bold text-white">
                {peer.display_name}
              </span>
              {peer.is_verified_publisher && (
                <VerifiedBadge size="sm" label="" />
              )}
            </div>
            <p className="truncate text-[11px] text-blue-200/85">
              {formatPresence(isOnline, lastSeenAt) || `@${peer.username}`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close chat"
          className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20 cursor-pointer"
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
        <>
          <div className="flex h-80 flex-col gap-2.5 overflow-y-auto bg-surface-alt/50 p-3.5">
            {loading ? (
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
              messages.map((m) => (
                <ChatMessageBubble
                  key={m.message_id}
                  message={m}
                  mine={m.sender_id === user?.user_id}
                />
              ))
            )}
            <div ref={bottomRef} />
          </div>

          {error && (
            <p className="border-t border-line bg-loss-soft px-3 py-1.5 text-[11.5px] font-medium text-loss">
              {error}
            </p>
          )}

          {/* Composer */}
          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 border-t border-line bg-surface p-2.5"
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

            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message ${peer.display_name}...`}
              maxLength={1000}
              autoFocus
              className="flex-1 min-w-0 rounded-xl border border-line bg-surface-alt px-3 py-2 text-[13px] text-foreground placeholder:text-muted focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || uploading || !draft.trim()}
              aria-label="Send message"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white transition-colors hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
              </svg>
            </button>
          </form>
        </>
      )}
    </div>
  );
}
