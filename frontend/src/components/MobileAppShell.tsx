"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { HowItWorksModal } from "@/components/HowItWorksModal";
import { MessagesPanel } from "@/components/MessagesPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { communitiesApi, messagesApi, publicApi, socialApi } from "@/lib/api";
import { avatarInk, avatarTint, formatSignedCompact, initials } from "@/lib/format";
import type {
  CommunityItem,
  DirectMessage,
  LeaderboardEntry,
  PublicUser,
  Sentiment,
} from "@/lib/types";
import { type ChatWsEvent, useChatSocket } from "@/lib/useChatSocket";

type AppTab = "pulse" | "chats" | "communities" | "publish";

interface NativeAndroidBridge {
  showChatNotification?: (title: string, body: string) => void;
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

function triggerAndroidNotification(title: string, body: string) {
  if (typeof window === "undefined") return;
  const win = window as unknown as {
    NetPnLAndroid?: NativeAndroidBridge;
    Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotifications } };
  };

  if (win.NetPnLAndroid?.showChatNotification) {
    win.NetPnLAndroid.showChatNotification(title, body);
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
            channelId: "netpnl_chat_messages",
          },
        ],
      })
      .catch(() => {});
  }
}

export function MobileAppShell() {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>("chats");
  const [sentiment, setSentiment] = useState<Sentiment | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(true);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const prevUnreadRef = useRef<number | null>(null);
  const [dmTarget, setDmTarget] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [incomingBanner, setIncomingBanner] = useState<{
    sender: string;
    body: string;
    username?: string;
  } | null>(null);

  // Trader search inside Chat tab
  const [traderQuery, setTraderQuery] = useState("");
  const [traderResults, setTraderResults] = useState<PublicUser[]>([]);
  const [searchingTraders, setSearchingTraders] = useState(false);

  // Communities tab state
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [commLoading, setCommLoading] = useState(false);
  const [commSearch, setCommSearch] = useState("");
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // Pulse / Feed tab state
  const [feedItems, setFeedItems] = useState<LeaderboardEntry[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedSort, setFeedSort] = useState<"recent" | "best" | "worst">("recent");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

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

  // Live production sentiment polling (Total P&L, Verified, Active Traders, % Profitable)
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const data = await publicApi.sentiment();
        if (!cancelled) setSentiment(data);
      } catch {
        // Keep last known sentiment
      } finally {
        if (!cancelled) setSentimentLoading(false);
      }
    };
    void run();
    const id = setInterval(() => void run(), 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  // Poll unread chat count so footer badge & notification fallback stay accurate
  const syncUnread = useCallback(
    async (notifyOnIncrease = false) => {
      if (!isAuthenticated) {
        prevUnreadRef.current = 0;
        setUnreadTotal(0);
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
          const diff = nextCount - prevUnreadRef.current;
          triggerAndroidNotification(
            "NetPnL Chat",
            `You have ${diff} new unread message${diff > 1 ? "s" : ""}`,
          );
        }
        prevUnreadRef.current = nextCount;
        setUnreadTotal(nextCount);
      } catch {
        // Ignore transient errors
      }
    },
    [isAuthenticated],
  );

  useEffect(() => {
    if (authLoading) return;
    const t = setTimeout(() => {
      void syncUnread(false);
    }, 0);
    const id = setInterval(() => {
      void syncUnread(true);
    }, 15_000);
    return () => {
      clearTimeout(t);
      clearInterval(id);
    };
  }, [authLoading, syncUnread]);

  // Real-time WebSocket listener for WhatsApp-style status-bar + in-app notifications
  const handleWsEvent = useCallback(
    (event: ChatWsEvent) => {
      if (event.type === "message.new" && event.message) {
        const msg = event.message as Partial<DirectMessage> & {
          sender_display_name?: string;
          sender_username?: string;
        };
        if (user && msg.sender_id !== user.user_id) {
          const sender = msg.sender_display_name || msg.sender_username || "Trader";
          const preview = msg.body?.trim() || "Sent a media attachment";
          triggerAndroidNotification(sender, preview.slice(0, 140));
          setIncomingBanner({
            sender,
            body: preview.slice(0, 90),
            username: msg.sender_username,
          });
          setUnreadTotal((c) => {
            const next = c + 1;
            prevUnreadRef.current = next;
            return next;
          });
        }
      } else if (event.type === "messages.read") {
        void syncUnread(false);
      }
    },
    [user, syncUnread],
  );

  useChatSocket({
    enabled: isAuthenticated,
    onEvent: handleWsEvent,
    onResync: () => {
      void syncUnread(false);
    },
  });

  // Auto-dismiss in-app notification banner after 4s
  useEffect(() => {
    if (!incomingBanner) return;
    const t = setTimeout(() => setIncomingBanner(null), 4000);
    return () => clearTimeout(t);
  }, [incomingBanner]);

  // Quick trader search in Chat tab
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
        .search(q, 8)
        .then((res) => {
          if (!cancelled) {
            setTraderResults(
              (res.traders ?? []).filter((u) => u.username !== user?.username).slice(0, 6),
            );
          }
        })
        .catch(() => {
          if (!cancelled) setTraderResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingTraders(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [traderQuery, user?.username]);

  // Load communities when Communities tab is active
  useEffect(() => {
    if (activeTab !== "communities" || authLoading) return;
    let cancelled = false;
    const t = setTimeout(() => {
      if (!cancelled) setCommLoading(true);
    }, 0);
    communitiesApi
      .list()
      .then((data) => {
        if (!cancelled) setCommunities(data);
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(t);
        if (!cancelled) setCommLoading(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [activeTab, authLoading, isAuthenticated]);

  // Load live P&L feed when Pulse tab is active
  useEffect(() => {
    if (activeTab !== "pulse") return;
    let cancelled = false;
    const t = setTimeout(() => {
      if (!cancelled) setFeedLoading(true);
    }, 0);
    publicApi
      .leaderboard({
        scope: "today",
        sort: feedSort,
        verifiedOnly,
      })
      .then((data) => {
        if (!cancelled) setFeedItems(data.entries ?? []);
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(t);
        if (!cancelled) setFeedLoading(false);
      });
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [activeTab, feedSort, verifiedOnly]);

  const handleJoinCommunity = async (communityId: string) => {
    if (!isAuthenticated) return;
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

  const totalPnl = sentiment?.net_pnl_total ?? 0;
  const verifiedPnl = sentiment?.verified_net_pnl ?? 0;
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

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas text-foreground select-none [touch-action:manipulation]">
      {/* Native-Style App Header with Safe Top Breathing Room */}
      <header className="shrink-0 bg-[#0B1F44] pt-[max(0.45rem,env(safe-area-inset-top))] text-white shadow-md">
        <div className="flex h-13 items-center justify-between px-4">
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
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[17px] font-bold tracking-tight">
                  Net<span className="text-[#60A5FA]">PnL</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Help Manual"
              className="grid h-8.5 w-8.5 place-items-center rounded-full bg-white/10 text-[13px] font-bold text-white active:scale-95 transition"
            >
              ?
            </button>
            {isAuthenticated && user ? (
              <Link
                href="/settings"
                className="flex items-center gap-1.5 rounded-full bg-white/12 p-0.5 pr-2.5 text-[12px] font-semibold text-white active:scale-95 transition"
              >
                {user.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatar_url}
                    alt={user.display_name}
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span
                    className="grid h-7 w-7 place-items-center rounded-full text-[10px] font-bold"
                    style={{
                      background: avatarTint(user.avatar_seed || user.username),
                      color: avatarInk(user.avatar_seed || user.username),
                    }}
                  >
                    {initials(user.display_name)}
                  </span>
                )}
                <span className="max-w-[72px] truncate">{user.display_name.split(" ")[0]}</span>
              </Link>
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

        {/* Native 2x2 Live Production Market Pulse Strip */}
        <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 bg-[#081734] px-3 py-2 sm:grid-cols-4">
          <div className="flex items-center justify-between rounded-xl bg-white/8 px-2.5 py-1.5">
            <span className="text-[10.5px] font-medium text-blue-200/80">Total P&amp;L</span>
            <span
              className={`font-mono text-[12.5px] font-bold ${
                totalPnl > 0
                  ? "text-emerald-300"
                  : totalPnl < 0
                    ? "text-rose-300"
                    : "text-white"
              }`}
            >
              {sentimentLoading ? "..." : formatSignedCompact(totalPnl)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-white/8 px-2.5 py-1.5">
            <span className="text-[10.5px] font-medium text-blue-200/80">Verified P&amp;L</span>
            <span
              className={`font-mono text-[12.5px] font-bold ${
                verifiedPnl > 0
                  ? "text-emerald-300"
                  : verifiedPnl < 0
                    ? "text-rose-300"
                    : "text-white"
              }`}
            >
              {sentimentLoading ? "..." : formatSignedCompact(verifiedPnl)}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-white/8 px-2.5 py-1.5">
            <span className="text-[10.5px] font-medium text-blue-200/80">Verified / Active</span>
            <span className="font-mono text-[12px] font-bold text-white">
              {sentimentLoading ? "..." : `${verifiedCount} / ${activeTraders}`}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl bg-white/8 px-2.5 py-1.5">
            <span className="text-[10.5px] font-medium text-blue-200/80">Profitable</span>
            <span className="font-mono text-[12.5px] font-bold text-emerald-300">
              {sentimentLoading ? "..." : `${winPct}%`}
            </span>
          </div>
        </div>
      </header>

      {/* In-App Floating WhatsApp-Style Message Banner */}
      {incomingBanner && (
        <button
          type="button"
          onClick={() => {
            if (incomingBanner.username) setDmTarget(incomingBanner.username);
            setActiveTab("chats");
            setIncomingBanner(null);
          }}
          className="mx-3 mt-2 flex items-center justify-between gap-3 rounded-2xl border border-brand/30 bg-surface px-3.5 py-2.5 text-left shadow-lg active:scale-[0.98] transition"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-bold text-brand">
              {incomingBanner.sender}
            </p>
            <p className="truncate text-[12px] text-foreground">{incomingBanner.body}</p>
          </div>
          <span className="shrink-0 rounded-full bg-brand px-2.5 py-1 text-[11px] font-semibold text-white">
            Reply
          </span>
        </button>
      )}

      {/* Main Content Area */}
      <div className="relative flex-1 overflow-hidden">
        {/* TAB 1: PULSE (Market Pulse & Interactive Trader Feed) */}
        {activeTab === "pulse" && (
          <div className="h-full overflow-y-auto px-3.5 py-3 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    { id: "recent", label: "All Live" },
                    { id: "best", label: "Top Profits" },
                    { id: "worst", label: "Losses" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFeedSort(item.id)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold active:scale-95 transition ${
                      feedSort === item.id
                        ? "bg-brand text-white shadow-sm"
                        : "border border-line bg-surface text-ink-soft"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setVerifiedOnly((v) => !v)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-[12px] font-semibold active:scale-95 transition ${
                    verifiedOnly
                      ? "border border-brand bg-brand-soft text-brand"
                      : "border border-line bg-surface text-ink-soft"
                  }`}
                >
                  ✓ Verified
                </button>
              </div>
            </div>

            {feedLoading ? (
              <div className="py-12 text-center text-[13px] text-ink-soft">
                Loading live traders...
              </div>
            ) : feedItems.length === 0 ? (
              <div className="rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-ink-soft">
                No P&amp;L entries posted yet today.
              </div>
            ) : (
              <div className="space-y-2.5 pb-4">
                {feedItems.map((entry) => {
                  const pnl = entry.net_pnl;
                  const u = entry.user;
                  return (
                    <div
                      key={u.user_id + (entry.record_id ?? entry.rank)}
                      className="rounded-2xl border border-line bg-surface p-3.5 shadow-xs"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <Link
                          href={`/u/${u.username}`}
                          className="flex min-w-0 items-center gap-2.5"
                        >
                          {u.avatar_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={u.avatar_url}
                              alt={u.display_name}
                              className="h-10 w-10 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span
                              className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[12px] font-bold"
                              style={{
                                background: avatarTint(u.avatar_seed || u.username),
                                color: avatarInk(u.avatar_seed || u.username),
                              }}
                            >
                              {initials(u.display_name)}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1">
                              <span className="truncate text-[14px] font-bold text-foreground">
                                {u.display_name}
                              </span>
                              {entry.is_verified && <VerifiedBadge size="sm" />}
                            </div>
                            <span className="block truncate font-mono text-[11px] text-muted">
                              @{u.username} · {entry.trade_count} trades
                            </span>
                          </div>
                        </Link>

                        <div className="text-right shrink-0">
                          <span
                            className={`block font-mono text-[15px] font-bold ${
                              pnl > 0
                                ? "text-profit"
                                : pnl < 0
                                  ? "text-loss"
                                  : "text-foreground"
                            }`}
                          >
                            {formatSignedCompact(pnl)}
                          </span>
                        </div>
                      </div>

                      {entry.note && (
                        <p className="mt-2 line-clamp-2 text-[12.5px] leading-relaxed text-ink-soft">
                          {entry.note}
                        </p>
                      )}

                      <div className="mt-3 flex items-center gap-2 border-t border-line pt-2.5">
                        {isAuthenticated && user?.username !== u.username ? (
                          <button
                            type="button"
                            onClick={() => {
                              setDmTarget(u.username);
                              setActiveTab("chats");
                            }}
                            className="flex-1 rounded-xl bg-brand-soft py-2 text-[12px] font-semibold text-brand active:scale-95 transition"
                          >
                            💬 Chat with Trader
                          </button>
                        ) : (
                          <Link
                            href={`/u/${u.username}`}
                            className="flex-1 rounded-xl bg-surface-alt py-2 text-center text-[12px] font-semibold text-foreground"
                          >
                            View Profile
                          </Link>
                        )}
                        <Link
                          href={`/u/${u.username}`}
                          className="rounded-xl border border-line px-3.5 py-2 text-[12px] font-semibold text-ink-soft active:scale-95 transition"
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

        {/* TAB 2: TRADER CHATS (2nd footer tab — 1-on-1 Trader Chats & Unread Count) */}
        {activeTab === "chats" && (
          <div className="flex h-full flex-col overflow-hidden">
            {authLoading ? (
              <div className="grid flex-1 place-items-center text-[13px] text-ink-soft">
                Loading trader chats...
              </div>
            ) : isAuthenticated ? (
              <>
                {/* Find Any Trader to Start a Direct Chat */}
                {!dmTarget && (
                  <div className="shrink-0 border-b border-line bg-surface px-3.5 py-2.5">
                    <div className="relative">
                      <input
                        type="search"
                        value={traderQuery}
                        onChange={(e) => setTraderQuery(e.target.value)}
                        placeholder="Search trader @username to start chat..."
                        className="w-full rounded-xl border border-line bg-surface-alt px-3.5 py-2 text-[13px] text-foreground focus:border-brand focus:outline-none"
                      />
                      {(searchingTraders || traderResults.length > 0) && (
                        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-2xl border border-line bg-surface shadow-xl">
                          {searchingTraders ? (
                            <div className="px-3.5 py-2.5 text-[12px] text-ink-soft">
                              Searching traders...
                            </div>
                          ) : (
                            traderResults.map((t) => (
                              <button
                                key={t.user_id}
                                type="button"
                                onClick={() => {
                                  setDmTarget(t.username);
                                  setTraderQuery("");
                                  setTraderResults([]);
                                }}
                                className="flex w-full items-center justify-between border-b border-line/60 px-3.5 py-2.5 text-left last:border-b-0 hover:bg-surface-alt active:bg-brand-soft/40"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1">
                                    <span className="truncate text-[13px] font-semibold text-foreground">
                                      {t.display_name}
                                    </span>
                                    {t.is_verified_publisher && <VerifiedBadge size="sm" />}
                                  </div>
                                  <span className="block font-mono text-[11px] text-muted">
                                    @{t.username}
                                  </span>
                                </div>
                                <span className="rounded-lg bg-brand px-2.5 py-1 text-[11px] font-semibold text-white">
                                  Chat
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex-1 overflow-hidden">
                  <MessagesPanel
                    activeChatUsername={dmTarget}
                    onSelectChat={setDmTarget}
                  />
                </div>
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
        )}

        {/* TAB 3: COMMUNITIES */}
        {activeTab === "communities" && (
          <div className="h-full overflow-y-auto px-3.5 py-3 space-y-3">
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={commSearch}
                onChange={(e) => setCommSearch(e.target.value)}
                placeholder="Explore trading communities..."
                className="flex-1 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-[13px] text-foreground focus:border-brand focus:outline-none"
              />
              <Link
                href="/community"
                className="shrink-0 rounded-xl bg-brand px-3.5 py-2.5 text-[12px] font-semibold text-white active:scale-95 transition"
              >
                Create
              </Link>
            </div>

            {commLoading ? (
              <div className="py-12 text-center text-[13px] text-ink-soft">
                Loading communities...
              </div>
            ) : filteredCommunities.length === 0 ? (
              <div className="rounded-2xl border border-line bg-surface p-6 text-center text-[13px] text-ink-soft">
                No communities found.
              </div>
            ) : (
              <div className="space-y-2.5 pb-4">
                {filteredCommunities.map((c) => (
                  <div
                    key={c.community_id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4 shadow-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-[14.5px] font-bold text-foreground">
                          {c.name}
                        </h3>
                        {c.is_member && (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand">
                            JOINED
                          </span>
                        )}
                      </div>
                      {c.description && (
                        <p className="mt-1 line-clamp-2 text-[12px] text-ink-soft">
                          {c.description}
                        </p>
                      )}
                      <div className="mt-2 flex items-center gap-3 text-[11px] text-muted">
                        <span>{c.member_count} members</span>
                        <span>{c.groups.length} groups</span>
                        {c.cumulative_verified_pnl !== undefined &&
                          c.cumulative_verified_pnl !== 0 && (
                            <span className="font-mono font-semibold text-foreground">
                              {formatSignedCompact(c.cumulative_verified_pnl)} verified
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {c.is_member ? (
                        <Link
                          href="/community"
                          className="rounded-xl border border-brand bg-brand-soft px-3.5 py-2 text-[12px] font-semibold text-brand active:scale-95 transition"
                        >
                          Open
                        </Link>
                      ) : isAuthenticated ? (
                        <button
                          type="button"
                          disabled={joiningId === c.community_id}
                          onClick={() => void handleJoinCommunity(c.community_id)}
                          className="btn-base btn-primary rounded-xl px-4 py-2 text-[12px] active:scale-95 transition"
                        >
                          {joiningId === c.community_id ? "..." : "Join"}
                        </button>
                      ) : (
                        <Link
                          href="/login"
                          className="btn-base btn-primary rounded-xl px-4 py-2 text-[12px]"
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

        {/* TAB 4: PUBLISH & ACCOUNT */}
        {activeTab === "publish" && (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-3.5">
            <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
              <span className="badge border-brand/20 bg-brand-soft text-brand mb-2">
                Broker OAuth Sync
              </span>
              <h2 className="text-[16px] font-bold text-foreground">
                Publish Today&apos;s Verified P&amp;L
              </h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                Connect Upstox or Angel One with read-only permissions to fetch your
                realised P&amp;L and earn the Verified badge across Chats &amp; Pulse.
              </p>
              <Link
                href="/publish"
                className="btn-base btn-primary mt-4 w-full rounded-xl py-3 text-[13.5px]"
              >
                Open Broker Sync &amp; Publish →
              </Link>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs space-y-3">
              <h3 className="text-[14.5px] font-semibold text-foreground">
                App Notifications &amp; Settings
              </h3>
              <p className="text-[12px] text-ink-soft">
                Test your Android notification bar alert or configure your UPI VPA in Settings.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    triggerAndroidNotification(
                      "NetPnL Test Alert",
                      "Real-time trader chat notifications are active!",
                    )
                  }
                  className="flex-1 rounded-xl border border-brand bg-brand-soft py-2.5 text-[12.5px] font-semibold text-brand active:scale-95 transition"
                >
                  Test Notification
                </button>
                <Link
                  href="/settings"
                  className="flex-1 rounded-xl border border-line bg-surface-alt py-2.5 text-center text-[12.5px] font-semibold text-foreground"
                >
                  Settings &amp; UPI
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Native Mobile Bottom Navigation Bar (2nd Tab = Trader Chat + Unread Count) */}
      <nav className="shrink-0 grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_12px_rgba(0,0,0,0.04)]">
        {(
          [
            { id: "pulse", label: "Pulse", badge: 0 },
            { id: "chats", label: "Chat", badge: unreadTotal },
            { id: "communities", label: "Communities", badge: 0 },
            { id: "publish", label: "Publish", badge: 0 },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-semibold active:scale-95 transition ${
                active ? "text-brand" : "text-ink-soft"
              }`}
            >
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
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <HowItWorksModal open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
