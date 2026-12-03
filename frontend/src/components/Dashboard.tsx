"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";

import {
  CommunityFeed,
  type FeedFilter,
  type FeedSort,
} from "@/components/CommunityFeed";
import { DirectChatWindow } from "@/components/DirectChatWindow";
import { HeroKpiBanner } from "@/components/HeroKpiBanner";
import { MessagesPanel } from "@/components/MessagesPanel";
import { TopTradersCard } from "@/components/TopTradersCard";
import { publicApi } from "@/lib/api";
import { usePolling } from "@/lib/hooks";
import type {
  DashboardSummaryResponse,
  LeaderboardEntry,
  PublicUser,
} from "@/lib/types";

const FEED_PAGE_SIZE = 10;

interface FeedPages {
  queryKey: string;
  entries: LeaderboardEntry[];
  fetchedCount: number;
  error: string | null;
}

export function Dashboard() {
  const [filter, setFilter] = useState<FeedFilter>("all");
  const [sort, setSort] = useState<FeedSort>("recent");
  const [activeChatUsername, setActiveChatUsername] = useState<string | null>(
    null,
  );
  const [directChatPeer, setDirectChatPeer] = useState<PublicUser | null>(null);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<"feed" | "chat" | "leaders">("feed");

  const queryKey = `${filter}:${sort}`;
  const queryKeyRef = useRef(queryKey);
  const loadMoreRequestRef = useRef(0);
  const loadingMoreKeyRef = useRef<string | null>(null);
  const [loadingMoreKey, setLoadingMoreKey] = useState<string | null>(null);
  const [pages, setPages] = useState<FeedPages>({
    queryKey,
    entries: [],
    fetchedCount: 0,
    error: null,
  });

  useEffect(() => {
    queryKeyRef.current = queryKey;
    loadMoreRequestRef.current += 1;
    loadingMoreKeyRef.current = null;
  }, [queryKey]);

  const loadSummary = useCallback(
    () =>
      publicApi.dashboardSummary({
        verifiedOnly: filter === "verified" ? true : undefined,
        followingOnly: filter === "following" ? true : undefined,
        sort,
        feedLimit: FEED_PAGE_SIZE,
      }),
    [filter, sort],
  );

  const summary = usePolling<DashboardSummaryResponse>(
    loadSummary,
    30_000,
    true,
    queryKey,
  );

  const firstPage = useMemo(
    () => summary.data?.feed.entries ?? [],
    [summary.data],
  );
  const feedTotal = summary.data?.feed.total ?? 0;
  const currentPages =
    pages.queryKey === queryKey
      ? pages
      : { queryKey, entries: [], fetchedCount: 0, error: null };
  const additionalEntries = currentPages.entries;
  const additionalCount = currentPages.fetchedCount;
  const loadingMore = loadingMoreKey === queryKey;

  const entries = useMemo(() => {
    const seen = new Set<string>();
    const combined: LeaderboardEntry[] = [];
    for (const item of [...firstPage, ...additionalEntries]) {
      const id = item.record_id || item.user.user_id;
      if (seen.has(id)) continue;
      seen.add(id);
      combined.push(item);
    }
    return combined;
  }, [firstPage, additionalEntries]);

  const loadMore = useCallback(async () => {
    if (
      !summary.data ||
      summary.loading ||
      loadingMoreKeyRef.current === queryKey
    ) {
      return;
    }
    const offset = firstPage.length + additionalCount;
    if (offset >= feedTotal) return;

    loadingMoreKeyRef.current = queryKey;
    const requestId = ++loadMoreRequestRef.current;
    setLoadingMoreKey(queryKey);
    try {
      const result = await publicApi.leaderboard({
        scope: "today",
        verifiedOnly: filter === "verified" ? true : undefined,
        followingOnly: filter === "following" ? true : undefined,
        sort,
        limit: FEED_PAGE_SIZE,
        offset,
      });
      if (
        queryKeyRef.current !== queryKey ||
        loadMoreRequestRef.current !== requestId
      ) {
        return;
      }
      setPages((current) => ({
        queryKey,
        entries:
          current.queryKey === queryKey
            ? [...current.entries, ...result.entries]
            : result.entries,
        fetchedCount:
          (current.queryKey === queryKey ? current.fetchedCount : 0) +
          result.entries.length,
        error: null,
      }));
    } catch {
      // Ignore transient pagination error
    } finally {
      if (loadingMoreKeyRef.current === queryKey) {
        loadingMoreKeyRef.current = null;
      }
      setLoadingMoreKey((curr) => (curr === queryKey ? null : curr));
    }
  }, [summary.data, summary.loading, firstPage.length, additionalCount, feedTotal, filter, sort, queryKey]);

  const topPerformerToday = summary.data?.today_top5?.[0] ?? null;

  function handleMessageTrader(trader: PublicUser) {
    setDirectChatPeer(trader);
    setChatDrawerOpen(false);
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 px-3.5 py-4 pb-24 sm:space-y-5 sm:px-6 sm:py-5 lg:pb-6">
      {/* Top Hero & 4 KPI Cards */}
      <HeroKpiBanner
        sentiment={summary.data?.sentiment ?? null}
        loading={summary.loading && !summary.data}
      />

      {/* Mobile Tab Switcher (< lg) */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-surface p-1 shadow-2xs lg:hidden">
        {(
          [
            { id: "feed", label: "Live Feed" },
            { id: "chat", label: "Trader Chat" },
            { id: "leaders", label: "Top Traders" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileTab(tab.id)}
            className={`rounded-lg py-2 text-[12.5px] font-semibold transition-colors cursor-pointer ${
              mobileTab === tab.id
                ? "bg-brand text-white shadow-2xs"
                : "text-ink-soft hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 3-Column Main Dashboard Grid */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Column: Top 5 Traders All-Time & Top 5 Traders Today (Verified) */}
        <aside
          className={`space-y-5 lg:col-span-3 ${
            mobileTab === "leaders" ? "block" : "hidden lg:block"
          }`}
        >
          <TopTradersCard
            title="Top 5 Traders All-Time (Verified)"
            icon="trophy"
            entries={summary.data?.all_time_top5 ?? []}
            viewAllHref="/leaderboard?scope=all_time&verified=true&sort=best"
            loading={summary.loading && !summary.data}
            useTotalPnl
          />

          <TopTradersCard
            title="Top 5 Traders Today (Verified)"
            icon="bolt"
            entries={summary.data?.today_top5 ?? []}
            viewAllHref="/leaderboard?scope=today&verified=true&sort=best"
            loading={summary.loading && !summary.data}
          />
        </aside>

        {/* Center Column: Community Feed */}
        <main
          className={`lg:col-span-6 ${
            mobileTab === "feed" ? "block" : "hidden lg:block"
          }`}
        >
          <CommunityFeed
            entries={entries}
            topPerformer={topPerformerToday}
            filter={filter}
            sort={sort}
            loading={summary.loading && !summary.data}
            total={feedTotal || entries.length}
            hasMore={feedTotal > firstPage.length + additionalCount}
            loadingMore={loadingMore}
            onFilterChange={(f) => setFilter(f)}
            onSortChange={(s) => setSort(s)}
            onLoadMore={loadMore}
            onMessageTrader={handleMessageTrader}
          />
        </main>

        {/* Right Column: Dedicated Messages Panel (No Online Traders) */}
        <aside
          className={`lg:col-span-3 lg:sticky lg:top-20 ${
            mobileTab === "chat" ? "block" : "hidden lg:block"
          }`}
        >
          <MessagesPanel
            activeChatUsername={activeChatUsername}
            onSelectChat={(u) => setActiveChatUsername(u)}
            onOpenFullChat={() => setChatDrawerOpen(true)}
          />
        </aside>
      </div>

      {/* Bottom Community CTA Banner */}
      <section className="card flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
            <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4">
              <path
                d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m16-10a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm4 10v-2a4 4 0 0 0-3-3.87M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <p className="font-semibold text-foreground">
            Connect with fellow traders, join group chats and grow together!
          </p>
          <span className="hidden text-muted md:inline">|</span>
          <p className="text-[12.5px] text-ink-soft">
            Find a trader &bull; Start a chat &bull; Discuss strategies
          </p>
        </div>

        <Link
          href="/community"
          className="rounded-xl bg-brand px-4 py-2 text-[12.5px] font-semibold text-white shadow-sm hover:bg-brand-dark transition-colors"
        >
          Go to Community &rarr;
        </Link>
      </section>

      {/* Floating Quick Chat Bubble (Desktop) */}
      <button
        type="button"
        onClick={() => setChatDrawerOpen((prev) => !prev)}
        aria-label="Open Messages"
        className="fixed bottom-5 right-5 z-40 hidden h-13 w-13 place-items-center rounded-full bg-brand text-white shadow-lg shadow-blue-950/30 transition-transform hover:scale-105 hover:bg-brand-dark cursor-pointer lg:grid"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-6 w-6">
          <path
            d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* Slide-over Chat Drawer (All Messages or 1-on-1 DirectChatWindow) */}
      {directChatPeer ? (
        <DirectChatWindow
          peer={directChatPeer}
          onClose={() => setDirectChatPeer(null)}
        />
      ) : (
        <AnimatePresence>
          {chatDrawerOpen && (
            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="fixed bottom-20 right-5 z-50 w-[calc(100vw-2.5rem)] max-w-sm shadow-2xl"
            >
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setChatDrawerOpen(false)}
                  aria-label="Close chat drawer"
                  className="absolute right-2.5 top-2.5 z-10 grid h-7 w-7 place-items-center rounded-full bg-surface-alt text-muted hover:text-foreground cursor-pointer"
                >
                  &times;
                </button>
                <MessagesPanel
                  activeChatUsername={activeChatUsername}
                  onSelectChat={(u) => setActiveChatUsername(u)}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
}
