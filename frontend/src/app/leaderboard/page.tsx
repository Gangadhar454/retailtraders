"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  HallOfPain,
  type LeaderboardFilter,
  type LeaderboardSort,
} from "@/components/HallOfPain";
import { publicApi } from "@/lib/api";
import { usePolling } from "@/lib/hooks";
import type { LeaderboardEntry, LeaderboardResponse } from "@/lib/types";

const LEADERBOARD_PAGE_SIZE = 50;

type LeaderboardScope = "today" | "cumulative";

interface LeaderboardPages {
  queryKey: string;
  entries: LeaderboardEntry[];
  fetchedCount: number;
  error: string | null;
}

function LeaderboardContent() {
  const searchParams = useSearchParams();
  const paramScope = searchParams.get("scope");
  const paramVerified = searchParams.get("verified");
  const paramSort = searchParams.get("sort");

  const initialScope: LeaderboardScope =
    paramScope === "all_time" || paramScope === "cumulative" || paramScope === "overall"
      ? "cumulative"
      : "today";

  const initialFilter: LeaderboardFilter =
    paramVerified === "true"
      ? "verified"
      : paramVerified === "false"
        ? "unverified"
        : paramVerified === "following"
          ? "following"
          : "all";

  const initialSort: LeaderboardSort =
    paramSort === "recent" || paramSort === "worst" || paramSort === "best"
      ? paramSort
      : "best";

  const [scope, setScope] = useState<LeaderboardScope>(initialScope);
  const [filter, setFilter] = useState<LeaderboardFilter>(initialFilter);
  const [sort, setSort] = useState<LeaderboardSort>(initialSort);
  const queryKey = `${scope}:${filter}:${sort}`;
  const queryKeyRef = useRef(queryKey);
  const loadMoreRequestRef = useRef(0);
  const loadingMoreKeyRef = useRef<string | null>(null);
  const [loadingMoreKey, setLoadingMoreKey] = useState<string | null>(null);
  const [pages, setPages] = useState<LeaderboardPages>({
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

  const loadLeaderboard = useCallback(
    () =>
      publicApi.leaderboard({
        scope,
        verifiedOnly:
          filter === "verified"
            ? true
            : filter === "unverified"
              ? false
              : undefined,
        followingOnly: filter === "following" ? true : undefined,
        sort,
        limit: LEADERBOARD_PAGE_SIZE,
      }),
    [scope, filter, sort],
  );

  const board = usePolling<LeaderboardResponse>(
    loadLeaderboard,
    15_000,
    true,
    queryKey,
  );

  const firstPage = useMemo(() => board.data?.entries ?? [], [board.data]);
  const currentPages =
    pages.queryKey === queryKey
      ? pages
      : { queryKey, entries: [], fetchedCount: 0, error: null };
  const additionalEntries = currentPages.entries;
  const additionalCount = currentPages.fetchedCount;
  const loadingMore = loadingMoreKey === queryKey;
  const loadMoreError = currentPages.error;

  const loadMore = useCallback(async () => {
    if (
      !board.data ||
      board.loading ||
      loadingMoreKeyRef.current === queryKey
    ) {
      return;
    }
    const offset = firstPage.length + additionalCount;
    if (offset >= board.data.total) return;

    loadingMoreKeyRef.current = queryKey;
    const requestId = ++loadMoreRequestRef.current;
    setLoadingMoreKey(queryKey);
    setPages((current) =>
      current.queryKey === queryKey
        ? { ...current, error: null }
        : { queryKey, entries: [], fetchedCount: 0, error: null },
    );
    try {
      const result = await publicApi.leaderboard({
        scope,
        verifiedOnly:
          filter === "verified"
            ? true
            : filter === "unverified"
              ? false
              : undefined,
        followingOnly: filter === "following" ? true : undefined,
        sort,
        limit: LEADERBOARD_PAGE_SIZE,
        offset,
      });
      if (
        queryKeyRef.current !== queryKey ||
        loadMoreRequestRef.current !== requestId
      ) {
        return;
      }
      if (result.entries.length === 0) {
        setPages((current) => ({
          ...current,
          fetchedCount: Math.max(
            current.fetchedCount,
            (board.data?.total ?? 0) - firstPage.length,
          ),
        }));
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
      setPages((current) =>
        current.queryKey === queryKey
          ? { ...current, error: "Could not load more traders." }
          : current,
      );
    } finally {
      if (
        queryKeyRef.current === queryKey &&
        loadMoreRequestRef.current === requestId
      ) {
        loadingMoreKeyRef.current = null;
        setLoadingMoreKey(null);
      }
    }
  }, [
    additionalCount,
    board.data,
    board.loading,
    filter,
    firstPage.length,
    queryKey,
    scope,
    sort,
  ]);

  const entries = useMemo(() => {
    const seenUsers = new Set<string>();
    return [...firstPage, ...additionalEntries].filter((entry) => {
      if (seenUsers.has(entry.user.user_id)) return false;
      seenUsers.add(entry.user.user_id);
      return true;
    });
  }, [additionalEntries, firstPage]);

  const hasMore =
    board.data !== null &&
    firstPage.length + additionalCount < board.data.total;

  return (
    <div className="mx-auto max-w-[1600px] px-4 py-7 sm:px-6">
      <header className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Leaderboard</p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            {scope === "today" ? "Today's Top Traders" : "Overall Top Traders"}
          </h1>
          <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-soft">
            {scope === "today"
              ? "Ranked by today's session P&L. Broker-verified figures carry a blue Verified badge."
              : "Ranked by each trader's cumulative lifetime P&L across all published sessions."}
          </p>
        </div>

        {/* Two Big Scope Toggle Buttons */}
        <div
          role="tablist"
          aria-label="Leaderboard timeframe"
          className="grid grid-cols-2 gap-2.5 sm:flex sm:items-center"
        >
          <button
            type="button"
            role="tab"
            aria-selected={scope === "today"}
            onClick={() => setScope("today")}
            className={`flex items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-[14px] font-bold transition-all cursor-pointer select-none ${
              scope === "today"
                ? "bg-brand text-white shadow-md shadow-blue-950/20"
                : "border border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-foreground"
            }`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5">
              <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
            </svg>
            Today&apos;s
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={scope === "cumulative"}
            onClick={() => setScope("cumulative")}
            className={`flex items-center justify-center gap-2.5 rounded-xl px-6 py-3.5 text-[14px] font-bold transition-all cursor-pointer select-none ${
              scope === "cumulative"
                ? "bg-brand text-white shadow-md shadow-blue-950/20"
                : "border border-line bg-surface text-ink-soft hover:border-brand/40 hover:text-foreground"
            }`}
          >
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4.5 w-4.5">
              <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" />
            </svg>
            Overall
          </button>
        </div>
      </header>

      <HallOfPain
        mode={scope === "today" ? "today" : "cumulative"}
        entries={entries}
        loading={board.loading}
        filter={filter}
        sort={sort}
        onFilterChange={setFilter}
        onSortChange={setSort}
        total={board.data?.total ?? entries.length}
        lastUpdated={board.lastUpdated}
        refreshing={board.refreshing}
        hasMore={hasMore}
        loadingMore={loadingMore}
        loadMoreError={loadMoreError}
        onLoadMore={loadMore}
      />
    </div>
  );
}

export default function LeaderboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1600px] px-4 py-10 text-center text-[13px] text-muted">
          Loading leaderboard...
        </div>
      }
    >
      <LeaderboardContent />
    </Suspense>
  );
}
