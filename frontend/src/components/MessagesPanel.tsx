"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useAuth } from "@/components/AuthProvider";
import { AvatarCropModal } from "@/components/AvatarCropModal";
import {
  ConnectionStatusBar,
  EditBanner,
  EmojiPickerPopover,
  MediaPreviewScreen,
  MentionPickerPopover,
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
import { GroupCreateModal } from "@/components/GroupCreateModal";
import { GroupInfoModal } from "@/components/GroupInfoModal";
import { GroupPublishPnlModal } from "@/components/GroupPublishPnlModal";
import { VerifiedCumulativePnlPill } from "@/components/PnlStatsDisplay";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { mediaApi, messagesApi, socialApi } from "@/lib/api";
import {
  generateClientMsgId,
  loadOutbox,
  loadThreadCache,
  removeOutboxItem,
  saveThreadCache,
  upsertOutboxItem,
} from "@/lib/chatStorage";
import { avatarInk, avatarTint, initials } from "@/lib/format";
import type {
  ConversationPreview,
  DirectMessage,
  GroupMember,
  PnlAggregateStats,
  PublicUser,
} from "@/lib/types";
import { type ChatWsEvent, useChatSocket } from "@/lib/useChatSocket";

interface MessagesPanelProps {
  activeChatUsername?: string | null;
  activeConversationId?: string | null;
  onSelectChat?: (username: string | null) => void;
  onSelectConversation?: (conversationId: string | null) => void;
  onOpenFullChat?: () => void;
  singleUserMode?: boolean;
  fullScreenMobile?: boolean;
  onThreadChange?: (inThread: boolean) => void;
  onRegisterBackHandler?: (fn: () => boolean) => void;
}

function shortTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}d`;
}

function formatLastSeen(
  isOnline?: boolean,
  lastSeenAt?: string | null,
): string | null {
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
  activeConversationId,
  onSelectChat,
  onSelectConversation,
  onOpenFullChat,
  singleUserMode = false,
  fullScreenMobile = false,
  onThreadChange,
  onRegisterBackHandler,
}: MessagesPanelProps) {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const [conversations, setConversations] = useState<ConversationPreview[]>([]);
  const [totalUnread, setTotalUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const [traderSearchResults, setTraderSearchResults] = useState<PublicUser[]>([]);
  const [searchingTraders, setSearchingTraders] = useState(false);
  const [listFilter, setListFilter] = useState<"all" | "unread" | "groups">("all");
  const [groupModalOpen, setGroupModalOpen] = useState(false);

  // Active thread: either by conversationId (DM or Group) or by username (DM)
  const [internalUsername, setInternalUsername] = useState<string | null>(
    activeChatUsername ?? null,
  );
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const effectiveConvId =
    activeConversationId !== undefined ? activeConversationId : selectedConvId;
  const selectedUsername =
    activeChatUsername !== undefined ? activeChatUsername : internalUsername;

  const [threadType, setThreadType] = useState<"dm" | "group">("dm");
  const [threadTitle, setThreadTitle] = useState<string | null>(null);
  const [threadDescription, setThreadDescription] = useState<string | null>(null);
  const [threadAvatar, setThreadAvatar] = useState<string | null>(null);
  const [isAnnouncement, setIsAnnouncement] = useState(false);
  const [postPermission, setPostPermission] = useState<
    "everyone" | "admins" | "selected"
  >("everyone");
  const [canUserSend, setCanUserSend] = useState(true);
  const [isGroupAdmin, setIsGroupAdmin] = useState(false);
  const [threadCreatedAt, setThreadCreatedAt] = useState<string | null>(null);
  const [threadPnlStats, setThreadPnlStats] = useState<PnlAggregateStats | null>(null);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [publishPnlOpen, setPublishPnlOpen] = useState(false);
  const [autoSyncBroker, setAutoSyncBroker] = useState<string | null>(null);
  const [threadPeer, setThreadPeer] = useState<PublicUser | null>(null);
  const [threadMembers, setThreadMembers] = useState<GroupMember[]>([]);
  const [threadOnline, setThreadOnline] = useState(false);
  const [threadLastSeen, setThreadLastSeen] = useState<string | null>(null);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [loadedThreadKey, setLoadedThreadKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [threadLoading, setThreadLoading] = useState(false);
  const [threadError, setThreadError] = useState(false);
  const skipNextAutoScrollRef = useRef(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadingGroupAvatar, setUploadingGroupAvatar] = useState(false);
  const [groupCropFile, setGroupCropFile] = useState<File | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [modalSize, setModalSize] = useState({ w: 780, h: 620 });
  const [stagedMedia, setStagedMedia] = useState<StagedMedia | null>(null);
  const [replyTo, setReplyTo] = useState<DirectMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<DirectMessage | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<DirectMessage | null>(null);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const chatMenuRef = useRef<HTMLDivElement>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!draft && composerInputRef.current) {
      composerInputRef.current.style.height = "auto";
      composerInputRef.current.style.overflowY = "hidden";
    }
  }, [draft]);

  // Tell service worker which conversation is actively open so it suppresses push notifications
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.controller?.postMessage({
      type: "ACTIVE_CHAT",
      conversationId: activeConvId || null,
    });
    return () => {
      navigator.serviceWorker.controller?.postMessage({
        type: "ACTIVE_CHAT",
        conversationId: null,
      });
    };
  }, [activeConvId]);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);
  const messagesListRef = useRef<HTMLDivElement>(null);
  const isInitialThreadLoadRef = useRef(true);
  const failedPayloadsRef = useRef<
    Map<
      string,
      {
        body: string;
        reply_to_id?: string | null;
        convId: string | null;
        username: string | null;
      }
    >
  >(new Map());

  const loadConversations = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const res = await messagesApi.conversations(40);
      setConversations(res.conversations);
      setTotalUnread(res.total_unread);
      try {
        window.localStorage.setItem(
          "netpnl_chats_cache_v1",
          JSON.stringify({
            conversations: res.conversations,
            totalUnread: res.total_unread,
          }),
        );
      } catch {
        // Ignore storage errors
      }
    } catch {
      // Ignore if offline
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    const t = setTimeout(() => {
      try {
        const raw = window.localStorage.getItem("netpnl_chats_cache_v1");
        if (raw) {
          const parsed = JSON.parse(raw) as {
            conversations?: ConversationPreview[];
            totalUnread?: number;
          };
          if (parsed.conversations && parsed.conversations.length > 0) {
            setConversations((prev) =>
              prev.length === 0 ? parsed.conversations! : prev,
            );
          }
          if (typeof parsed.totalUnread === "number") {
            setTotalUnread((prev) => (prev === 0 ? parsed.totalUnread! : prev));
          }
        }
      } catch {
        // Ignore cache errors
      }
      void loadConversations();
    }, 0);
    const interval = setInterval(() => {
      if (!document.hidden) void loadConversations();
    }, 30_000);
    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [authLoading, isAuthenticated, loadConversations]);

  useEffect(() => {
    const q = filterQuery.trim();
    if (!isAuthenticated || q.length < 2) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setSearchingTraders(true);
      socialApi
        .search(q, 10)
        .then((res) => {
          if (!cancelled) {
            setTraderSearchResults(res.traders ?? []);
          }
        })
        .catch(() => {
          if (!cancelled) setTraderSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingTraders(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filterQuery, isAuthenticated]);

  const activeThreadKey = effectiveConvId || selectedUsername || null;

  useEffect(() => {
    isInitialThreadLoadRef.current = true;
  }, [activeThreadKey]);

  // If returning from broker OAuth inside a group's Publish P&L dialog, reopen that group & auto-sync
  useEffect(() => {
    if (!isAuthenticated || typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem("netpnl.broker_return_context");
      if (!raw) return;
      const ctx = JSON.parse(raw) as {
        conversationId?: string;
        broker?: string;
      };
      if (!ctx.conversationId) return;
      window.sessionStorage.removeItem("netpnl.broker_return_context");
      void Promise.resolve().then(() => {
        setSelectedConvId(ctx.conversationId!);
        setAutoSyncBroker(ctx.broker || "upstox");
        setPublishPnlOpen(true);
      });
    } catch {
      // Ignore
    }
  }, [isAuthenticated]);

  // Hydrate cached messages instantly for slow/flaky networks
  useEffect(() => {
    if (!user?.user_id || !activeThreadKey) return;
    const cached = loadThreadCache(user.user_id, activeThreadKey);
    if (cached.length > 0 && isInitialThreadLoadRef.current) {
      setMessages(cached);
    }
    const pending = loadOutbox(user.user_id).filter(
      (o) =>
        (activeConvId && o.convId === activeConvId) ||
        (selectedUsername && o.username === selectedUsername),
    );
    if (pending.length > 0) {
      pending.forEach((o) => {
        failedPayloadsRef.current.set(o.client_msg_id, {
          body: o.body,
          reply_to_id: o.reply_to_id,
          convId: o.convId,
          username: o.username,
        });
      });
      setMessages((prev) => {
        const existingIds = new Set(
          prev.flatMap((m) => [m.message_id, m.client_msg_id ?? ""]).filter(Boolean),
        );
        const restored: DirectMessage[] = pending
          .filter((o) => !existingIds.has(o.client_msg_id))
          .map((o) => ({
            message_id: o.client_msg_id,
            client_msg_id: o.client_msg_id,
            conversation_id: o.convId ?? "",
            sender_id: user.user_id,
            sender_name: user.display_name,
            sender_username: user.username,
            body: o.body,
            message_type: "text",
            reply_to_id: o.reply_to_id ?? null,
            is_read: false,
            created_at: o.created_at,
            client_status: "failed",
          }));
        return restored.length > 0 ? [...prev, ...restored] : prev;
      });
    }
  }, [user?.user_id, user?.display_name, user?.username, activeThreadKey, activeConvId, selectedUsername]);

  // Persist latest real messages per thread for instant offline/slow loading
  useEffect(() => {
    if (!user?.user_id || !activeThreadKey || messages.length === 0) return;
    saveThreadCache(user.user_id, activeThreadKey, messages);
  }, [user?.user_id, activeThreadKey, messages]);

  const loadThread = useCallback(async () => {
    const key = effectiveConvId || selectedUsername || null;
    if (authLoading || !isAuthenticated || !key) return;
    setThreadError(false);
    try {
      const res = effectiveConvId
        ? await messagesApi.conversationThread(effectiveConvId, 40)
        : await messagesApi.threadWith(selectedUsername!, 40);
      setActiveConvId(res.conversation_id);
      if (typeof window !== "undefined") {
        (window as unknown as { NetPnLAndroid?: { clearChatNotification?: (id: string) => void } })
          .NetPnLAndroid?.clearChatNotification?.(res.conversation_id);
      }
      setLoadedThreadKey(key);
      setThreadType(res.type === "group" ? "group" : "dm");
      setThreadTitle(res.name ?? res.peer?.display_name ?? null);
      setThreadDescription(res.description ?? null);
      setThreadAvatar(res.avatar_url ?? res.peer?.avatar_url ?? null);
      setIsAnnouncement(Boolean(res.is_announcement));
      setPostPermission(res.post_permission ?? "everyone");
      setCanUserSend(res.can_current_user_send ?? true);
      setIsGroupAdmin(Boolean(res.is_current_user_admin));
      setThreadCreatedAt(res.created_at ?? null);
      setThreadPnlStats(res.pnl_stats ?? null);
      setThreadPeer(res.peer ?? null);
      setThreadMembers(res.members ?? []);
      setThreadOnline(Boolean(res.is_online));
      setThreadLastSeen(res.last_seen_at ?? null);
      if (isInitialThreadLoadRef.current) {
        setMessages(res.messages);
        setHasMore(Boolean(res.has_more));
        isInitialThreadLoadRef.current = false;
        requestAnimationFrame(() => {
          if (messagesListRef.current) {
            messagesListRef.current.scrollTop = messagesListRef.current.scrollHeight;
          }
        });
      } else {
        setMessages((prev) => mergeLatestMessages(prev, res.messages));
      }
      void loadConversations();
    } catch {
      setLoadedThreadKey(key);
      if (isInitialThreadLoadRef.current) {
        setThreadError(true);
      }
    } finally {
      setThreadLoading(false);
    }
  }, [authLoading, isAuthenticated, effectiveConvId, selectedUsername, loadConversations]);

  // Load selected thread (by conversationId OR username)
  useEffect(() => {
    if (authLoading || !isAuthenticated || !activeThreadKey) return;
    const t = setTimeout(() => {
      void loadThread();
    }, 0);
    const interval = setInterval(() => {
      if (!document.hidden) void loadThread();
    }, 25_000);

    return () => {
      clearTimeout(t);
      clearInterval(interval);
    };
  }, [authLoading, isAuthenticated, activeThreadKey, loadThread]);

  const sendEventRef = useRef<(payload: Record<string, unknown>) => boolean>(
    () => false,
  );

  const handleWsEvent = useCallback(
    (data: ChatWsEvent) => {
      if (data.type === "new_message" && data.message) {
        const incoming = data.message as DirectMessage;
        if (activeConvId && data.conversation_id === activeConvId) {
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
            !document.hidden
          ) {
            const sentViaWs = sendEventRef.current({
              type: "mark_read",
              conversation_id: activeConvId,
            });
            if (!sentViaWs) {
              void messagesApi.markRead(activeConvId).catch(() => {});
            }
          }
        }
        void loadConversations();
      } else if (
        data.type === "message_edited" &&
        activeConvId &&
        data.conversation_id === activeConvId &&
        data.message
      ) {
        const edited = data.message as DirectMessage;
        setMessages((prev) =>
          prev.map((m) => (m.message_id === edited.message_id ? edited : m)),
        );
        void loadConversations();
      } else if (
        data.type === "message_deleted" &&
        activeConvId &&
        data.conversation_id === activeConvId &&
        typeof data.message_id === "string"
      ) {
        setMessages((prev) =>
          prev.filter((m) => m.message_id !== data.message_id),
        );
        void loadConversations();
      } else if (
        data.type === "group_updated" &&
        activeConvId &&
        data.conversation_id === activeConvId
      ) {
        void loadThread();
      } else if (
        data.type === "messages_read" &&
        activeConvId &&
        data.conversation_id === activeConvId &&
        data.reader_id !== user?.user_id
      ) {
        setMessages((prev) =>
          prev.map((m) =>
            m.sender_id === user?.user_id ? { ...m, is_read: true } : m,
          ),
        );
      }
    },
    [activeConvId, user?.user_id, loadConversations, loadThread],
  );

  const retryFailedOutbox = useCallback(async () => {
    const uid = user?.user_id;
    const persisted = uid ? loadOutbox(uid) : [];
    const queue: Array<{
      clientMsgId: string;
      body: string;
      reply_to_id?: string | null;
      convId: string | null;
      username: string | null;
    }> = [];
    const seen = new Set<string>();

    for (const item of persisted) {
      seen.add(item.client_msg_id);
      queue.push({
        clientMsgId: item.client_msg_id,
        body: item.body,
        reply_to_id: item.reply_to_id,
        convId: item.convId,
        username: item.username,
      });
    }
    for (const [tempId, payload] of Array.from(failedPayloadsRef.current.entries())) {
      if (!seen.has(tempId)) {
        queue.push({ clientMsgId: tempId, ...payload });
      }
    }

    for (const payload of queue) {
      const tempId = payload.clientMsgId;
      if (!payload.convId && !payload.username) continue;
      setMessages((prev) =>
        prev.map((m) =>
          m.message_id === tempId || m.client_msg_id === tempId
            ? { ...m, client_status: "sending" }
            : m,
        ),
      );
      try {
        const req = {
          body: payload.body,
          reply_to_id: payload.reply_to_id ?? undefined,
          client_msg_id: tempId,
        };
        const sent = payload.convId
          ? await messagesApi.sendToConversation(payload.convId, req)
          : await messagesApi.sendTo(payload.username!, req);
        failedPayloadsRef.current.delete(tempId);
        if (uid) removeOutboxItem(uid, tempId);
        setMessages((prev) => {
          const withoutTemp = prev.filter(
            (m) => m.message_id !== tempId && m.client_msg_id !== tempId,
          );
          return withoutTemp.some((m) => m.message_id === sent.message_id)
            ? withoutTemp
            : mergeLatestMessages(withoutTemp, [sent]);
        });
        void loadConversations();
      } catch {
        setMessages((prev) =>
          prev.map((m) =>
            m.message_id === tempId || m.client_msg_id === tempId
              ? { ...m, client_status: "failed" }
              : m,
          ),
        );
      }
    }
  }, [user?.user_id, loadConversations]);

  const handleResync = useCallback(() => {
    void loadConversations();
    if (activeThreadKey) {
      void loadThread();
    }
    if (failedPayloadsRef.current.size > 0) {
      void retryFailedOutbox();
    }
  }, [loadConversations, activeThreadKey, loadThread, retryFailedOutbox]);

  const { connectionState, sendEvent } = useChatSocket({
    enabled: isAuthenticated,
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
  }, [messages.length, effectiveConvId, selectedUsername]);

  async function loadOlderMessages() {
    const oldest = messages[0];
    const el = messagesListRef.current;
    if (!oldest || !hasMore || loadingOlder || !el) return;
    setLoadingOlder(true);
    const prevHeight = el.scrollHeight;
    try {
      const res = effectiveConvId
        ? await messagesApi.conversationThread(effectiveConvId, 40, oldest.created_at)
        : await messagesApi.threadWith(selectedUsername!, 40, oldest.created_at);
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
    if (!expanded) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setExpanded(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [expanded]);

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
    const stored = failedPayloadsRef.current.get(msg.message_id);
    const convId = stored?.convId ?? activeConvId;
    const username = stored?.username ?? selectedUsername;
    if (!convId && !username) return;
    const req = {
      body: stored?.body ?? msg.body,
      reply_to_id: (stored?.reply_to_id ?? msg.reply_to_id) ?? undefined,
      client_msg_id: msg.client_msg_id ?? msg.message_id,
    };
    setMessages((prev) =>
      prev.map((m) =>
        m.message_id === msg.message_id ? { ...m, client_status: "sending" } : m,
      ),
    );
    try {
      const sent = convId
        ? await messagesApi.sendToConversation(convId, req)
        : await messagesApi.sendTo(username!, req);
      failedPayloadsRef.current.delete(msg.message_id);
      if (user?.user_id) removeOutboxItem(user.user_id, req.client_msg_id);
      setMessages((prev) => {
        const withoutTemp = prev.filter((m) => m.message_id !== msg.message_id);
        return withoutTemp.some((m) => m.message_id === sent.message_id)
          ? withoutTemp
          : mergeLatestMessages(withoutTemp, [sent]);
      });
      void loadConversations();
    } catch {
      setMessages((prev) =>
        prev.map((m) =>
          m.message_id === msg.message_id ? { ...m, client_status: "failed" } : m,
        ),
      );
    }
  }

  async function submitMessage() {
    const trimmed = draft.trim();
    if ((!trimmed && !stagedMedia) || sending || uploading) return;
    setMediaError(null);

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
        void loadConversations();
      } catch (err) {
        setMediaError(
          err instanceof Error ? err.message : "Failed to edit message.",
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
      const targetConvId = activeConvId;
      const targetUsername = selectedUsername;
      const createdAt = new Date().toISOString();
      const optimistic: DirectMessage = {
        message_id: tempId,
        client_msg_id: tempId,
        conversation_id: targetConvId ?? "",
        sender_id: user.user_id,
        sender_name: user.display_name,
        sender_username: user.username,
        body: trimmed,
        message_type: "text",
        reply_to_id: replyId,
        is_read: false,
        created_at: createdAt,
        client_status: "sending",
      };
      upsertOutboxItem(user.user_id, {
        client_msg_id: tempId,
        convId: targetConvId,
        username: targetUsername,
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
        composerInputRef.current?.focus({ preventScroll: true });
      });

      try {
        const req = {
          body: trimmed,
          reply_to_id: replyId ?? undefined,
          client_msg_id: tempId,
        };
        const sent = targetConvId
          ? await messagesApi.sendToConversation(targetConvId, req)
          : await messagesApi.sendTo(targetUsername!, req);
        removeOutboxItem(user.user_id, tempId);
        setMessages((prev) => {
          const withoutTemp = prev.filter(
            (m) => m.message_id !== tempId && m.client_msg_id !== tempId,
          );
          return withoutTemp.some((m) => m.message_id === sent.message_id)
            ? withoutTemp
            : mergeLatestMessages(withoutTemp, [sent]);
        });
        void loadConversations();
      } catch {
        upsertOutboxItem(user.user_id, {
          client_msg_id: tempId,
          convId: targetConvId,
          username: targetUsername,
          body: trimmed,
          reply_to_id: replyId,
          created_at: createdAt,
          status: "failed",
          attempts: 1,
        });
        failedPayloadsRef.current.set(tempId, {
          body: trimmed,
          reply_to_id: replyId,
          convId: targetConvId,
          username: targetUsername,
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
      const payload = {
        body: trimmed,
        ...(mediaPayload ?? {}),
        reply_to_id: replyTo?.message_id,
      };
      const sent = activeConvId
        ? await messagesApi.sendToConversation(activeConvId, payload)
        : await messagesApi.sendTo(selectedUsername!, payload);
      setMessages((prev) =>
        prev.some((m) => m.message_id === sent.message_id)
          ? prev
          : mergeLatestMessages(prev, [sent]),
      );
      setDraft("");
      clearStagedMedia();
      setReplyTo(null);
      void loadConversations();
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : "Failed to send message.",
      );
    } finally {
      setUploading(false);
      setSending(false);
    }
  }

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    void submitMessage();
  }

  async function handleFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setMediaError(null);
    try {
      const staged = await stageChatMedia(file);
      clearStagedMedia();
      setStagedMedia(staged);
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : "Could not attach media.");
    }
  }

  function openConversation(c: ConversationPreview) {
    setMediaError(null);
    setReplyTo(null);
    setEditingMessage(null);
    setMessages([]);
    setThreadTitle(c.name || c.peer?.display_name || null);
    setThreadAvatar(c.avatar_url || c.peer?.avatar_url || null);
    setThreadPeer(c.peer ?? null);
    setThreadLoading(true);
    setSelectedConvId(c.conversation_id);
    setInternalUsername(c.peer?.username ?? null);
    onSelectChat?.(c.peer?.username ?? null);
    onSelectConversation?.(c.conversation_id);
  }

  function backToList() {
    setMediaError(null);
    setReplyTo(null);
    setEditingMessage(null);
    clearStagedMedia();
    setMessages([]);
    setThreadTitle(null);
    setThreadAvatar(null);
    setThreadPeer(null);
    setThreadMembers([]);
    setSelectedConvId(null);
    setInternalUsername(null);
    setActiveConvId(null);
    onSelectChat?.(null);
    onSelectConversation?.(null);
  }

  function handleGroupAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !activeConvId) return;
    if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
      setMediaError("Please choose an image under 10 MB.");
      return;
    }
    setMediaError(null);
    setGroupCropFile(file);
  }

  async function confirmGroupAvatarCrop(croppedFile: File) {
    if (!activeConvId) return;
    setUploadingGroupAvatar(true);
    setMediaError(null);
    try {
      const uploaded = await mediaApi.presignAndUpload(croppedFile);
      const updated = await messagesApi.updateGroup(activeConvId, {
        avatar_url: uploaded.media_url,
      });
      setThreadAvatar(updated.avatar_url ?? uploaded.media_url);
      setGroupCropFile(null);
      void loadConversations();
    } catch (err) {
      setMediaError(
        err instanceof Error ? err.message : "Could not update group photo.",
      );
    } finally {
      setUploadingGroupAvatar(false);
    }
  }

  const filteredConversations = conversations.filter((c) => {
    if (listFilter === "unread" && c.unread_count === 0) return false;
    if (listFilter === "groups" && c.type !== "group") return false;
    const q = filterQuery.trim().toLowerCase();
    if (!q) return true;
    const label = (c.name || c.peer?.display_name || "").toLowerCase();
    const handle = (c.peer?.username || "").toLowerCase();
    return label.includes(q) || handle.includes(q);
  });

  const inActiveThread =
    isAuthenticated && Boolean(effectiveConvId || selectedUsername);

  useEffect(() => {
    onThreadChange?.(inActiveThread);
  }, [inActiveThread, onThreadChange]);

  useEffect(() => {
    if (!chatMenuOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (chatMenuRef.current && !chatMenuRef.current.contains(e.target as Node)) {
        setChatMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [chatMenuOpen]);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    onRegisterBackHandler(() => {
      if (selectedMessage) {
        setSelectedMessage(null);
        return true;
      }
      if (chatMenuOpen) {
        setChatMenuOpen(false);
        return true;
      }
      if (groupInfoOpen) {
        setGroupInfoOpen(false);
        return true;
      }
      if (publishPnlOpen) {
        setPublishPnlOpen(false);
        return true;
      }
      if (inActiveThread && !singleUserMode) {
        setSelectedConvId(null);
        setActiveConvId(null);
        setLoadedThreadKey(null);
        setMessages([]);
        onSelectChat?.(null);
        onSelectConversation?.(null);
        return true;
      }
      return false;
    });
  }, [
    onRegisterBackHandler,
    selectedMessage,
    chatMenuOpen,
    groupInfoOpen,
    publishPnlOpen,
    inActiveThread,
    singleUserMode,
    onSelectChat,
    onSelectConversation,
  ]);

  const currentThreadKey = effectiveConvId || selectedUsername || null;
  const isStaleThread =
    Boolean(currentThreadKey) && loadedThreadKey !== currentThreadKey;

  const onlineMembersCount = threadMembers.filter(
    (m) => m.is_online && m.user.user_id !== user?.user_id,
  ).length;

  const mentionMatch =
    threadType === "group" && canUserSend
      ? draft.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/)
      : null;
  const mentionQuery = mentionMatch ? mentionMatch[1].toLowerCase() : null;
  const mentionCandidates =
    mentionQuery !== null
      ? threadMembers
          .filter((m) => {
            if (m.user.user_id === user?.user_id) return false;
            if (!mentionQuery) return true;
            return (
              m.user.username.toLowerCase().includes(mentionQuery) ||
              m.user.display_name.toLowerCase().includes(mentionQuery)
            );
          })
          .slice(0, 6)
      : [];
  const safeMentionIndex =
    mentionCandidates.length > 0
      ? Math.min(mentionIndex, mentionCandidates.length - 1)
      : 0;

  function insertMention(username: string) {
    setDraft((prev) =>
      prev.replace(/(^|\s)@[a-zA-Z0-9_]*$/, `$1@${username} `),
    );
    setMentionIndex(0);
    composerInputRef.current?.focus();
  }

  const expandIcon = expanded ? (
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
  );

  const panelNode = (
    <section
      style={
        expanded
          ? {
              width: `min(${modalSize.w}px, calc(100vw - 24px))`,
              height: `min(${modalSize.h}px, calc(100vh - 24px))`,
            }
          : undefined
      }
      className={`${fullScreenMobile ? "relative flex h-full w-full flex-col overflow-hidden bg-surface" : `card relative flex flex-col overflow-hidden ${
        expanded
          ? "shadow-2xl"
          : inActiveThread
            ? "h-[calc(100dvh-15rem)] min-h-[340px] max-h-[540px]"
            : "h-[calc(100dvh-11rem)] min-h-[440px] max-h-[680px]"
      }`}`}
    >
      {expanded && (
        <ResizeHandles
          size={modalSize}
          onResize={setModalSize}
          minW={360}
          minH={380}
          mode="centered"
        />
      )}
      {/* Header */}
      {inActiveThread && selectedMessage ? (
        <div className="flex items-center justify-between gap-2 bg-[#0B1F44] px-3 py-2.5 sm:px-3.5 sm:py-3 text-white">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelectedMessage(null)}
              aria-label="Clear message selection"
              className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5">
                <path
                  d="M15 18l-6-6 6-6"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <span className="text-[15px] font-bold">1</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const msg = selectedMessage;
                setSelectedMessage(null);
                setEditingMessage(null);
                setReplyTo(msg);
                setTimeout(() => composerInputRef.current?.focus(), 40);
              }}
              aria-label="Reply"
              title="Reply"
              className="grid h-9 w-9 place-items-center rounded-full text-[16px] text-white hover:bg-white/15 cursor-pointer"
            >
              ↩
            </button>
            {selectedMessage.body?.trim() && (
              <button
                type="button"
                onClick={async () => {
                  const text = selectedMessage.body || "";
                  setSelectedMessage(null);
                  try {
                    await navigator.clipboard.writeText(text);
                  } catch {
                    // Ignore
                  }
                }}
                aria-label="Copy"
                title="Copy"
                className="grid h-9 w-9 place-items-center rounded-full text-[15px] text-white hover:bg-white/15 cursor-pointer"
              >
                📋
              </button>
            )}
            {selectedMessage.sender_id === user?.user_id && !selectedMessage.client_status && (
              <button
                type="button"
                onClick={() => {
                  const msg = selectedMessage;
                  setSelectedMessage(null);
                  setReplyTo(null);
                  clearStagedMedia();
                  setEditingMessage(msg);
                  setDraft(msg.body || "");
                  setTimeout(() => composerInputRef.current?.focus(), 40);
                }}
                aria-label="Edit"
                title="Edit"
                className="grid h-9 w-9 place-items-center rounded-full text-[15px] text-white hover:bg-white/15 cursor-pointer"
              >
                ✎
              </button>
            )}
            {(selectedMessage.sender_id === user?.user_id ||
              (threadType === "group" && isGroupAdmin)) &&
              !selectedMessage.client_status && (
                <button
                  type="button"
                  onClick={async () => {
                    const msg = selectedMessage;
                    setSelectedMessage(null);
                    try {
                      await messagesApi.deleteMessage(msg.message_id);
                      setMessages((prev) =>
                        prev.filter((x) => x.message_id !== msg.message_id),
                      );
                      void loadConversations();
                    } catch {
                      setMediaError("Could not delete message.");
                    }
                  }}
                  aria-label="Delete"
                  title="Delete"
                  className="grid h-9 w-9 place-items-center rounded-full text-[15px] text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                >
                  🗑
                </button>
              )}
          </div>
        </div>
      ) : inActiveThread ? (
        <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-3 py-2.5 sm:px-3.5 sm:py-3 text-white">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {!singleUserMode && (
              <button
                type="button"
                onClick={backToList}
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
              {threadType === "group" ? (
                <>
                  {isGroupAdmin && (
                    <input
                      ref={groupAvatarInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleGroupAvatarChange}
                      className="hidden"
                    />
                  )}
                  <button
                    type="button"
                    disabled={uploadingGroupAvatar}
                    onClick={() =>
                      isGroupAdmin
                        ? groupAvatarInputRef.current?.click()
                        : setGroupInfoOpen(true)
                    }
                    title={isGroupAdmin ? "Change group photo" : "Group info"}
                    className="group/avatar relative block cursor-pointer"
                  >
                    {threadAvatar ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={threadAvatar}
                        alt={threadTitle || "Group"}
                        className="h-8 w-8 rounded-full object-cover ring-2 ring-white/25"
                      />
                    ) : (
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-[#1D63ED] text-white ring-2 ring-white/25">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                          <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                        </svg>
                      </span>
                    )}
                    {isGroupAdmin && (
                      <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-[10px] text-white opacity-0 transition-opacity group-hover/avatar:opacity-100">
                        📷
                      </span>
                    )}
                  </button>
                </>
              ) : threadAvatar || threadPeer?.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={threadAvatar || threadPeer?.avatar_url || ""}
                  alt={threadPeer?.display_name || "Trader"}
                  className="h-8 w-8 rounded-full object-cover ring-2 ring-white/25"
                />
              ) : (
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
              )}
              {threadOnline && (
                <span
                  title="Online"
                  className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-400 ring-2 ring-[#0B1F44]"
                />
              )}
            </div>

            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="flex items-center gap-1 min-w-0">
                {threadType === "group" ? (
                  <button
                    type="button"
                    onClick={() => setGroupInfoOpen(true)}
                    className="flex w-full min-w-0 items-center gap-1.5 text-left cursor-pointer"
                  >
                    <span className="truncate text-[13px] font-bold text-white hover:underline">
                      {threadTitle || "Group Chat"}
                    </span>
                    {threadPnlStats && (
                      <VerifiedCumulativePnlPill
                        amount={threadPnlStats.cumulative_verified_pnl}
                        sharesCount={threadPnlStats.verified_shares_count}
                        compact
                        darkBg
                      />
                    )}
                  </button>
                ) : (
                  <Link
                    href={`/u/${threadPeer?.username || selectedUsername}`}
                    className="truncate text-[13px] font-bold text-white hover:underline"
                  >
                    {threadPeer?.display_name || `@${selectedUsername}`}
                  </Link>
                )}
                {threadPeer?.is_verified_publisher && (
                  <VerifiedBadge size="sm" label="" />
                )}
                {threadType !== "group" && (
                  <TraderTag tag={threadPeer?.trader_tag} size="xs" />
                )}
              </div>
              <p className="truncate text-[10.5px] text-blue-200/85">
                {threadType === "group"
                  ? `${isAnnouncement ? "📢 Announcements · " : ""}${threadMembers.length} members${
                      onlineMembersCount > 0
                        ? ` · ${onlineMembersCount} online`
                        : ""
                    }`
                  : formatLastSeen(threadOnline, threadLastSeen) ||
                    `@${threadPeer?.username || selectedUsername}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* WhatsApp-style Vertical Three Dots Menu */}
            <div ref={chatMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setChatMenuOpen((v) => !v)}
                aria-label="Chat options"
                title="Chat options"
                className="grid h-8 w-8 place-items-center rounded-full text-white hover:bg-white/15 transition-colors cursor-pointer"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5">
                  <circle cx="12" cy="5" r="1.8" />
                  <circle cx="12" cy="12" r="1.8" />
                  <circle cx="12" cy="19" r="1.8" />
                </svg>
              </button>

              {chatMenuOpen && (
                <div className="absolute right-0 top-full z-50 mt-1.5 w-44 overflow-hidden rounded-2xl border border-line bg-surface py-1 text-[13px] text-foreground shadow-xl">
                  {threadType === "group" && activeConvId && (
                    <button
                      type="button"
                      onClick={() => {
                        setChatMenuOpen(false);
                        setGroupInfoOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-surface-alt cursor-pointer"
                    >
                      <span>ⓘ</span>
                      <span>Group Info</span>
                    </button>
                  )}
                  {threadType === "dm" && threadPeer?.username && (
                    <Link
                      href={`/u/${encodeURIComponent(threadPeer.username)}`}
                      onClick={() => setChatMenuOpen(false)}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-surface-alt"
                    >
                      <span>👤</span>
                      <span>View Profile</span>
                    </Link>
                  )}
                  {!fullScreenMobile && (
                    <button
                      type="button"
                      onClick={() => {
                        setChatMenuOpen(false);
                        setExpanded((v) => !v);
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left hover:bg-surface-alt cursor-pointer"
                    >
                      <span>{expanded ? "↙" : "↗"}</span>
                      <span>{expanded ? "Shrink chat" : "Enlarge chat"}</span>
                    </button>
                  )}
                  {activeConvId && (
                    <button
                      type="button"
                      onClick={async () => {
                        setChatMenuOpen(false);
                        const label =
                          threadType === "group"
                            ? threadTitle || "this group"
                            : threadPeer?.display_name || selectedUsername || "this chat";
                        if (
                          !window.confirm(
                            `Delete chat with ${label} from your chat list?`,
                          )
                        ) {
                          return;
                        }
                        await messagesApi.deleteConversation(activeConvId);
                        backToList();
                        void loadConversations();
                      }}
                      className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-loss hover:bg-loss-soft/50 cursor-pointer"
                    >
                      <span>🗑</span>
                      <span>Delete chat</span>
                    </button>
                  )}
                </div>
              )}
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

          <div className="flex items-center gap-2">
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => setGroupModalOpen(true)}
                className="rounded-lg bg-brand-soft px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-brand hover:text-white transition-colors cursor-pointer"
              >
                + Group
              </button>
            )}
            <Link
              href="/community"
              className="text-[12px] font-semibold text-brand hover:underline"
            >
              View all &rarr;
            </Link>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              title={expanded ? "Shrink chat list" : "Enlarge chat list"}
              aria-label={expanded ? "Shrink chat list" : "Enlarge chat list"}
              className="grid h-7 w-7 place-items-center rounded-lg border border-line bg-surface-alt text-ink-soft hover:border-brand/40 hover:text-foreground transition-colors cursor-pointer"
            >
              {expandIcon}
            </button>
          </div>
        </div>
      )}

      {/* Body */}
      {!isAuthenticated ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
            <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
              <path
                d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <h3 className="mt-3 text-[14px] font-bold text-foreground">
            Trader Direct &amp; Group Messages
          </h3>
          <p className="mt-1 text-[12.5px] text-muted">
            Explore trading communities, chat with traders, and share charts or 1-min video clips.
          </p>
          <div className="mt-4 flex w-full flex-col gap-2">
            <Link
              href="/login"
              className="w-full rounded-xl bg-brand px-4 py-2.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark transition-colors"
            >
              Sign in to Chat
            </Link>
            <Link
              href="/community"
              className="w-full rounded-xl border border-line bg-surface-alt px-4 py-2 text-[12.5px] font-semibold text-foreground hover:border-brand/40 transition-colors"
            >
              Explore Trading Communities
            </Link>
          </div>
        </div>
      ) : inActiveThread ? (
        /* Active Conversation Thread */
        <div className="relative flex flex-1 flex-col overflow-hidden">
          <ConnectionStatusBar state={connectionState} />
          {stagedMedia && (
            <MediaPreviewScreen
              staged={stagedMedia}
              caption={draft}
              onCaptionChange={setDraft}
              onSend={() => void submitMessage()}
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
            className="flex-1 overflow-y-auto bg-surface-alt/50 p-3.5 space-y-2.5"
          >
            {loadingOlder && (
              <p className="py-1 text-center text-[11px] text-muted">
                Loading older messages...
              </p>
            )}
            {(threadLoading && messages.length === 0) || isStaleThread ? (
              <p className="py-8 text-center text-[12px] text-muted">
                Loading messages...
              </p>
            ) : threadError && messages.length === 0 ? (
              <div className="py-8 text-center px-3 space-y-2">
                <p className="text-[12.5px] text-ink-soft">
                  Could not load messages.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    isInitialThreadLoadRef.current = true;
                    setThreadLoading(true);
                    void loadThread();
                  }}
                  className="rounded-xl bg-brand px-4 py-1.5 text-[12px] font-semibold text-white cursor-pointer"
                >
                  Tap to retry
                </button>
              </div>
            ) : messages.length === 0 ? (
              <div className="py-8 text-center px-3">
                <p className="text-[13px] font-semibold text-foreground">
                  Start chatting in {threadTitle || `@${selectedUsername}`}
                </p>
                <p className="mt-1 text-[11.5px] text-muted">
                  Send text, images, or short videos (up to 1 min).
                </p>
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
                      showSender={threadType === "group" && !sameSenderAsPrev}
                      compactTop={sameSenderAsPrev}
                      replyToMessage={
                        m.reply_to_id
                          ? messages.find((r) => r.message_id === m.reply_to_id) ??
                            null
                          : null
                      }
                      onReply={(msg) => {
                        setSelectedMessage(null);
                        setEditingMessage(null);
                        setReplyTo(msg);
                        setTimeout(() => composerInputRef.current?.focus(), 40);
                      }}
                      onEdit={(msg) => {
                        setSelectedMessage(null);
                        setReplyTo(null);
                        clearStagedMedia();
                        setEditingMessage(msg);
                        setDraft(msg.body || "");
                        setTimeout(() => composerInputRef.current?.focus(), 40);
                      }}
                      selected={selectedMessage?.message_id === m.message_id}
                      isNearBottom={idx >= messages.length - 2}
                      onLongPressSelect={(msg) =>
                        setSelectedMessage((prev) =>
                          prev?.message_id === msg.message_id ? null : msg,
                        )
                      }
                      canDelete={
                        m.sender_id === user?.user_id ||
                        (threadType === "group" && isGroupAdmin)
                      }
                      onDelete={async (msg) => {
                        try {
                          await messagesApi.deleteMessage(msg.message_id);
                          setMessages((prev) =>
                            prev.filter((x) => x.message_id !== msg.message_id),
                          );
                          void loadConversations();
                        } catch {
                          setMediaError("Could not delete message.");
                        }
                      }}
                      onRetry={(msg) => void retryMessage(msg)}
                      showReadReceipt={threadType === "dm"}
                      currentUsername={user?.username}
                    />
                  </div>
                );
              })
            )}

            {filterQuery.trim().length >= 2 && (() => {
              const existingUsernames = new Set(
                conversations
                  .map((c) => c.peer?.username?.toLowerCase())
                  .filter(Boolean) as string[],
              );
              const newTraders = traderSearchResults.filter(
                (tr) =>
                  tr.username !== user?.username &&
                  !existingUsernames.has(tr.username.toLowerCase()),
              );
              if (!searchingTraders && newTraders.length === 0) return null;
              return (
                <div className="bg-surface-alt/40">
                  <div className="px-3.5 py-2 text-[10.5px] font-bold uppercase tracking-wider text-muted">
                    {searchingTraders
                      ? "Searching all traders..."
                      : "Start New Chat"}
                  </div>
                  {newTraders.map((tr) => (
                    <button
                      key={`find-trader-${tr.user_id}`}
                      type="button"
                      onClick={() => {
                        setFilterQuery("");
                        setSelectedConvId(null);
                        setInternalUsername(tr.username);
                        onSelectChat?.(tr.username);
                        onSelectConversation?.(null);
                      }}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-alt cursor-pointer"
                    >
                      {tr.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={tr.avatar_url}
                          alt={tr.display_name}
                          className="h-9 w-9 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-bold"
                          style={{
                            background: avatarTint(tr.avatar_seed || tr.username),
                            color: avatarInk(tr.avatar_seed || tr.username),
                          }}
                        >
                          {initials(tr.display_name)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="truncate text-[13px] font-bold text-foreground">
                            {tr.display_name}
                          </span>
                          {tr.is_verified_publisher && (
                            <VerifiedBadge size="sm" label="" />
                          )}
                          <TraderTag tag={tr.trader_tag} size="xs" />
                        </div>
                        <span className="block truncate font-mono text-[11px] text-muted">
                          @{tr.username} · Tap to message
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>

          {mediaError && (
            <p className="border-t border-line bg-loss-soft px-3 py-1.5 text-[11.5px] font-medium text-loss">
              {mediaError}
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
          {mentionCandidates.length > 0 && (
            <MentionPickerPopover
              members={mentionCandidates}
              activeIndex={safeMentionIndex}
              onSelect={insertMention}
            />
          )}

          {threadType === "group" && !canUserSend ? (
            <div className="border-t border-line bg-surface-alt/70 px-4 py-3 text-center text-[12px] font-medium text-muted">
              {postPermission === "admins"
                ? "📢 Only admins can send messages in this channel."
                : "🔒 Only selected members and admins can send messages in this group."}
            </div>
          ) : (
            <>
              {threadType === "group" && activeConvId && (
                <div className="flex items-center justify-between border-t border-line bg-surface-alt/60 px-3 py-1.5">
                  <span className="text-[11px] text-muted">
                    Share your verified P&amp;L to this group
                  </span>
                  <button
                    type="button"
                    onClick={() => setPublishPnlOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-profit-soft px-2.5 py-1 text-[11px] font-bold text-profit hover:bg-profit hover:text-white transition-colors cursor-pointer"
                  >
                    📊 Publish P&amp;L
                  </button>
                </div>
              )}
              <form
                onSubmit={handleSend}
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
                <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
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
              ref={composerInputRef}
              rows={1}
              enterKeyHint="send"
              autoComplete="off"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setMentionIndex(0);
                const el = e.currentTarget;
                el.style.height = "auto";
                el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
                el.style.overflowY = el.scrollHeight > 128 ? "auto" : "hidden";
              }}
              onKeyDown={(e) => {
                if (mentionCandidates.length === 0) {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                  return;
                }
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setMentionIndex((i) => (i + 1) % mentionCandidates.length);
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setMentionIndex(
                    (i) =>
                      (i - 1 + mentionCandidates.length) %
                      mentionCandidates.length,
                  );
                } else if (e.key === "Enter" || e.key === "Tab") {
                  e.preventDefault();
                  const picked = mentionCandidates[safeMentionIndex];
                  if (picked) insertMention(picked.user.username);
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  setDraft((prev) => prev.replace(/@([a-zA-Z0-9_]*)$/, "$1"));
                }
              }}
              placeholder={
                stagedMedia
                  ? "Add a caption..."
                  : threadType === "group"
                    ? `Message ${threadTitle || "group"}...`
                    : `Message ${threadTitle || selectedUsername}...`
              }
              maxLength={1000}
              style={{ scrollbarWidth: "none" }}
              className="flex-1 min-w-0 max-h-32 resize-none overflow-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-xl border border-line bg-surface-alt px-3 py-2 text-[16px] sm:text-[12.5px] leading-5 text-foreground placeholder:text-muted placeholder:truncate focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              disabled={sending || uploading || (!draft.trim() && !stagedMedia)}
              aria-label="Send message"
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-white hover:bg-brand-dark disabled:opacity-45 cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
              </svg>
            </button>
          </form>
            </>
          )}
        </div>
      ) : (
        /* Conversation List */
        <>
          <div className="space-y-2 border-b border-line px-3 py-2.5">
            <input
              type="search"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Search chats or find any trader..."
              className="w-full rounded-lg border border-line bg-surface-alt px-3 py-1.5 text-[12px] text-foreground placeholder:text-muted focus:border-brand focus:outline-none"
            />
            <div className="flex items-center gap-1.5">
              {(
                [
                  { key: "all", label: "All" },
                  {
                    key: "unread",
                    label: totalUnread > 0 ? `Unread (${totalUnread})` : "Unread",
                  },
                  { key: "groups", label: "Groups" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setListFilter(tab.key)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                    listFilter === tab.key
                      ? "bg-brand text-white"
                      : "bg-surface-alt text-ink-soft hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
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
                  Click &ldquo;+ Group&rdquo; or message any trader to start chatting.
                </p>
              </div>
            ) : (
              filteredConversations.map((c) => {
                const isGroup = c.type === "group";
                const title = isGroup
                  ? c.name || "Group Chat"
                  : c.peer?.display_name || "Trader";
                return (
                  <div
                    key={c.conversation_id}
                    className="group/row flex items-center gap-1 pr-2 transition-colors hover:bg-surface-alt"
                  >
                  <button
                    type="button"
                    onClick={() => openConversation(c)}
                    className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      {isGroup ? (
                        c.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.avatar_url}
                            alt={title}
                            className="h-9 w-9 rounded-full object-cover"
                          />
                        ) : (
                          <span className="grid h-9 w-9 place-items-center rounded-full bg-brand-soft text-brand">
                            <svg
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              className="h-4.5 w-4.5"
                            >
                              <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                            </svg>
                          </span>
                        )
                      ) : c.peer?.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={c.peer.avatar_url}
                          alt={title}
                          className="h-9 w-9 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          className="grid h-9 w-9 place-items-center rounded-full text-[11px] font-bold"
                          style={{
                            background: avatarTint(
                              c.peer?.avatar_seed || c.peer?.username || "u",
                            ),
                            color: avatarInk(
                              c.peer?.avatar_seed || c.peer?.username || "u",
                            ),
                          }}
                        >
                          {initials(title)}
                        </span>
                      )}
                      {c.is_online && (
                        <span
                          title="Online"
                          className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-surface"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1 min-w-0">
                          <span className="truncate text-[13px] font-bold text-foreground">
                            {title}
                          </span>
                          {!isGroup && c.peer?.is_verified_publisher && (
                            <VerifiedBadge size="sm" label="" />
                          )}
                          {!isGroup && (
                            <TraderTag tag={c.peer?.trader_tag} size="xs" />
                          )}
                          {isGroup && (
                            <span className="shrink-0 rounded bg-surface-sunken px-1.5 py-0.5 text-[9.5px] font-semibold text-muted">
                              {c.is_announcement
                                ? "📢"
                                : c.post_permission === "admins"
                                  ? "🔒 "
                                  : ""}
                              {c.member_count ?? 2}
                            </span>
                          )}
                          {isGroup && (
                            <VerifiedCumulativePnlPill
                              amount={c.cumulative_verified_pnl ?? 0}
                              sharesCount={c.verified_shares_count ?? 0}
                              compact
                            />
                          )}
                        </div>
                        <span className="shrink-0 text-[11px] text-muted">
                          {shortTime(c.last_message_at)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="truncate text-[12px] text-ink-soft">
                          {isGroup && c.last_sender_name && c.last_message
                            ? `${c.last_sender_name}: ${c.last_message}`
                            : c.last_message || "Start chatting..."}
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
                            {formatLastSeen(false, c.last_seen_at)?.replace(
                              "Last seen ",
                              "",
                            )}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                  </div>
                );
              })
            )}

            {filterQuery.trim().length >= 2 && (() => {
              const existingUsernames = new Set(
                conversations
                  .map((c) => c.peer?.username?.toLowerCase())
                  .filter(Boolean) as string[],
              );
              const newTraders = traderSearchResults.filter(
                (tr) =>
                  tr.username !== user?.username &&
                  !existingUsernames.has(tr.username.toLowerCase()),
              );
              if (!searchingTraders && newTraders.length === 0) return null;
              return (
                <div className="bg-surface-alt/40">
                  <div className="px-3.5 py-2 text-[10.5px] font-bold uppercase tracking-wider text-muted">
                    {searchingTraders
                      ? "Searching all traders..."
                      : "Start New Chat"}
                  </div>
                  {newTraders.map((tr) => (
                    <button
                      key={`find-trader-${tr.user_id}`}
                      type="button"
                      onClick={() => {
                        setFilterQuery("");
                        setSelectedConvId(null);
                        setInternalUsername(tr.username);
                        onSelectChat?.(tr.username);
                        onSelectConversation?.(null);
                      }}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-surface-alt cursor-pointer"
                    >
                      {tr.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={tr.avatar_url}
                          alt={tr.display_name}
                          className="h-9 w-9 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <span
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-bold"
                          style={{
                            background: avatarTint(tr.avatar_seed || tr.username),
                            color: avatarInk(tr.avatar_seed || tr.username),
                          }}
                        >
                          {initials(tr.display_name)}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="truncate text-[13px] font-bold text-foreground">
                            {tr.display_name}
                          </span>
                          {tr.is_verified_publisher && (
                            <VerifiedBadge size="sm" label="" />
                          )}
                          <TraderTag tag={tr.trader_tag} size="xs" />
                        </div>
                        <span className="block truncate font-mono text-[11px] text-muted">
                          @{tr.username} · Tap to message
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* Primary Open Chat CTA (hidden when already in full-screen mobile chat) */}
          {!fullScreenMobile && (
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
                    d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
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
          )}
        </>
      )}

      <GroupCreateModal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        onCreated={(group) => {
          setConversations((prev) => [group, ...prev]);
          openConversation(group);
        }}
      />
      <AvatarCropModal
        file={groupCropFile}
        title="Adjust Group Photo"
        onCancel={() => setGroupCropFile(null)}
        onConfirm={confirmGroupAvatarCrop}
      />
      {threadType === "group" && activeConvId && user && (
        <>
          <GroupInfoModal
            open={groupInfoOpen}
            onClose={() => setGroupInfoOpen(false)}
            conversationId={activeConvId}
            name={threadTitle || "Group Chat"}
            description={threadDescription}
            avatarUrl={threadAvatar}
            isAnnouncement={isAnnouncement}
            postPermission={postPermission}
            isAdmin={isGroupAdmin}
            currentUserId={user.user_id}
            createdAt={threadCreatedAt}
            members={threadMembers}
            pnlStats={threadPnlStats}
            onPickAvatar={() => groupAvatarInputRef.current?.click()}
            onRefresh={() => {
              void loadThread();
              void loadConversations();
            }}
            onLeaveOrDelete={() => {
              backToList();
              void loadConversations();
            }}
          />
          <GroupPublishPnlModal
            open={publishPnlOpen}
            onClose={() => {
              setPublishPnlOpen(false);
              setAutoSyncBroker(null);
            }}
            conversationId={activeConvId}
            groupName={threadTitle || "Group"}
            autoSyncBroker={autoSyncBroker}
            onAutoSyncConsumed={() => setAutoSyncBroker(null)}
            onShared={(msg) => {
              setMessages((prev) =>
                prev.some((m) => m.message_id === msg.message_id)
                  ? prev
                  : mergeLatestMessages(prev, [msg]),
              );
              void loadThread();
              void loadConversations();
            }}
          />
        </>
      )}
    </section>
  );

  if (expanded && typeof document !== "undefined") {
    return (
      <>
        <div className="card flex h-[calc(100vh-16rem)] min-h-[360px] max-h-[540px] items-center justify-center text-[12.5px] text-muted">
          Chat expanded in floating window
        </div>
        {createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-3">
            <div
              onClick={() => setExpanded(false)}
              className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            />
            <div className="relative z-10">{panelNode}</div>
          </div>,
          document.body,
        )}
      </>
    );
  }

  return panelNode;
}
