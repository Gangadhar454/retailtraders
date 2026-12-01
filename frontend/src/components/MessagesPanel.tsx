"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { messagesApi } from "@/lib/api";
import { avatarInk, avatarTint, initials } from "@/lib/format";
import type { ConversationPreview, DirectMessage, PublicUser } from "@/lib/types";

interface MessagesPanelProps {
  activeChatUsername?: string | null;
  onSelectChat?: (username: string | null) => void;
  onOpenFullChat?: () => void;
  singleUserMode?: boolean;
}

function shortTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function formatLastSeen(isOnline?: boolean, lastSeenAt?: string | null): string | null {
  if (isOnline) return "Online";
  if (!lastSeenAt) return null;
  const diffMs = Date.now() - new Date(lastSeenAt).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `Last seen ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Last seen ${hrs}h ago`;
  return `Last seen ${Math.floor(hrs / 24)}d ago`;
}

export function MessagesPanel({
  activeChatUsername,
  onSelectChat,
  onOpenFullChat,
  singleUserMode = false,
}: MessagesPanelProps) {
  const { user, isAuthenticated } = useAuth();
  const [conversations, setConversations] = useState<ConversationPreview[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");

  // Active inline thread state
  const [internalUsername, setInternalUsername] = useState<string | null>(
    activeChatUsername ?? null,
  );
  const [threadPeer, setThreadPeer] = useState<PublicUser | null>(null);
  const [threadOnline, setThreadOnline] = useState(false);
  const [threadLastSeen, setThreadLastSeen] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [threadLoading, setThreadLoading] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);

  const selectedUsername =
    activeChatUsername !== undefined ? activeChatUsername : internalUsername;

  const loadConversations = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await messagesApi.conversations(30);
      setConversations(res.conversations);
      setTotalUnread(res.total_unread);
    } catch {
      // Ignore if offline
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) return;
    let cancelled = false;
    (async () => {
      if (!cancelled) await loadConversations();
    })();
    const interval = setInterval(() => void loadConversations(), 12_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isAuthenticated, loadConversations]);

  // Load selected thread
  useEffect(() => {
    if (!isAuthenticated || !selectedUsername) return;
    let cancelled = false;
    async function loadThread() {
      try {
        const res = await messagesApi.threadWith(selectedUsername!);
        if (!cancelled) {
          setThreadPeer(res.peer);
          setThreadOnline(Boolean(res.is_online));
          setThreadLastSeen(res.last_seen_at ?? null);
          setMessages(res.messages);
          void loadConversations();
        }
      } catch {
        // Ignore
      } finally {
        if (!cancelled) setThreadLoading(false);
      }
    }
    void loadThread();
    const interval = setInterval(async () => {
      try {
        const res = await messagesApi.threadWith(selectedUsername!);
        if (!cancelled) {
          setThreadOnline(Boolean(res.is_online));
          setThreadLastSeen(res.last_seen_at ?? null);
          setMessages(res.messages);
        }
      } catch {
        // Ignore
      }
    }, 6_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isAuthenticated, selectedUsername, loadConversations]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedUsername || !draft.trim() || sending) return;
    setSending(true);
    try {
      const sent = await messagesApi.sendTo(selectedUsername, draft.trim());
      setMessages((prev) => [...prev, sent]);
      setDraft("");
      void loadConversations();
    } catch {
      // Ignore
    } finally {
      setSending(false);
    }
  }

  function openThread(username: string | null) {
    setInternalUsername(username);
    if (username) setThreadLoading(true);
    onSelectChat?.(username);
  }

  const filteredConversations = conversations.filter((c) => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      c.peer.display_name.toLowerCase().includes(q) ||
      c.peer.username.toLowerCase().includes(q)
    );
  });

  const inActiveThread = isAuthenticated && Boolean(selectedUsername);

  return (
    <section className="card flex h-full min-h-[540px] flex-col overflow-hidden">
      {/* Header: 1-on-1 Person Header when in a thread, or Messages List Header */}
      {inActiveThread ? (
        <div className="flex items-center justify-between gap-2.5 bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-3.5 py-3 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            {!singleUserMode && (
              <button
                type="button"
                onClick={() => openThread(null)}
                aria-label="Back to all chats"
                className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path
                    d="M15 18l-6-6 6-6"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            )}

            <div className="relative shrink-0">
              <span
                className="grid h-8 w-8 place-items-center rounded-full text-[11px] font-bold ring-2 ring-white/25"
                style={{
                  background: avatarTint(
                    threadPeer?.avatar_seed || selectedUsername || "u",
                  ),
                  color: avatarInk(
                    threadPeer?.avatar_seed || selectedUsername || "u",
                  ),
                }}
              >
                {initials(threadPeer?.display_name || selectedUsername || "U")}
              </span>
              {threadOnline && (
                <span
                  title="Online"
                  className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B1F44]"
                />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <Link
                  href={`/u/${threadPeer?.username || selectedUsername}`}
                  className="truncate text-[13px] font-bold text-white hover:underline"
                >
                  {threadPeer?.display_name || `@${selectedUsername}`}
                </Link>
                {threadPeer?.is_verified_publisher && (
                  <VerifiedBadge size="sm" label="" />
                )}
              </div>
              <p className="truncate text-[10.5px] text-blue-200/85">
                {formatLastSeen(threadOnline, threadLastSeen) ||
                  `@${threadPeer?.username || selectedUsername}`}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                <path
                  d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
                  fill="currentColor"
                  fillOpacity="0.16"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M8 12h.01M12 12h.01M16 12h.01"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <h2 className="text-[13px] font-bold uppercase tracking-wider text-foreground">
              Messages
            </h2>
            {totalUnread > 0 && (
              <span className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">
                {totalUnread}
              </span>
            )}
          </div>

          <Link
            href="/community"
            className="text-[12px] font-semibold text-brand hover:underline"
          >
            View all &rarr;
          </Link>
        </div>
      )}

      {/* Body */}
      {!isAuthenticated ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
            <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
              <path
                d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <h3 className="mt-3 text-[14px] font-bold text-foreground">
            Trader Direct Messages
          </h3>
          <p className="mt-1 text-[12.5px] text-muted">
            Sign in to chat directly with verified traders, share setups, and discuss market levels.
          </p>
          <Link
            href="/login"
            className="mt-4 w-full rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark transition-colors"
          >
            Sign in to Chat
          </Link>
        </div>
      ) : selectedUsername ? (
        /* Active Conversation Thread */
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto bg-surface-alt/50 p-3.5 space-y-2.5">
            {threadLoading && messages.length === 0 ? (
              <p className="py-8 text-center text-[12px] text-muted">
                Loading messages...
              </p>
            ) : messages.length === 0 ? (
              <div className="py-8 text-center px-3">
                <p className="text-[13px] font-semibold text-foreground">
                  Start chatting with {threadPeer?.display_name || `@${selectedUsername}`}
                </p>
                <p className="mt-1 text-[11.5px] text-muted">
                  Send your first message below.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const mine = m.sender_id === user?.user_id;
                return (
                  <div
                    key={m.message_id}
                    className={`flex flex-col ${mine ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[12.5px] leading-snug shadow-2xs ${
                        mine
                          ? "bg-brand text-white rounded-br-sm"
                          : "border border-line bg-surface text-foreground rounded-bl-sm"
                      }`}
                    >
                      {m.body}
                    </div>
                    <span className="mt-0.5 px-1 text-[10px] text-muted">
                      {shortTime(m.created_at)}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="flex items-center gap-2 border-t border-line bg-surface p-3"
          >
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message ${threadPeer?.display_name || selectedUsername}...`}
              maxLength={1000}
              className="flex-1 rounded-xl border border-line bg-surface-alt px-3.5 py-2 text-[12.5px] text-foreground placeholder:text-muted focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !draft.trim()}
              aria-label="Send message"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
              </svg>
            </button>
          </form>
        </div>
      ) : (
        /* Conversation List */
        <>
          <div className="border-b border-line px-3 py-2.5">
            <input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter conversations..."
              className="w-full rounded-lg border border-line bg-surface-alt px-3 py-1.5 text-[12px] text-foreground placeholder:text-muted focus:border-brand focus:outline-none"
            />
          </div>

          <div className="flex-1 divide-y divide-line overflow-y-auto">
            {loading && conversations.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-3.5">
                  <div className="h-9 w-9 animate-pulse rounded-full bg-surface-sunken" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-3.5 w-24 animate-pulse rounded bg-surface-sunken" />
                    <div className="h-3 w-36 animate-pulse rounded bg-surface-sunken" />
                  </div>
                </div>
              ))
            ) : filteredConversations.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <p className="text-[13px] font-semibold text-foreground">
                  No messages yet
                </p>
                <p className="mt-1 text-[12px] text-muted">
                  Click &ldquo;Message&rdquo; on any trader in the feed or visit Community to start chatting.
                </p>
              </div>
            ) : (
              filteredConversations.map((c) => (
                <button
                  key={c.conversation_id}
                  type="button"
                  onClick={() => openThread(c.peer.username)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-alt cursor-pointer"
                >
                  <div className="relative shrink-0">
                    <span
                      className="grid h-9 w-9 place-items-center rounded-full text-[11px] font-bold"
                      style={{
                        background: avatarTint(
                          c.peer.avatar_seed || c.peer.username,
                        ),
                        color: avatarInk(c.peer.avatar_seed || c.peer.username),
                      }}
                    >
                      {initials(c.peer.display_name)}
                    </span>
                    {c.is_online && (
                      <span
                        title="Online"
                        className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-surface"
                      />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="truncate text-[13px] font-bold text-foreground">
                          {c.peer.display_name}
                        </span>
                        {c.peer.is_verified_publisher && (
                          <VerifiedBadge size="sm" label="" />
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] text-muted">
                        {shortTime(c.last_message_at)}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <p className="truncate text-[12px] text-ink-soft">
                        {c.last_message || "Start chatting..."}
                      </p>
                      {c.unread_count > 0 ? (
                        <span className="grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
                          {c.unread_count}
                        </span>
                      ) : c.is_online ? (
                        <span className="shrink-0 text-[10px] font-semibold text-profit">
                          Online
                        </span>
                      ) : c.last_seen_at ? (
                        <span className="shrink-0 text-[10px] text-muted">
                          {formatLastSeen(false, c.last_seen_at)?.replace("Last seen ", "")}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Primary Open Chat CTA */}
          <div className="border-t border-line p-3.5">
            {onOpenFullChat ? (
              <button
                type="button"
                onClick={onOpenFullChat}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark transition-colors cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path
                    d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                Open Chat
              </button>
            ) : (
              <Link
                href="/community"
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark transition-colors"
              >
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
                  <path
                    d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                Open Chat
              </Link>
            )}
          </div>
        </>
      )}
    </section>
  );
}
