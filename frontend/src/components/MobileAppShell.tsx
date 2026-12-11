"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { HowItWorksModal } from "@/components/HowItWorksModal";
import { MessagesPanel } from "@/components/MessagesPanel";
import { ThemeToggle } from "@/components/ThemeToggle";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { communitiesApi, messagesApi, publicApi } from "@/lib/api";
import { avatarInk, avatarTint, formatSignedCompact, initials } from "@/lib/format";
import type {
  CommunityItem,
  DirectMessage,
  LeaderboardEntry,
  Sentiment,
} from "@/lib/types";
import { type ChatWsEvent, useChatSocket } from "@/lib/useChatSocket";

type AppTab = "chats" | "communities" | "feed" | "publish";

interface CapacitorLocalNotifications {
  requestPermissions?: () => Promise<{ display?: string }>;
  schedule?: (opts: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      smallIcon?: string;
    }>;
  }) => Promise<void>;
}

function getLocalNotifications(): CapacitorLocalNotifications | null {
  if (typeof window === "undefined") return null;
  const cap = (window as unknown as {
    Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotifications } };
  }).Capacitor;
  return cap?.Plugins?.LocalNotifications ?? null;
}

export function MobileAppShell() {
  const { user, isAuthenticated, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<AppTab>("chats");
  const [sentiment, setSentiment] = useState<Sentiment | null>(null);
  const [sentimentLoading, setSentimentLoading] = useState(true);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [dmTarget, setDmTarget] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  // Communities tab state
  const [communities, setCommunities] = useState<CommunityItem[]>([]);
  const [commLoading, setCommLoading] = useState(false);
  const [commSearch, setCommSearch] = useState("");
  const [joiningId, setJoiningId] = useState<string | null>(null);

  // Feed & Ranks tab state
  const [feedItems, setFeedItems] = useState<LeaderboardEntry[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedSort, setFeedSort] = useState<"recent" | "best" | "worst">("recent");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Request Android 13+ notification permission when running inside Capacitor APK
  useEffect(() => {
    const ln = getLocalNotifications();
    if (ln?.requestPermissions) {
      void ln.requestPermissions().catch(() => {});
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const data = await publicApi.sentiment();
        if (!cancelled) setSentiment(data);
      } catch {
        // Keep last known sentiment on transient network glitch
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

  // Unread chat count
  const loadUnread = useCallback(async () => {
    if (!isAuthenticated) {
      setUnreadTotal(0);
      return;
    }
    try {
      const res = await messagesApi.unreadCount();
      setUnreadTotal(res.unread_count ?? 0);
    } catch {
      // Ignore
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    if (!isAuthenticated) {
      const t = setTimeout(() => {
        if (!cancelled) setUnreadTotal(0);
      }, 0);
      return () => {
        cancelled = true;
        clearTimeout(t);
      };
    }
    messagesApi
      .unreadCount()
      .then((res) => {
        if (!cancelled) setUnreadTotal(res.unread_count ?? 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated]);

  // Trigger native Android local notification on incoming WebSocket message
  const handleWsEvent = useCallback(
    (event: ChatWsEvent) => {
      if (event.type === "message.new" && event.message) {
        const msg = event.message as Partial<DirectMessage> & {
          sender_display_name?: string;
          sender_username?: string;
        };
        if (user && msg.sender_id !== user.user_id) {
          void loadUnread();
          const ln = getLocalNotifications();
          if (ln?.schedule) {
            const sender = msg.sender_display_name || msg.sender_username || "Trader";
            const preview = msg.body?.trim() || "Sent an attachment";
            void ln
              .schedule({
                notifications: [
                  {
                    id: Math.floor(Date.now() % 2_000_000_000),
                    title: sender,
                    body: preview.slice(0, 140),
                  },
                ],
              })
              .catch(() => {});
          }
        }
      }
    },
    [user, loadUnread],
  );

  useChatSocket({
    enabled: isAuthenticated,
    onEvent: handleWsEvent,
    onResync: () => {
      void loadUnread();
    },
  });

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

  useEffect(() => {
    if (activeTab !== "feed") return;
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
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-canvas text-foreground">
      {/* Compact Communication App Top Bar + Live Production Pulse Strip */}
      <header className="shrink-0 bg-gradient-to-r from-[#0B1F44] via-[#102957] to-[#13316C] text-white shadow-md">
        <div className="flex items-center justify-between px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#1D63ED] shadow-inner">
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
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-[16px] font-bold tracking-tight">
                  Net<span className="text-[#60A5FA]">PnL</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  Live
                </span>
              </div>
              <span className="block text-[10px] text-blue-200/80">
                Trader Network
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="User Manual"
              className="grid h-8 w-8 place-items-center rounded-lg border border-white/15 bg-white/10 text-[13px] font-bold text-white hover:bg-white/20"
            >
              ?
            </button>
            {isAuthenticated && user ? (
              <Link
                href="/settings"
                className="flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 p-0.5 pr-2.5 text-[11.5px] font-semibold text-white"
              >
                {user.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={user.avatar_url}
                    alt={user.display_name}
                    className="h-6.5 w-6.5 rounded-full object-cover"
                  />
                ) : (
                  <span
                    className="grid h-6.5 w-6.5 place-items-center rounded-full text-[10px] font-bold"
                    style={{
                      background: avatarTint(user.avatar_seed || user.username),
                      color: avatarInk(user.avatar_seed || user.username),
                    }}
                  >
                    {initials(user.display_name)}
                  </span>
                )}
                <span className="max-w-[70px] truncate">{user.display_name.split(" ")[0]}</span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="rounded-lg bg-[#1D63ED] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#154EC4]"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>

        {/* Sticky Live Production KPI Strip */}
        <div className="grid grid-cols-4 gap-1.5 border-t border-white/10 bg-black/20 px-2.5 py-2">
          <div className="rounded-lg bg-white/10 px-2 py-1.5">
            <span className="block text-[9.5px] font-medium uppercase tracking-wide text-blue-200/80">
              Total P&amp;L
            </span>
            <span
              className={`block truncate font-mono text-[12.5px] font-bold ${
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

          <div className="rounded-lg bg-white/10 px-2 py-1.5">
            <span className="block text-[9.5px] font-medium uppercase tracking-wide text-blue-200/80">
              Verified P&amp;L
            </span>
            <span
              className={`block truncate font-mono text-[12.5px] font-bold ${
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

          <div className="rounded-lg bg-white/10 px-2 py-1.5">
            <span className="block text-[9.5px] font-medium uppercase tracking-wide text-blue-200/80">
              Verified / Active
            </span>
            <span className="block truncate font-mono text-[12px] font-bold text-white">
              {sentimentLoading ? "..." : `${verifiedCount} / ${activeTraders}`}
            </span>
          </div>

          <div className="rounded-lg bg-white/10 px-2 py-1.5">
            <span className="block text-[9.5px] font-medium uppercase tracking-wide text-blue-200/80">
              Profitable
            </span>
            <span className="block truncate font-mono text-[12.5px] font-bold text-emerald-300">
              {sentimentLoading ? "..." : `${winPct}%`}
            </span>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="relative flex-1 overflow-hidden">
        {/* TAB 1: CHATS (WhatsApp/Telegram primary view) */}
        {activeTab === "chats" && (
          <div className="h-full overflow-hidden">
            {authLoading ? (
              <div className="grid h-full place-items-center text-[13px] text-ink-soft">
                Loading your chats...
              </div>
            ) : isAuthenticated ? (
              <div className="h-full">
                <MessagesPanel
                  activeChatUsername={dmTarget}
                  onSelectChat={setDmTarget}
                />
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center px-6 text-center">
                <div className="card max-w-sm p-6">
                  <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand">
                    <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
                      <path
                        d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                  <h2 className="text-[17px] font-bold text-foreground">
                    Join India&apos;s Verified Trader Chat
                  </h2>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-soft">
                    Message verified traders 1-on-1, join trading communities, and share
                    broker-verified P&amp;L cards directly in chat.
                  </p>
                  <div className="mt-4 flex flex-col gap-2">
                    <Link
                      href="/login"
                      className="btn-base btn-primary w-full py-2.5 text-[13.5px]"
                    >
                      Sign In
                    </Link>
                    <Link
                      href="/register"
                      className="btn-base w-full border border-line bg-surface-alt py-2.5 text-[13px] font-semibold text-foreground"
                    >
                      Create Free Account
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: COMMUNITIES */}
        {activeTab === "communities" && (
          <div className="h-full overflow-y-auto px-3.5 py-3 space-y-3">
            <div className="flex items-center gap-2">
              <input
                type="search"
                value={commSearch}
                onChange={(e) => setCommSearch(e.target.value)}
                placeholder="Search trading communities..."
                className="flex-1 rounded-xl border border-line bg-surface px-3.5 py-2 text-[13px] text-foreground focus:border-brand focus:outline-none"
              />
              <Link
                href="/community"
                className="shrink-0 rounded-xl bg-brand px-3 py-2 text-[12px] font-semibold text-white"
              >
                Full View
              </Link>
            </div>

            {commLoading ? (
              <div className="py-12 text-center text-[13px] text-ink-soft">
                Loading communities...
              </div>
            ) : filteredCommunities.length === 0 ? (
              <div className="card p-6 text-center text-[13px] text-ink-soft">
                No communities found.
              </div>
            ) : (
              <div className="space-y-2.5 pb-4">
                {filteredCommunities.map((c) => (
                  <div
                    key={c.community_id}
                    className="card flex items-center justify-between gap-3 p-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-[14px] font-bold text-foreground">
                          {c.name}
                        </h3>
                        {c.is_member && (
                          <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-brand">
                            JOINED
                          </span>
                        )}
                      </div>
                      {c.description && (
                        <p className="mt-0.5 line-clamp-2 text-[12px] text-ink-soft">
                          {c.description}
                        </p>
                      )}
                      <div className="mt-1.5 flex items-center gap-3 text-[11px] text-muted">
                        <span>{c.member_count} members</span>
                        <span>{c.groups.length} groups</span>
                        {c.cumulative_verified_pnl !== undefined && c.cumulative_verified_pnl !== 0 && (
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
                          className="rounded-lg border border-brand bg-brand-soft px-3 py-1.5 text-[12px] font-semibold text-brand"
                        >
                          Open
                        </Link>
                      ) : isAuthenticated ? (
                        <button
                          type="button"
                          disabled={joiningId === c.community_id}
                          onClick={() => void handleJoinCommunity(c.community_id)}
                          className="btn-base btn-primary px-3.5 py-1.5 text-[12px]"
                        >
                          {joiningId === c.community_id ? "..." : "Join"}
                        </button>
                      ) : (
                        <Link
                          href="/login"
                          className="btn-base btn-primary px-3 py-1.5 text-[12px]"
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

        {/* TAB 3: FEED & RANKS */}
        {activeTab === "feed" && (
          <div className="h-full overflow-y-auto px-3.5 py-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: "recent", label: "Live" },
                    { id: "best", label: "Profits" },
                    { id: "worst", label: "Losses" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFeedSort(item.id)}
                    className={`rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
                      feedSort === item.id
                        ? "bg-brand text-white"
                        : "border border-line bg-surface text-ink-soft"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setVerifiedOnly((v) => !v)}
                  className={`rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition ${
                    verifiedOnly
                      ? "bg-brand-soft text-brand border border-brand"
                      : "border border-line bg-surface text-ink-soft"
                  }`}
                >
                  Verified
                </button>
              </div>
              <Link href="/leaderboard" className="text-[12px] font-semibold text-brand">
                Full Board →
              </Link>
            </div>

            {feedLoading ? (
              <div className="py-12 text-center text-[13px] text-ink-soft">
                Loading today&apos;s P&amp;L feed...
              </div>
            ) : feedItems.length === 0 ? (
              <div className="card p-6 text-center text-[13px] text-ink-soft">
                No P&amp;L entries posted yet today.
              </div>
            ) : (
              <div className="space-y-2.5 pb-4">
                {feedItems.map((entry) => {
                  const pnl = entry.net_pnl;
                  const u = entry.user;
                  return (
                    <div key={u.user_id + (entry.record_id ?? entry.rank)} className="card p-3.5">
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
                              className="h-9 w-9 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <span
                              className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-bold"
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
                              <span className="truncate text-[13.5px] font-semibold text-foreground">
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
                            className={`block font-mono text-[14.5px] font-bold ${
                              pnl > 0
                                ? "text-profit"
                                : pnl < 0
                                  ? "text-loss"
                                  : "text-foreground"
                            }`}
                          >
                            {formatSignedCompact(pnl)}
                          </span>
                          {isAuthenticated && user?.username !== u.username && (
                            <button
                              type="button"
                              onClick={() => {
                                setDmTarget(u.username);
                                setActiveTab("chats");
                              }}
                              className="mt-0.5 text-[11px] font-semibold text-brand hover:underline"
                            >
                              Message →
                            </button>
                          )}
                        </div>
                      </div>
                      {entry.note && (
                        <p className="mt-2 line-clamp-2 text-[12px] text-ink-soft">
                          {entry.note}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: PUBLISH */}
        {activeTab === "publish" && (
          <div className="h-full overflow-y-auto px-4 py-4 space-y-3.5">
            <div className="card p-4">
              <span className="badge border-brand/20 bg-brand-soft text-brand mb-2">
                Broker OAuth Sync
              </span>
              <h2 className="text-[16px] font-bold text-foreground">
                Publish Today&apos;s Verified P&amp;L
              </h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-soft">
                Connect Upstox or Angel One with read-only permissions to fetch your
                realised P&amp;L and earn the Verified badge across Chats &amp; Leaderboards.
              </p>
              <Link
                href="/publish"
                className="btn-base btn-primary mt-4 w-full py-2.5 text-[13.5px]"
              >
                Open Broker Sync &amp; Publish →
              </Link>
            </div>

            <div className="card p-4">
              <h3 className="text-[14.5px] font-semibold text-foreground">
                UPI Tipping &amp; Profile Settings
              </h3>
              <p className="mt-1 text-[12.5px] text-ink-soft">
                Configure your verified UPI VPA for 0% fee peer support or update your
                profile details.
              </p>
              <div className="mt-3 flex gap-2">
                <Link
                  href="/settings"
                  className="btn-base flex-1 border border-line bg-surface-alt py-2 text-[12.5px] font-semibold text-foreground"
                >
                  Settings &amp; UPI
                </Link>
                <Link
                  href="/"
                  className="btn-base flex-1 border border-line bg-surface-alt py-2 text-[12.5px] font-semibold text-foreground"
                >
                  Full Web Home
                </Link>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Fixed WhatsApp/Telegram-Style Bottom Navigation */}
      <nav className="shrink-0 grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]">
        {(
          [
            { id: "chats", label: "Chats", badge: unreadTotal },
            { id: "communities", label: "Communities", badge: 0 },
            { id: "feed", label: "Feed", badge: 0 },
            { id: "publish", label: "Publish", badge: 0 },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-semibold transition ${
                active ? "text-brand" : "text-ink-soft hover:text-foreground"
              }`}
            >
              {active && (
                <span className="absolute top-0 h-0.5 w-10 rounded-full bg-brand" />
              )}
              <span className="relative">
                {tab.id === "chats" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {tab.id === "communities" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" strokeLinecap="round" strokeLinejoin="round" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
                {tab.id === "feed" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                    <path d="M18 20V10M12 20V4M6 20v-6" strokeLinecap="round" />
                  </svg>
                )}
                {tab.id === "publish" && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-5 w-5">
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v8M8 12h8" strokeLinecap="round" />
                  </svg>
                )}
                {tab.badge > 0 && (
                  <span className="absolute -right-2.5 -top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[9.5px] font-bold text-white">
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
