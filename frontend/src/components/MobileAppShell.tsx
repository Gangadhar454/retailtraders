"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { DailyCampaignModal } from "@/components/DailyCampaignModal";
import { EditProfileModal } from "@/components/EditProfileModal";
import { HowItWorksModal } from "@/components/HowItWorksModal";
import { BrokerIcon } from "@/components/BrokerIcon";
import { TradeDetailsChips } from "@/components/TradeDetailsChips";
import { InstallAppBanner } from "@/components/InstallAppBanner";
import { MessagesPanel } from "@/components/MessagesPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import {
  communitiesApi,
  getAccessToken,
  messagesApi,
  publicApi,
  socialApi,
  userApi,
} from "@/lib/api";
import {
  fetchReportsIndex,
  fetchReportsOverview,
  type ReportsIndex,
  type ReportsOverview,
} from "@/lib/reportsApi";
import { avatarInk, avatarTint, formatSignedCompact, formatSignedINR, initials } from "@/lib/format";
import type {
  CommunityItem,
  DirectMessage,
  LeaderboardEntry,
  LinkedBroker,
  PublicUser,
  Sentiment,
} from "@/lib/types";
import { type ChatWsEvent, useChatSocket } from "@/lib/useChatSocket";

type AppTab = "pulse" | "reports" | "chats" | "communities" | "publish";

const CACHE_KEY = "netpnl_app_cache_v1";

interface NativeAndroidBridge {
  syncAuthToken?: (authToken: string) => void;
  showChatNotification?: (
    title: string,
    body: string,
    conversationId: string,
    authToken: string,
  ) => void;
  showSocialNotification?: (notifKey: string, title: string, body: string) => void;
}

interface CapacitorLocalNotifications {
  requestPermissions?: () => Promise<{ display?: string }>;
  createChannel?: (opts: {
    id: string;
    name: string;
    importance: number;
    vibration?: boolean;
  }) => Promise<void>;
  schedule?: (opts: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      channelId?: string;
    }>;
  }) => Promise<void>;
}

function hapticTap(ms = 8) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(ms);
    } catch {
      // Ignore on unsupported devices
    }
  }
}

function triggerWhatsAppChatNotification(
  senderName: string,
  body: string,
  conversationId: string,
) {
  if (typeof window === "undefined") return;
  const win = window as unknown as {
    NetPnLAndroid?: NativeAndroidBridge;
    Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotifications } };
  };

  const token = getAccessToken() || "";
  if (win.NetPnLAndroid?.showChatNotification) {
    win.NetPnLAndroid.showChatNotification(senderName, body, conversationId, token);
    return;
  }

  const ln = win.Capacitor?.Plugins?.LocalNotifications;
  if (ln?.schedule) {
    void ln
      .schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2_000_000_000),
            title: senderName,
            body,
            channelId: "netpnl_chat_messages",
          },
        ],
      })
      .catch(() => {});
  }
}

function triggerSocialNotification(notifKey: string, title: string, body: string) {
  if (typeof window === "undefined") return;
  const win = window as unknown as {
    NetPnLAndroid?: NativeAndroidBridge;
    Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotifications } };
  };

  if (win.NetPnLAndroid?.showSocialNotification) {
    win.NetPnLAndroid.showSocialNotification(notifKey, title, body);
    return;
  }

  const ln = win.Capacitor?.Plugins?.LocalNotifications;
  if (ln?.schedule) {
    void ln
      .schedule({
        notifications: [
          {
            id: Math.floor(Date.now() % 2_000_000_000),
            title,
            body,
            channelId: "netpnl_social_alerts",
          },
        ],
      })
      .catch(() => {});
  }
}

function formatMessagePreview(msg: Partial<DirectMessage>): string {
  const text = msg.body?.trim() || "";
  if (msg.message_type === "image") return text ? `📷 ${text}` : "📷 Photo";
  if (msg.message_type === "video") return text ? `🎥 ${text}` : "🎥 Video";
  if (msg.message_type === "pnl") return "📊 Shared Verified P&L";
  return text || "New message";
}

export function MobileAppShell() {
  const { user, isAuthenticated, loading: authLoading, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>("pulse");
  const [inChatThread, setInChatThread] = useState(false);
  const [sentiment, setSentiment] = useState<Sentiment | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(true);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const prevUnreadRef = useRef<number | null>(null);
  const seenMsgIdsRef = useRef<Set<string>>(new Set());
  const seenNotifIdsRef = useRef<Set<string> | null>(null);
  const lastConvStampRef = useRef<Map<string, string>>(new Map());
  const [dmTarget, setDmTarget] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [reportsOverview, setReportsOverview] = useState<ReportsOverview | null>(null);
  const [reportsIndex, setReportsIndex] = useState<ReportsIndex | null>(null);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [viewportStyle, setViewportStyle] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (vv.height < window.innerHeight - 80 || vv.offsetTop > 0) {
        setViewportStyle({ top: vv.offsetTop, height: vv.height });
      } else {
        setViewportStyle(null);
      }
    };
    syncViewport();
    vv.addEventListener("resize", syncViewport);
    vv.addEventListener("scroll", syncViewport);
    return () => {
      vv.removeEventListener("resize", syncViewport);
      vv.removeEventListener("scroll", syncViewport);
    };
  }, []);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const chatBackHandlerRef = useRef<(() => boolean) | null>(null);
  const handlingPopRef = useRef(false);
  const prevDepthRef = useRef(0);
  const [incomingBanner, setIncomingBanner] = useState<{
    sender: string;
    body: string;
    username?: string;
  } | null>(null);

  // Thumb-zone New Chat bottom sheet
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [traderQuery, setTraderQuery] = useState("");
  const [traderResults, setTraderResults] = useState<PublicUser[]>([]);
  const [searchingTraders, setSearchingTraders] = useState(false);

  // Communities tab state
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [commLoading, setCommLoading] = useState(true);
  const [commSearch, setCommSearch] = useState("");
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // Pulse / Feed tab state
  const [feedItems, setFeedItems] = useState<LeaderboardEntry[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedScope, setFeedScope] = useState<"today" | "cumulative">("today");
  const [feedSort, setFeedSort] = useState<"recent" | "best" | "worst">("recent");
  const [pulseSearch, setPulseSearch] = useState("");
  const [pulseResults, setPulseResults] = useState<PublicUser[]>([]);
  const [pulseSearching, setPulseSearching] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  // In-app Publish & Broker Sync state
  const [linkedBrokers, setLinkedBrokers] = useState<LinkedBroker[]>([]);
  const [brokerBusy, setBrokerBusy] = useState<string | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [publishNotice, setPublishNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  // Mark mobile app mode, hydrate cached data immediately from localStorage, and honor ?tab=
  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = setTimeout(() => {
      try {
        const isNativeAndroid = Boolean(
          (window as unknown as { NetPnLAndroid?: unknown }).NetPnLAndroid,
        );
        if (isNativeAndroid) {
          window.sessionStorage.setItem("netpnl_mobile_app", "1");
        } else {
          window.sessionStorage.removeItem("netpnl_mobile_app");
        }
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setIsOffline(true);
        }
        const rawCache =
          window.localStorage.getItem(CACHE_KEY) ||
          window.sessionStorage.getItem(CACHE_KEY);
        if (rawCache) {
          const parsed = JSON.parse(rawCache) as {
            sentiment?: Sentiment;
            feedItems?: LeaderboardEntry[];
            communities?: CommunityItem[];
          };
          if (parsed.sentiment) {
            setSentiment(parsed.sentiment);
            setSentimentLoading(false);
          }
          if (parsed.feedItems && parsed.feedItems.length > 0) {
            setFeedItems(parsed.feedItems);
            setFeedLoading(false);
          }
          if (parsed.communities && parsed.communities.length > 0) {
            setCommunities(parsed.communities);
            setCommLoading(false);
          }
        }
        const sp = new URLSearchParams(window.location.search);
        const tabParam = sp.get("tab");
        if (
          tabParam === "pulse" ||
          tabParam === "reports" ||
          tabParam === "chats" ||
          tabParam === "communities" ||
          tabParam === "publish"
        ) {
          setActiveTab(tabParam);
        }
        const brokerParam = sp.get("broker");
        if (brokerParam) {
          setPublishNotice({
            tone: "success",
            text: `${brokerParam.replace("_", " ").toUpperCase()} connected! Tap "Sync & Publish Today's P&L" below.`,
          });
        }
      } catch {
        // Ignore storage/URL errors
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Request permission & create notification channel on Capacitor fallback
  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotifications } };
    };
    const ln = win.Capacitor?.Plugins?.LocalNotifications;
    if (ln?.createChannel) {
      void ln
        .createChannel({
          id: "netpnl_chat_messages",
          name: "Trader Chat Messages",
          importance: 5,
          vibration: true,
        })
        .catch(() => {});
    }
    if (ln?.requestPermissions) {
      void ln.requestPermissions().catch(() => {});
    }
  }, []);

  // Mobile browser Back button navigation within app views
  useEffect(() => {
    if (typeof window === "undefined") return;
    const depth =
      (activeTab !== "pulse" ? 1 : 0) +
      (inChatThread ? 1 : 0) +
      (editProfileOpen || newChatOpen || helpOpen ? 1 : 0);

    if (depth > prevDepthRef.current && !handlingPopRef.current) {
      window.history.pushState({ netpnlNav: depth }, "", window.location.href);
    }
    prevDepthRef.current = depth;
  }, [activeTab, inChatThread, editProfileOpen, newChatOpen, helpOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      handlingPopRef.current = true;
      if (editProfileOpen) {
        setEditProfileOpen(false);
      } else if (newChatOpen) {
        setNewChatOpen(false);
      } else if (helpOpen) {
        setHelpOpen(false);
      } else if (inChatThread) {
        if (chatBackHandlerRef.current) {
          chatBackHandlerRef.current();
        }
        setInChatThread(false);
      } else if (activeTab !== "pulse") {
        setActiveTab("pulse");
      }
      setTimeout(() => {
        handlingPopRef.current = false;
      }, 0);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [activeTab, inChatThread, editProfileOpen, newChatOpen, helpOpen]);

  // Parallel prefetch of Sentiment + Feed + Communities on mount for instant tab switches
  useEffect(() => {
    let cancelled = false;
    const prefetchAll = async () => {
      const [sentRes, feedRes, commRes] = await Promise.allSettled([
        publicApi.sentiment(),
        publicApi.leaderboard({ scope: "today", sort: "recent" }),
        communitiesApi.list(),
      ]);
      if (cancelled) return;

      const nextCache: {
        sentiment?: Sentiment;
        feedItems?: LeaderboardEntry[];
        communities?: CommunityItem[];
      } = {};

      if (sentRes.status === "fulfilled") {
        setSentiment(sentRes.value);
        nextCache.sentiment = sentRes.value;
      }
      setSentimentLoading(false);

      if (feedRes.status === "fulfilled") {
        const entries = feedRes.value.entries ?? [];
        setFeedItems(entries);
        nextCache.feedItems = entries;
      }
      setFeedLoading(false);

      if (commRes.status === "fulfilled") {
        setCommunities(commRes.value);
        nextCache.communities = commRes.value;
      }
      setCommLoading(false);

      const anySuccess =
        sentRes.status === "fulfilled" ||
        feedRes.status === "fulfilled" ||
        commRes.status === "fulfilled";
      if (anySuccess) {
        setIsOffline(false);
      } else if (typeof navigator !== "undefined" && !navigator.onLine) {
        setIsOffline(true);
      }

      try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(nextCache));
      } catch {
        // Ignore storage errors
      }
    };

    void prefetchAll();
    const handleOnline = () => {
      setIsOffline(false);
      void prefetchAll();
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void publicApi
        .sentiment()
        .then((data) => {
          if (!cancelled) {
            setSentiment(data);
            setIsOffline(false);
          }
        })
        .catch(() => {});
    }, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  // Refresh feed silently when scope/sort changes (keep existing items visible!)
  useEffect(() => {
    let cancelled = false;
    publicApi
      .leaderboard({
        scope: feedScope,
        sort: feedSort,
      })
      .then((data) => {
        if (!cancelled) {
          setFeedItems(data.entries ?? []);
          setFeedLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFeedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [feedScope, feedSort]);

  // Refresh communities when auth settles so is_member is accurate
  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    communitiesApi
      .list()
      .then((data) => {
        if (!cancelled) {
          setCommunities(data);
          setCommLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setCommLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated]);

  // Load linked brokers when Publish tab is opened
  useEffect(() => {
    if (activeTab !== "reports" || reportsOverview) return;
    let cancelled = false;
    setReportsLoading(true);
    void Promise.all([fetchReportsOverview(), fetchReportsIndex()])
      .then(([ov, idx]) => {
        if (cancelled) return;
        setReportsOverview(ov);
        setReportsIndex(idx);
      })
      .finally(() => {
        if (!cancelled) setReportsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, reportsOverview]);

  useEffect(() => {
    if (!isAuthenticated || activeTab !== "publish") return;
    let cancelled = false;
    userApi
      .brokers()
      .then((list) => {
        if (!cancelled) setLinkedBrokers(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, activeTab]);

  // Poll unread chat count + social notifications + sync FCM auth token
  const syncUnread = useCallback(
    async (notifyOnIncrease = false) => {
      if (!isAuthenticated) {
        prevUnreadRef.current = 0;
        setUnreadTotal(0);
        seenNotifIdsRef.current = null;
        return;
      }
      try {
        const res = await messagesApi.unreadCount();
        const nextCount = res.unread_count ?? 0;
        if (
          notifyOnIncrease &&
          prevUnreadRef.current !== null &&
          nextCount > prevUnreadRef.current
        ) {
          const convRes = await messagesApi.conversations().catch(() => null);
          const convs = convRes?.conversations ?? [];
          for (const c of convs) {
            if (c.unread_count > 0 && c.last_message) {
              const prevStamp = lastConvStampRef.current.get(c.conversation_id);
              if (prevStamp !== c.last_message_at) {
                lastConvStampRef.current.set(c.conversation_id, c.last_message_at);
                const senderLabel =
                  c.type === "group"
                    ? `${c.last_sender_name || "Member"} in ${c.name || "Group"}`
                    : c.peer?.display_name ||
                      c.peer?.username ||
                      c.last_sender_name ||
                      "Trader";
                const alreadyReadingChat =
                  typeof document !== "undefined" &&
                  !document.hidden &&
                  activeTab === "chats" &&
                  inChatThread;
                if (!alreadyReadingChat) {
                  triggerWhatsAppChatNotification(
                    senderLabel,
                    c.last_message.slice(0, 140),
                    c.conversation_id,
                  );
                }
              }
            }
          }
        }
        prevUnreadRef.current = nextCount;
        setUnreadTotal(nextCount);
      } catch {
        // Ignore transient errors
      }

      try {
        const notifRes = await socialApi.notifications(15);
        const items = notifRes.items ?? [];
        if (seenNotifIdsRef.current === null) {
          seenNotifIdsRef.current = new Set(items.map((n) => n.notification_id));
        } else {
          for (const n of items) {
            if (!n.is_read && !seenNotifIdsRef.current.has(n.notification_id)) {
              seenNotifIdsRef.current.add(n.notification_id);
              triggerSocialNotification(
                n.notification_id,
                n.title || "Retail traders",
                n.body || "New activity",
              );
            }
          }
        }
      } catch {
        // Ignore transient errors
      }
    },
    [isAuthenticated],
  );

  useEffect(() => {
    if (authLoading) return;
    const syncNativeToken = () => {
      if (typeof window === "undefined") return;
      const win = window as unknown as { NetPnLAndroid?: NativeAndroidBridge };
      const token = isAuthenticated ? getAccessToken() || "" : "";
      win.NetPnLAndroid?.syncAuthToken?.(token);
    };
    syncNativeToken();
    const t = setTimeout(() => {
      void syncUnread(false);
    }, 0);
    const id = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      syncNativeToken();
      void syncUnread(true);
    }, 10_000);
    const onResume = () => {
      syncNativeToken();
      if (typeof document === "undefined" || !document.hidden) {
        void syncUnread(true);
      }
    };
    window.addEventListener("netpnl-app-resume", onResume);
    document.addEventListener("visibilitychange", onResume);
    return () => {
      clearTimeout(t);
      clearInterval(id);
      window.removeEventListener("netpnl-app-resume", onResume);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [authLoading, isAuthenticated, syncUnread]);

  // Real-time WebSocket listener for instant WhatsApp-style notifications
  const handleWsEvent = useCallback(
    (event: ChatWsEvent) => {
      if (event.type === "new_message" && event.message) {
        const msg = event.message as Partial<DirectMessage>;
        if (msg.message_id && seenMsgIdsRef.current.has(msg.message_id)) {
          return;
        }
        if (msg.message_id) {
          seenMsgIdsRef.current.add(msg.message_id);
        }
        if (user && msg.sender_id !== user.user_id) {
          const sender = msg.sender_name || msg.sender_username || "Trader";
          const preview = formatMessagePreview(msg);
          const convId = msg.conversation_id || (event.conversation_id as string) || "";
          if (convId && msg.created_at) {
            lastConvStampRef.current.set(convId, msg.created_at);
          }

          const viewingThisChat =
            typeof document !== "undefined" &&
            !document.hidden &&
            activeTab === "chats" &&
            inChatThread;

          if (!viewingThisChat) {
            triggerWhatsAppChatNotification(sender, preview.slice(0, 140), convId);
            setIncomingBanner({
              sender,
              body: preview.slice(0, 90),
              username: msg.sender_username ?? undefined,
            });
          }

          setUnreadTotal((c) => {
            const next = c + 1;
            prevUnreadRef.current = next;
            return next;
          });
        }
      } else if (event.type === "messages_read") {
        void syncUnread(false);
      }
    },
    [user, activeTab, inChatThread, syncUnread],
  );

  useChatSocket({
    enabled: isAuthenticated,
    onEvent: handleWsEvent,
    onResync: () => {
      void syncUnread(false);
    },
  });

  useEffect(() => {
    if (!incomingBanner) return;
    const t = setTimeout(() => setIncomingBanner(null), 4000);
    return () => clearTimeout(t);
  }, [incomingBanner]);

  // Register native Android hardware back button handler for in-app navigation
  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as { __netpnlHandleAndroidBack?: () => boolean };
    win.__netpnlHandleAndroidBack = () => {
      if (newChatOpen) {
        setNewChatOpen(false);
        return true;
      }
      if (helpOpen) {
        setHelpOpen(false);
        return true;
      }
      if (userMenuOpen) {
        setUserMenuOpen(false);
        return true;
      }
      if (editProfileOpen) {
        setEditProfileOpen(false);
        return true;
      }
      if (activeTab === "chats" && chatBackHandlerRef.current?.()) {
        return true;
      }
      if (activeTab !== "pulse") {
        setInChatThread(false);
        setActiveTab("pulse");
        return true;
      }
      return false;
    };
    return () => {
      delete win.__netpnlHandleAndroidBack;
    };
  }, [newChatOpen, helpOpen, userMenuOpen, editProfileOpen, activeTab]);

  // Close mobile profile dropdown on outside tap
  useEffect(() => {
    if (!userMenuOpen) return;
    function onOutside(e: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, [userMenuOpen]);

  // Search traders inside New Chat bottom sheet
  useEffect(() => {
    const q = traderQuery.trim();
    if (q.length < 2) {
      const t = setTimeout(() => {
        setTraderResults([]);
        setSearchingTraders(false);
      }, 0);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    const t = setTimeout(() => {
      setSearchingTraders(true);
      socialApi
        .search(q, 10)
        .then((res) => {
          if (!cancelled) {
            setTraderResults(
              (res.traders ?? []).filter((u) => u.username !== user?.username).slice(0, 8),
            );
          }
        })
        .catch(() => {
          if (!cancelled) setTraderResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingTraders(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [traderQuery, user?.username]);

  // Debounced Pulse trader search
  useEffect(() => {
    const q = pulseSearch.trim();
    if (q.length < 2) {
      const t = setTimeout(() => {
        setPulseResults([]);
        setPulseSearching(false);
      }, 0);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    const t = setTimeout(() => {
      setPulseSearching(true);
      socialApi
        .search(q, 10)
        .then((res) => {
          if (!cancelled) {
            setPulseResults((res.traders ?? []).slice(0, 8));
          }
        })
        .catch(() => {
          if (!cancelled) setPulseResults([]);
        })
        .finally(() => {
          if (!cancelled) setPulseSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [pulseSearch]);

  const handleJoinCommunity = async (communityId: string) => {
    if (!isAuthenticated) return;
    hapticTap(10);
    setJoiningId(communityId);
    try {
      await communitiesApi.join(communityId);
      setCommunities((prev) =>
        prev.map((c) =>
          c.community_id === communityId
            ? { ...c, is_member: true, member_count: c.member_count + 1 }
            : c,
        ),
      );
    } catch {
      // Ignore
    } finally {
      setJoiningId(null);
    }
  };

  const handleConnectBroker = async (broker: "upstox" | "angel_one" | "dhan") => {
    hapticTap(10);
    setBrokerBusy(broker);
    setPublishNotice(null);
    try {
      window.sessionStorage.setItem(
        "netpnl.broker_return_context",
        JSON.stringify({ path: "/app", broker }),
      );
      const res = await userApi.brokerAuthorizeUrl(broker);
      window.location.assign(res.authorization_url);
    } catch (err) {
      setPublishNotice({
        tone: "error",
        text: err instanceof Error ? err.message : "Could not start broker connection.",
      });
      setBrokerBusy(null);
    }
  };

  const handleSyncPnl = async (broker?: string) => {
    hapticTap(10);
    setSyncBusy(true);
    setPublishNotice(null);
    try {
      const res = await userApi.syncPnl(broker);
      const pnlVal = res.record?.net_pnl ?? 0;
      setPublishNotice({
        tone: "success",
        text: `Published verified P&L: ${formatSignedCompact(pnlVal)} (${res.record?.trade_count ?? 0} trades).`,
      });
    } catch (err) {
      setPublishNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not fetch today's P&L. Please reconnect your broker.",
      });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleTabSwitch = (tab: AppTab) => {
    hapticTap(8);
    if (tab !== "chats") {
      setInChatThread(false);
    }
    setActiveTab(tab);
  };

  const totalPnl = sentiment?.net_pnl_total ?? 0;
  const sinceLaunchPnl = sentiment?.since_launch_net_pnl ?? 0;
  const verifiedCount = sentiment?.verified_count ?? 0;
  const activeTraders = sentiment?.total_users_count ?? sentiment?.trader_count ?? 0;
  const winPct =
    sentiment && sentiment.trader_count > 0
      ? Math.round((sentiment.profitable_count / sentiment.trader_count) * 100)
      : 0;

  const filteredCommunities = communities.filter((c) => {
    const q = commSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      (c.description || "").toLowerCase().includes(q)
    );
  });

  const hideShellChrome = activeTab === "chats" && inChatThread;

  return (
    <div
      style={
        viewportStyle
          ? { top: `${viewportStyle.top}px`, height: `${viewportStyle.height}px`, bottom: "auto" }
          : undefined
      }
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-canvas text-foreground select-none [touch-action:manipulation]"
    >
      {/* App Header: Hidden inside open chat for 100% WhatsApp full-screen */}
      {!hideShellChrome && (
        <header className="shrink-0 bg-[#0B1F44] pt-[max(0.45rem,env(safe-area-inset-top))] text-white shadow-sm">
          <div className="flex h-14 items-center justify-between px-4">
            {activeTab === "chats" ? (
              <div className="flex items-center gap-2.5">
                <span className="text-[21px] font-bold tracking-tight text-white">
                  Chats
                </span>
                {unreadTotal > 0 && (
                  <span className="rounded-full bg-[#1D63ED] px-2.5 py-0.5 text-[11px] font-bold text-white">
                    {unreadTotal} unread
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <span className="grid h-8.5 w-8.5 place-items-center rounded-xl bg-[#1D63ED] shadow-inner">
                  <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5 text-white">
                    <path
                      d="M4 20h16M6 16v-3m4 3v-5m4 5v-7m4 7V7"
                      stroke="currentColor"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                    />
                    <path
                      d="M5 10l5-4 4 2.5L19 4"
                      stroke="#34D399"
                      strokeWidth="2.1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-[17px] font-bold tracking-tight">
                    Retail <span className="text-[#60A5FA]">traders</span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Live
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => {
                  hapticTap();
                  setHelpOpen(true);
                }}
                aria-label="Help Manual"
                className="grid h-8.5 w-8.5 place-items-center rounded-full bg-white/10 text-[13px] font-bold text-white active:scale-95 transition"
              >
                ?
              </button>
              {isAuthenticated && user ? (
                <div ref={userMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap();
                      setUserMenuOpen((prev) => !prev);
                    }}
                    aria-label={`${user.display_name} account menu`}
                    aria-expanded={userMenuOpen}
                    aria-haspopup="true"
                    className="flex items-center rounded-full border border-white/20 bg-white/12 p-0.5 active:scale-95 transition cursor-pointer"
                  >
                    {user.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={user.avatar_url}
                        alt={user.display_name}
                        className="h-7.5 w-7.5 rounded-full object-cover"
                      />
                    ) : (
                      <span
                        className="grid h-7.5 w-7.5 place-items-center rounded-full text-[10.5px] font-bold"
                        style={{
                          background: avatarTint(user.avatar_seed || user.username),
                          color: avatarInk(user.avatar_seed || user.username),
                        }}
                      >
                        {initials(user.display_name)}
                      </span>
                    )}
                  </button>

                  <AnimatePresence>
                    {userMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.95, y: -4 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95, y: -4 }}
                        transition={{ duration: 0.14 }}
                        className="absolute right-0 top-full mt-2 w-56 rounded-xl border border-line-strong bg-surface p-1.5 text-foreground shadow-xl z-50"
                      >
                        <div className="border-b border-line/60 px-3 py-2">
                          <p className="truncate text-[13px] font-semibold text-foreground">
                            {user.display_name}
                          </p>
                          <p className="truncate font-mono text-[11px] text-muted">
                            @{user.username}
                          </p>
                        </div>

                        <div className="py-1">
                          <Link
                            href={`/u/${user.username}`}
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-surface-alt transition-colors"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              className="h-4 w-4 stroke-current text-muted"
                            >
                              <path
                                d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <circle
                                cx="12"
                                cy="7"
                                r="4"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            View Profile
                          </Link>

                          <button
                            type="button"
                            onClick={() => {
                              setUserMenuOpen(false);
                              setEditProfileOpen(true);
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-surface-alt transition-colors cursor-pointer"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              className="h-4 w-4 stroke-current text-muted"
                            >
                              <path
                                d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <path
                                d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            Edit Profile
                          </button>

                          <Link
                            href="/settings"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-foreground hover:bg-surface-alt transition-colors"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              className="h-4 w-4 stroke-current text-muted"
                            >
                              <circle cx="12" cy="12" r="3" strokeWidth="2" />
                              <path
                                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"
                                strokeWidth="2"
                              />
                            </svg>
                            Account Settings
                          </Link>
                        </div>

                        <div className="border-t border-line/60 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setUserMenuOpen(false);
                              void logout();
                            }}
                            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[12.5px] font-medium text-loss hover:bg-loss-soft transition-colors cursor-pointer"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              className="h-4 w-4 stroke-current"
                            >
                              <path
                                d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <polyline
                                points="16 17 21 12 16 7"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <line
                                x1="21"
                                y1="12"
                                x2="9"
                                y2="12"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            Log out
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              ) : (
                <Link
                  href="/login"
                  className="rounded-full bg-[#1D63ED] px-3.5 py-1.5 text-[12px] font-semibold text-white active:scale-95 transition"
                >
                  Sign in
                </Link>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Offline Status Banner (shows cached content seamlessly) */}
      {isOffline && (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 text-[11.5px] font-semibold text-amber-700 dark:text-amber-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            No internet connection · Showing saved data
          </span>
          <button
            type="button"
            onClick={() => {
              if (typeof navigator !== "undefined" && navigator.onLine) {
                setIsOffline(false);
              }
            }}
            className="rounded-md bg-amber-500/20 px-2 py-0.5 text-[10.5px] font-bold hover:bg-amber-500/30"
          >
            Retry
          </button>
        </div>
      )}

      {/* In-App Floating WhatsApp-Style Message Banner */}
      <AnimatePresence>
        {incomingBanner && !hideShellChrome && (
          <motion.button
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            type="button"
            onClick={() => {
              hapticTap(10);
              if (incomingBanner.username) setDmTarget(incomingBanner.username);
              setActiveTab("chats");
              setIncomingBanner(null);
            }}
            className="mx-3 mt-2.5 flex items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-surface px-4 py-3 text-left shadow-lg active:scale-[0.98] transition"
          >
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold text-brand">
                {incomingBanner.sender}
              </p>
              <p className="truncate text-[12.5px] text-foreground">{incomingBanner.body}</p>
            </div>
            <span className="shrink-0 rounded-full bg-brand px-3 py-1 text-[11.5px] font-semibold text-white">
              Reply
            </span>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="relative flex-1 overflow-hidden">
        {/* TAB 1: PULSE */}
        {activeTab === "pulse" && (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
            <section className="rounded-3xl bg-gradient-to-br from-[#0B1F44] via-[#102957] to-[#163D7A] p-5 text-white shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-200/85">
                  {sentiment?.market_notice
                    ? `India Retail Net P&L (${sentiment.date})`
                    : "India Retail Net P&L Today"}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-blue-100">
                  {sentiment?.market_notice
                    ? "Market Closed"
                    : `${totalPnl >= 0 ? "▲" : "▼"} Live Pulse`}
                </span>
              </div>
              {sentiment?.market_notice && (
                <div className="mt-2 rounded-xl border border-amber-300/30 bg-amber-400/15 px-3 py-1.5 text-[11px] font-medium text-amber-100">
                  {sentiment.market_notice}
                </div>
              )}

              {sentimentLoading ? (
                <div className="mt-3 space-y-3 animate-pulse">
                  <div className="h-8 w-44 rounded-xl bg-white/15" />
                  <div className="h-2 w-full rounded-full bg-white/15" />
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div className="h-14 rounded-2xl bg-white/10" />
                    <div className="h-14 rounded-2xl bg-white/10" />
                    <div className="h-14 rounded-2xl bg-white/10" />
                  </div>
                </div>
              ) : (
                <>
                  <div className="mt-2 flex items-baseline justify-between gap-3">
                    <span
                      className={`font-mono tabular-nums text-[30px] font-extrabold tracking-tight ${
                        totalPnl > 0
                          ? "text-emerald-300"
                          : totalPnl < 0
                            ? "text-rose-300"
                            : "text-white"
                      }`}
                    >
                      {formatSignedCompact(totalPnl)}
                    </span>
                    <span className="font-mono tabular-nums text-[12.5px] font-semibold text-emerald-300">
                      {winPct}% profitable
                    </span>
                  </div>

                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(5, winPct))}%` }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleTabSwitch("reports")}
                    className="mt-4 flex w-full items-center justify-between rounded-2xl bg-white px-3.5 py-2.5 text-[12.5px] font-semibold text-[#0B1F44] active:scale-[0.99] transition cursor-pointer"
                  >
                    <span>Read today&apos;s full market report</span>
                    <span aria-hidden>→</span>
                  </button>

                  <div className="mt-4 grid grid-cols-3 gap-2">
                    <div className="rounded-2xl bg-white/10 p-2.5">
                      <span className="block text-[10px] text-blue-200/80">Overall P&amp;L</span>
                      <span
                        className={`mt-0.5 block font-mono tabular-nums text-[13px] font-bold ${
                          sinceLaunchPnl > 0
                            ? "text-emerald-300"
                            : sinceLaunchPnl < 0
                              ? "text-rose-300"
                              : "text-white"
                        }`}
                      >
                        {formatSignedCompact(sinceLaunchPnl)}
                      </span>
                    </div>

                    <div className="rounded-2xl bg-white/10 p-2.5">
                      <span className="block text-[10px] text-blue-200/80">Verified Posts</span>
                      <span className="mt-0.5 block font-mono tabular-nums text-[13px] font-bold text-white">
                        {verifiedCount}
                      </span>
                    </div>

                    <div className="rounded-2xl bg-white/10 p-2.5">
                      <span className="block text-[10px] text-blue-200/80">Active Traders</span>
                      <span className="mt-0.5 block font-mono tabular-nums text-[13px] font-bold text-white">
                        {activeTraders}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* Pulse Trader Search Bar */}
            <div className="relative">
              <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5 shadow-xs focus-within:border-brand">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4 w-4 shrink-0 text-muted"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" strokeLinecap="round" />
                </svg>
                <input
                  type="search"
                  value={pulseSearch}
                  onChange={(e) => setPulseSearch(e.target.value)}
                  placeholder="Search traders by name or @username..."
                  className="w-full bg-transparent text-[13px] text-foreground placeholder:text-muted focus:outline-none"
                />
              </div>

              {pulseSearch.trim().length >= 2 && (
                <div className="mt-2 rounded-2xl border border-line bg-surface shadow-lg overflow-hidden">
                  {pulseSearching ? (
                    <div className="px-4 py-3 text-[12px] text-muted">
                      Searching traders...
                    </div>
                  ) : pulseResults.length === 0 ? (
                    <div className="px-4 py-3 text-[12px] text-muted">
                      No traders found for &ldquo;{pulseSearch.trim()}&rdquo;
                    </div>
                  ) : (
                    <div className="divide-y divide-line max-h-64 overflow-y-auto">
                      {pulseResults.map((tr) => (
                        <div
                          key={tr.user_id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                        >
                          <Link
                            href={`/u/${tr.username}`}
                            className="flex min-w-0 flex-1 items-center gap-2.5"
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
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="truncate text-[13px] font-bold text-foreground">
                                  {tr.display_name}
                                </span>
                                {tr.is_verified_publisher && <VerifiedBadge size="sm" label="" />}
                                <TraderTag tag={tr.trader_tag} size="xs" />
                              </div>
                              <span className="block truncate font-mono text-[11px] text-muted">
                                @{tr.username}
                              </span>
                            </div>
                          </Link>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {isAuthenticated && user?.username !== tr.username && (
                              <button
                                type="button"
                                onClick={() => {
                                  hapticTap();
                                  setPulseSearch("");
                                  setDmTarget(tr.username);
                                  setActiveTab("chats");
                                }}
                                className="rounded-xl bg-brand px-3 py-1.5 text-[11.5px] font-semibold text-white active:scale-95 transition"
                              >
                                Chat
                              </button>
                            )}
                            <Link
                              href={`/u/${tr.username}`}
                              className="rounded-xl border border-line px-2.5 py-1.5 text-[11.5px] font-semibold text-ink-soft"
                            >
                              Profile
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <InstallAppBanner />

            {/* Today vs Overall Scope Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-line bg-surface p-1">
              {(
                [
                  { id: "today", label: "Today's P&L" },
                  { id: "cumulative", label: "Overall P&L" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setFeedScope(tab.id);
                  }}
                  className={`rounded-xl py-1.5 text-[12px] font-bold transition cursor-pointer ${
                    feedScope === tab.id
                      ? "bg-brand text-white shadow-xs"
                      : "text-ink-soft hover:text-foreground"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5">
              {(
                [
                  { id: "recent", label: "All Live" },
                  { id: "best", label: "Top Profits" },
                  { id: "worst", label: "Biggest Losses" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    hapticTap();
                    setFeedSort(item.id);
                  }}
                  className={`shrink-0 rounded-full px-4 py-2 text-[12.5px] font-semibold active:scale-95 transition ${
                    feedSort === item.id
                      ? "bg-brand text-white shadow-sm"
                      : "border border-line bg-surface text-ink-soft"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {feedLoading && feedItems.length === 0 ? (
              <div className="space-y-3 pb-4">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="rounded-3xl border border-line bg-surface p-4 animate-pulse space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="h-11 w-11 rounded-full bg-surface-alt" />
                        <div className="space-y-1.5">
                          <div className="h-4 w-28 rounded bg-surface-alt" />
                          <div className="h-3 w-20 rounded bg-surface-alt" />
                        </div>
                      </div>
                      <div className="h-8 w-20 rounded-2xl bg-surface-alt" />
                    </div>
                    <div className="h-10 w-full rounded-2xl bg-surface-alt" />
                  </div>
                ))}
              </div>
            ) : feedItems.length === 0 ? (
              <div className="rounded-3xl border border-line bg-surface p-8 text-center text-[13.5px] text-ink-soft">
                No P&amp;L entries posted yet today.
              </div>
            ) : (
              <div className="space-y-3 pb-4">
                {feedItems.map((entry) => {
                  const pnl = entry.net_pnl;
                  const u = entry.user;
                  return (
                    <div
                      key={u.user_id + (entry.record_id ?? entry.rank)}
                      className="rounded-3xl border border-line bg-surface p-4 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <Link
                          href={`/u/${u.username}`}
                          className="flex min-w-0 items-center gap-3"
                        >
                          {u.avatar_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={u.avatar_url}
                              alt={u.display_name}
                              className="h-11 w-11 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span
                              className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[13px] font-bold"
                              style={{
                                background: avatarTint(u.avatar_seed || u.username),
                                color: avatarInk(u.avatar_seed || u.username),
                              }}
                            >
                              {initials(u.display_name)}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[15px] font-bold text-foreground">
                                {u.display_name}
                              </span>
                              {entry.is_verified && <VerifiedBadge size="sm" label="" />}
                              <BrokerIcon brokerSource={entry.broker_source} size="xs" />
                              <TraderTag tag={u.trader_tag} size="xs" />
                            </div>
                            <span className="block truncate font-mono text-[11.5px] text-muted">
                              @{u.username} · {entry.trade_count} trades
                            </span>
                          </div>
                        </Link>

                        <span
                          className={`shrink-0 rounded-2xl px-3 py-1.5 font-mono tabular-nums text-[15px] font-extrabold ${
                            pnl > 0
                              ? "bg-profit-soft text-profit"
                              : pnl < 0
                                ? "bg-loss-soft text-loss"
                                : "bg-surface-alt text-foreground"
                          }`}
                        >
                          {pnl > 0 ? "▲ " : pnl < 0 ? "▼ " : ""}
                          {formatSignedCompact(pnl)}
                        </span>
                      </div>

                      <TradeDetailsChips details={entry.trade_details} compact />

                      {entry.note && (
                        <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-ink-soft">
                          {entry.note}
                        </p>
                      )}

                      <div className="mt-3.5 flex items-center gap-2.5">
                        {isAuthenticated && user?.username !== u.username ? (
                          <button
                            type="button"
                            onClick={() => {
                              hapticTap();
                              setDmTarget(u.username);
                              setActiveTab("chats");
                            }}
                            className="flex-1 rounded-2xl bg-brand py-2.5 text-[12.5px] font-semibold text-white shadow-xs active:scale-95 transition"
                          >
                            Message Trader
                          </button>
                        ) : (
                          <Link
                            href={`/u/${u.username}`}
                            className="flex-1 rounded-2xl bg-surface-alt py-2.5 text-center text-[12.5px] font-semibold text-foreground"
                          >
                            View Profile
                          </Link>
                        )}
                        <Link
                          href={`/u/${u.username}`}
                          className="rounded-2xl border border-line px-4 py-2.5 text-[12.5px] font-semibold text-ink-soft active:scale-95 transition"
                        >
                          Profile
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: TRADER CHATS (Kept mounted for 0ms instant switching!) */}
        <div
          className={
            activeTab === "chats"
              ? "relative flex h-full flex-col overflow-hidden bg-surface"
              : "hidden"
          }
        >
          {authLoading ? (
            <div className="space-y-3 p-4 animate-pulse">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-full bg-surface-alt" />
                  <div className="flex-1 space-y-2">
                    <div className="h-4 w-36 rounded bg-surface-alt" />
                    <div className="h-3 w-48 rounded bg-surface-alt" />
                  </div>
                </div>
              ))}
            </div>
          ) : isAuthenticated ? (
            <>
              <div className="flex-1 min-h-0 overflow-hidden">
                <MessagesPanel
                  activeChatUsername={dmTarget}
                  onSelectChat={setDmTarget}
                  fullScreenMobile
                  onThreadChange={setInChatThread}
                  onRegisterBackHandler={(fn) => {
                    chatBackHandlerRef.current = fn;
                  }}
                />
              </div>

              {!inChatThread && (
                <button
                  type="button"
                  aria-label="Start new trader chat"
                  onClick={() => {
                    hapticTap(10);
                    setNewChatOpen(true);
                  }}
                  className="absolute bottom-4 right-4 z-20 grid h-14 w-14 place-items-center rounded-2xl bg-brand text-white shadow-xl active:scale-90 transition"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-6 w-6">
                    <path d="M12 5v14M5 12h14" strokeLinecap="round" />
                  </svg>
                </button>
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <div className="w-full max-w-sm rounded-3xl border border-line bg-surface p-6 shadow-sm">
                <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-2xl bg-brand-soft text-brand">
                  <svg viewBox="0 0 24 24" fill="none" className="h-7 w-7">
                    <path
                      d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <h2 className="text-[18px] font-bold text-foreground">
                  Trader Direct Chat
                </h2>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft">
                  Sign in to chat 1-on-1 with verified traders, get real-time message alerts,
                  and share P&amp;L cards.
                </p>
                <div className="mt-5 flex flex-col gap-2.5">
                  <Link
                    href="/login"
                    className="btn-base btn-primary w-full rounded-xl py-3 text-[14px]"
                  >
                    Sign In to Chat
                  </Link>
                  <Link
                    href="/register"
                    className="btn-base w-full rounded-xl border border-line bg-surface-alt py-3 text-[13.5px] font-semibold text-foreground"
                  >
                    Create Free Account
                  </Link>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* TAB: REPORTS (Mobile Native View) */}
        {activeTab === "reports" && (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
            <div className="rounded-3xl bg-gradient-to-br from-[#0B1F44] via-[#122D61] to-[#1D4ED8] p-4 text-white shadow-md">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-200">
                  Broker-Verified Market Report
                </span>
                {reportsOverview?.latest_day && (
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 font-mono text-[10.5px] font-semibold">
                    {reportsOverview.latest_day}
                  </span>
                )}
              </div>
              <h2 className="mt-1.5 text-[18px] font-bold tracking-tight">
                Indian Retail Traders P&amp;L
              </h2>
              <p className="mt-1 text-[12px] text-blue-100/85">
                Live verified outcomes across Upstox, Angel One &amp; Dhan — zero manual entries.
              </p>

              {reportsLoading && !reportsOverview ? (
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-16 animate-pulse rounded-2xl bg-white/10" />
                  ))}
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-3 gap-2">
                  {[
                    { label: "Today", stat: reportsOverview?.daily },
                    { label: "This Month", stat: reportsOverview?.monthly },
                    { label: "This Year", stat: reportsOverview?.yearly },
                  ].map(({ label, stat }) => {
                    const val = stat?.net_pnl_total ?? 0;
                    return (
                      <div key={label} className="rounded-2xl bg-white/10 p-2.5">
                        <span className="block text-[10px] text-blue-200/85">{label}</span>
                        <span
                          className={`mt-0.5 block font-mono tabular-nums text-[13px] font-bold ${
                            val > 0 ? "text-emerald-300" : val < 0 ? "text-rose-300" : "text-white"
                          }`}
                        >
                          {stat ? formatSignedINR(val) : "—"}
                        </span>
                        <span className="mt-0.5 block text-[10px] text-blue-100/75">
                          {stat ? `${stat.win_pct}% win` : ""}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {reportsOverview?.daily && (
              <div className="rounded-2xl border border-line bg-surface p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-bold text-foreground">Latest Session Breakdown</h3>
                  <span className="font-mono text-[11px] text-muted">
                    {reportsOverview.daily.unique_traders} traders
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 text-[12px]">
                  <div className="rounded-xl bg-profit-soft/60 p-3">
                    <span className="block text-[10.5px] font-medium text-muted">Profitable</span>
                    <span className="mt-0.5 block font-mono text-[15px] font-bold text-profit">
                      {reportsOverview.daily.profitable_count} ({reportsOverview.daily.win_pct}%)
                    </span>
                  </div>
                  <div className="rounded-xl bg-loss-soft/60 p-3">
                    <span className="block text-[10.5px] font-medium text-muted">In Loss</span>
                    <span className="mt-0.5 block font-mono text-[15px] font-bold text-loss">
                      {reportsOverview.daily.losing_count} ({(100 - reportsOverview.daily.win_pct).toFixed(1)}%)
                    </span>
                  </div>
                  <div className="rounded-xl bg-surface-alt p-3">
                    <span className="block text-[10.5px] font-medium text-muted">Top Session</span>
                    <span className="mt-0.5 block font-mono text-[14px] font-bold text-profit">
                      {formatSignedINR(reportsOverview.daily.biggest_gain)}
                    </span>
                  </div>
                  <div className="rounded-xl bg-surface-alt p-3">
                    <span className="block text-[10.5px] font-medium text-muted">Worst Session</span>
                    <span className="mt-0.5 block font-mono text-[14px] font-bold text-loss">
                      {formatSignedINR(reportsOverview.daily.biggest_loss)}
                    </span>
                  </div>
                </div>
                {(reportsOverview.daily.est_brokerage || reportsOverview.daily.est_stt_taxes) ? (
                  <div className="rounded-xl border border-line/70 bg-surface-alt px-3 py-2 text-[11.5px] text-ink-soft">
                    Est. Brokerage &amp; STT today:{" "}
                    <span className="font-mono font-semibold text-foreground">
                      {formatSignedINR(-((reportsOverview.daily.est_brokerage ?? 0) + (reportsOverview.daily.est_stt_taxes ?? 0)))}
                    </span>{" "}
                    across {reportsOverview.daily.total_trades ?? 0} trades
                  </div>
                ) : null}
              </div>
            )}

            {(reportsOverview?.recent_days?.length ?? 0) > 0 && (
              <div className="rounded-2xl border border-line bg-surface p-4 space-y-2.5">
                <h3 className="text-[14px] font-bold text-foreground">Recent Trading Days</h3>
                <div className="divide-y divide-line">
                  {reportsOverview!.recent_days.slice(0, 7).map((d) => (
                    <Link
                      key={d.date}
                      href={`/indian-retail-traders/daily/${d.date}`}
                      className="flex items-center justify-between py-2.5 text-[12.5px]"
                    >
                      <div>
                        <span className="font-semibold text-foreground">{d.date}</span>
                        <span className="ml-2 font-mono text-[11px] text-muted">
                          {d.trader_count} traders · {d.win_pct}% green
                        </span>
                      </div>
                      <span
                        className={`font-mono font-bold ${
                          d.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                        }`}
                      >
                        {formatSignedINR(d.net_pnl_total)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {reportsIndex && (reportsIndex.months.length > 0 || reportsIndex.years.length > 0) && (
              <div className="rounded-2xl border border-line bg-surface p-4 space-y-2.5">
                <h3 className="text-[14px] font-bold text-foreground">Archives</h3>
                <div className="flex flex-wrap gap-2">
                  {reportsIndex.months.slice(0, 6).map((ym) => {
                    const [y, m] = ym.split("-");
                    return (
                      <Link
                        key={ym}
                        href={`/indian-retail-traders/monthly/${y}/${m}`}
                        className="rounded-xl border border-line bg-surface-alt px-3 py-1.5 font-mono text-[11.5px] font-semibold text-foreground"
                      >
                        {ym}
                      </Link>
                    );
                  })}
                  {reportsIndex.years.slice(0, 3).map((y) => (
                    <Link
                      key={y}
                      href={`/indian-retail-traders/yearly/${y}`}
                      className="rounded-xl border border-brand/30 bg-brand-soft px-3 py-1.5 font-mono text-[11.5px] font-semibold text-brand"
                    >
                      {y} Full Year
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: COMMUNITIES */}
        {activeTab === "communities" && (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-3.5">
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={commSearch}
                onChange={(e) => setCommSearch(e.target.value)}
                placeholder="Explore trading communities..."
                className="flex-1 rounded-2xl border border-line bg-surface px-4 py-2.5 text-[13.5px] text-foreground focus:border-brand focus:outline-none"
              />
              <Link
                href="/community"
                className="shrink-0 rounded-2xl bg-brand px-4 py-2.5 text-[12.5px] font-semibold text-white active:scale-95 transition"
              >
                Create
              </Link>
            </div>

            {commLoading && communities.length === 0 ? (
              <div className="space-y-3 pb-4">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="h-24 rounded-3xl border border-line bg-surface p-4 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredCommunities.length === 0 ? (
              <div className="rounded-3xl border border-line bg-surface p-8 text-center text-[13.5px] text-ink-soft">
                No communities found.
              </div>
            ) : (
              <div className="space-y-3 pb-4">
                {filteredCommunities.map((c) => (
                  <div
                    key={c.community_id}
                    className="flex items-center justify-between gap-3 rounded-3xl border border-line bg-surface p-4 shadow-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-[15px] font-bold text-foreground">
                          {c.name}
                        </h3>
                        {c.is_member && (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand">
                            JOINED
                          </span>
                        )}
                      </div>
                      {c.description && (
                        <p className="mt-1 line-clamp-2 text-[12.5px] text-ink-soft">
                          {c.description}
                        </p>
                      )}
                      <div className="mt-2 flex items-center gap-3 text-[11.5px] text-muted">
                        <span>{c.member_count} members</span>
                        <span>{c.groups.length} groups</span>
                        {c.cumulative_verified_pnl !== undefined &&
                          c.cumulative_verified_pnl !== 0 && (
                            <span
                              className={`font-mono font-semibold ${
                                c.cumulative_verified_pnl > 0 ? "text-profit" : "text-loss"
                              }`}
                            >
                              {formatSignedCompact(c.cumulative_verified_pnl)} verified
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {c.is_member ? (
                        <Link
                          href="/community"
                          className="rounded-2xl border border-brand bg-brand-soft px-4 py-2 text-[12.5px] font-semibold text-brand active:scale-95 transition"
                        >
                          Open
                        </Link>
                      ) : isAuthenticated ? (
                        <button
                          type="button"
                          disabled={joiningId === c.community_id}
                          onClick={() => void handleJoinCommunity(c.community_id)}
                          className="btn-base btn-primary rounded-2xl px-4 py-2 text-[12.5px] active:scale-95 transition"
                        >
                          {joiningId === c.community_id ? "..." : "Join"}
                        </button>
                      ) : (
                        <Link
                          href="/login"
                          className="btn-base btn-primary rounded-2xl px-4 py-2 text-[12.5px]"
                        >
                          Join
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: PUBLISH & BROKER SYNC (In-App — No Leaving to Browser!) */}
        {activeTab === "publish" && (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
            {publishNotice && (
              <div
                className={`rounded-2xl border px-4 py-3 text-[13px] font-medium ${
                  publishNotice.tone === "success"
                    ? "border-profit/30 bg-profit-soft text-profit"
                    : "border-loss/30 bg-loss-soft text-loss"
                }`}
              >
                {publishNotice.text}
              </div>
            )}

            <div className="rounded-3xl border border-line bg-surface p-5 shadow-xs space-y-4">
              <div>
                <span className="badge border-brand/20 bg-brand-soft text-brand mb-2">
                  In-App Broker Sync
                </span>
                <h2 className="text-[17px] font-bold text-foreground">
                  Publish Today&apos;s Verified P&amp;L
                </h2>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
                  Connect Upstox or Angel One inside the app with read-only permissions and
                  sync your realised P&amp;L with one tap.
                </p>
              </div>

              {!isAuthenticated ? (
                <Link
                  href="/login"
                  className="btn-base btn-primary w-full rounded-2xl py-3 text-[14px]"
                >
                  Sign In to Connect Broker
                </Link>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={syncBusy}
                    onClick={() => void handleSyncPnl()}
                    className="btn-base btn-primary w-full rounded-2xl py-3 text-[14px] active:scale-95 transition disabled:opacity-60"
                  >
                    {syncBusy
                      ? "Fetching from Broker..."
                      : "Sync & Publish Today's P&L"}
                  </button>

                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    {(["upstox", "angel_one", "dhan"] as const).map((broker) => {
                      const linked = linkedBrokers.find(
                        (b) =>
                          b.broker_name.toLowerCase().replace(/\s+/g, "_") === broker &&
                          b.is_active,
                      );
                      const label =
                        broker === "upstox"
                          ? "Upstox"
                          : broker === "dhan"
                            ? "Dhan"
                            : "Angel One";
                      return (
                        <button
                          key={broker}
                          type="button"
                          disabled={brokerBusy === broker}
                          onClick={() => void handleConnectBroker(broker)}
                          className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-surface-alt px-3 py-2.5 text-center text-[12.5px] font-semibold text-foreground active:scale-95 transition disabled:opacity-60"
                        >
                          <BrokerIcon brokerSource={label} size="sm" />
                          {brokerBusy === broker
                            ? "Opening..."
                            : linked
                              ? `✓ Reconnect ${label}`
                              : `Connect ${label}`}
                        </button>
                      );
                    })}
                  </div>

                  <Link
                    href="/publish"
                    className="block pt-1 text-center text-[12.5px] font-semibold text-brand hover:underline"
                  >
                    Past Publish History →
                  </Link>
                </div>
              )}
            </div>

            <div className="rounded-3xl border border-line bg-surface p-5 shadow-xs space-y-3">
              <h3 className="text-[15px] font-semibold text-foreground">
                Account &amp; UPI Tipping
              </h3>
              <p className="text-[12.5px] text-ink-soft">
                Configure your verified UPI VPA or manage your profile settings.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Link
                  href="/settings"
                  className="flex-1 rounded-2xl border border-line bg-surface-alt py-2.5 text-center text-[13px] font-semibold text-foreground"
                >
                  Settings &amp; UPI
                </Link>
                {isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap(10);
                      void logout();
                    }}
                    className="flex-1 rounded-2xl border border-loss/30 bg-loss-soft/50 py-2.5 text-center text-[13px] font-semibold text-loss active:scale-95 transition"
                  >
                    Log out
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Thumb-Zone Bottom Sheet for New Trader Chat */}
      <AnimatePresence>
        {newChatOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setNewChatOpen(false)}
            className="fixed inset-0 z-50 flex items-end bg-black/50 backdrop-blur-xs"
          >
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-3xl border-t border-line bg-surface p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl"
            >
              <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-line-strong" />
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-[16px] font-bold text-foreground">
                  New Trader Chat
                </h3>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(false)}
                  className="rounded-full bg-surface-alt px-3 py-1 text-[12px] font-semibold text-ink-soft"
                >
                  Close
                </button>
              </div>

              <input
                type="search"
                autoFocus
                value={traderQuery}
                onChange={(e) => setTraderQuery(e.target.value)}
                placeholder="Type trader name or @username..."
                className="w-full rounded-2xl border border-line bg-surface-alt px-4 py-3 text-[14px] text-foreground focus:border-brand focus:outline-none"
              />

              <div className="mt-3 max-h-64 overflow-y-auto space-y-1.5">
                {searchingTraders ? (
                  <p className="py-4 text-center text-[13px] text-ink-soft">
                    Searching traders...
                  </p>
                ) : traderQuery.trim().length < 2 ? (
                  <p className="py-4 text-center text-[12.5px] text-muted">
                    Enter at least 2 characters to find a trader.
                  </p>
                ) : traderResults.length === 0 ? (
                  <p className="py-4 text-center text-[13px] text-ink-soft">
                    No matching traders found.
                  </p>
                ) : (
                  traderResults.map((t) => (
                    <button
                      key={t.user_id}
                      type="button"
                      onClick={() => {
                        hapticTap();
                        setDmTarget(t.username);
                        setTraderQuery("");
                        setTraderResults([]);
                        setNewChatOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-2xl border border-line bg-surface-alt/50 px-3.5 py-2.5 text-left active:scale-[0.98] transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[12px] font-bold"
                          style={{
                            background: avatarTint(t.avatar_seed || t.username),
                            color: avatarInk(t.avatar_seed || t.username),
                          }}
                        >
                          {initials(t.display_name)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="truncate text-[14px] font-semibold text-foreground">
                              {t.display_name}
                            </span>
                            {t.is_verified_publisher && <VerifiedBadge size="sm" label="" />}
                            <TraderTag tag={t.trader_tag} size="xs" />
                          </div>
                          <span className="block font-mono text-[11.5px] text-muted">
                            @{t.username}
                          </span>
                        </div>
                      </div>
                      <span className="rounded-xl bg-brand px-3 py-1.5 text-[12px] font-semibold text-white">
                        Chat
                      </span>
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Native Mobile Bottom Navigation Bar */}
      {!hideShellChrome && (
        <nav className="shrink-0 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_12px_rgba(0,0,0,0.04)]">
          {(
            [
              { id: "pulse", label: "Pulse", badge: 0 },
              { id: "reports", label: "Reports", badge: 0 },
              { id: "chats", label: "Chat", badge: unreadTotal },
              { id: "communities", label: "Community", badge: 0 },
              { id: "publish", label: "Publish", badge: 0 },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.id;
            const className = `relative flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold active:scale-95 transition ${
              active ? "text-brand" : "text-ink-soft"
            }`;
            const icon = (
              <span
                className={`relative grid h-7 w-12 place-items-center rounded-full transition-colors ${
                  active ? "bg-brand-soft" : ""
                }`}
              >
                {tab.id === "pulse" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5">
                    <path d="M18 20V10M12 20V4M6 20v-6" strokeLinecap="round" />
                  </svg>
                )}
                {tab.id === "reports" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5">
                    <path d="M4 19V9m6 10V5m6 14v-7m4 7H3" strokeLinecap="round" />
                  </svg>
                )}
                {tab.id === "chats" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {tab.id === "communities" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {tab.id === "publish" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className="h-5 w-5">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v8M8 12h8" strokeLinecap="round" />
                  </svg>
                )}
                {tab.badge > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-sm">
                    {tab.badge > 99 ? "99+" : tab.badge}
                  </span>
                )}
              </span>
            );

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTabSwitch(tab.id)}
                className={className}
              >
                {icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      <HowItWorksModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      {editProfileOpen && (
        <EditProfileModal
          open={editProfileOpen}
          onClose={() => setEditProfileOpen(false)}
        />
      )}
      <DailyCampaignModal onPublishClick={() => setActiveTab("publish")} />
    </div>
  );
}
