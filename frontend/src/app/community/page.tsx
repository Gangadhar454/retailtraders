"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

import { MessagesPanel } from "@/components/MessagesPanel";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { publicApi, socialApi } from "@/lib/api";
import { avatarInk, avatarTint, formatINR, initials, pnlTone } from "@/lib/format";
import type { LeaderboardEntry, PublicUser } from "@/lib/types";

function CommunityContent() {
  const searchParams = useSearchParams();
  const initialChat = searchParams.get("chat");

  const [selectedChat, setSelectedChat] = useState<string | null | undefined>(
    undefined,
  );
  const activeChat = selectedChat !== undefined ? selectedChat : initialChat;
  const [query, setQuery] = useState("");
  const [searchTraders, setSearchTraders] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [topTraders, setTopTraders] = useState<LeaderboardEntry[]>([]);
  const [loadingTop, setLoadingTop] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await publicApi.leaderboard({
          scope: "all_time",
          sort: "best",
          limit: 12,
        });
        if (!cancelled) setTopTraders(res.entries);
      } catch {
        // Ignore
      } finally {
        if (!cancelled) setLoadingTop(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await socialApi.search(q, 10);
        if (!cancelled) setSearchTraders(res.traders);
      } catch {
        if (!cancelled) setSearchTraders([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-5 px-4 py-6 sm:px-6">
      {/* Community Hero Strip */}
      <section className="rounded-2xl bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] px-6 py-5 text-white shadow-md">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-[22px] font-bold tracking-tight">
              NetPnL Trader Community
            </h1>
            <p className="mt-1 text-[13px] text-blue-100/85">
              Find verified traders, start direct conversations, and discuss strategies.
            </p>
          </div>
          <div className="w-full md:w-80">
            <input
              type="search"
              value={query}
              onChange={(e) => {
                const val = e.target.value;
                setQuery(val);
                if (val.trim().length < 2) {
                  setSearchTraders([]);
                  setSearching(false);
                } else {
                  setSearching(true);
                }
              }}
              placeholder="Find a trader by name or @handle..."
              className="w-full rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-[13px] text-white placeholder:text-blue-200/70 focus:border-blue-300 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* Main Split: Trader Directory + Full Messages Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Trader Discovery */}
        <div className="space-y-4 lg:col-span-7">
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-[14px] font-bold text-foreground">
                {query.trim().length >= 2
                  ? `Search Results for "${query.trim()}"`
                  : "Featured Traders to Connect With"}
              </h2>
              <Link
                href="/leaderboard"
                className="text-[12px] font-semibold text-brand hover:underline"
              >
                Full Leaderboard &rarr;
              </Link>
            </div>

            <div className="divide-y divide-line">
              {query.trim().length >= 2 ? (
                searching ? (
                  <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                    Searching traders...
                  </p>
                ) : searchTraders.length === 0 ? (
                  <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                    No traders found matching &ldquo;{query.trim()}&rdquo;.
                  </p>
                ) : (
                  searchTraders.map((t) => (
                    <div
                      key={t.user_id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-alt transition-colors"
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
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/u/${t.username}`}
                              className="truncate text-[13.5px] font-bold text-foreground hover:text-brand"
                            >
                              {t.display_name}
                            </Link>
                            {t.is_verified_publisher && (
                              <VerifiedBadge size="sm" label="" />
                            )}
                          </div>
                          <p className="truncate text-[12px] text-muted">
                            @{t.username}
                            {t.bio ? ` · ${t.bio}` : ""}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedChat(t.username)}
                        className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand-dark cursor-pointer"
                      >
                        Message
                      </button>
                    </div>
                  ))
                )
              ) : loadingTop ? (
                <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                  Loading traders...
                </p>
              ) : (
                topTraders.map((entry) => {
                  const val = entry.total_pnl || entry.net_pnl;
                  const tone = pnlTone(val);
                  return (
                    <div
                      key={entry.user.user_id}
                      className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-surface-alt transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[12px] font-bold"
                          style={{
                            background: avatarTint(
                              entry.user.avatar_seed || entry.user.username,
                            ),
                            color: avatarInk(
                              entry.user.avatar_seed || entry.user.username,
                            ),
                          }}
                        >
                          {initials(entry.user.display_name)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Link
                              href={`/u/${entry.user.username}`}
                              className="truncate text-[13.5px] font-bold text-foreground hover:text-brand"
                            >
                              {entry.user.display_name}
                            </Link>
                            {(entry.is_verified ||
                              entry.user.is_verified_publisher) && (
                              <VerifiedBadge size="sm" label="" />
                            )}
                          </div>
                          <p className="truncate text-[12px] text-muted">
                            @{entry.user.username} &middot;{" "}
                            <span
                              className={`numeric font-semibold ${
                                tone === "loss" ? "text-loss" : "text-profit"
                              }`}
                            >
                              {formatINR(val)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <Link
                          href={`/u/${entry.user.username}`}
                          className="rounded-lg border border-line px-3 py-1.5 text-[12px] font-semibold text-ink-soft hover:bg-surface-sunken hover:text-foreground"
                        >
                          Profile
                        </Link>
                        <button
                          type="button"
                          onClick={() => setSelectedChat(entry.user.username)}
                          className="rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand-dark cursor-pointer"
                        >
                          Message
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right: Dedicated Messages Panel */}
        <div className="lg:col-span-5">
          <MessagesPanel
            activeChatUsername={activeChat}
            onSelectChat={(u) => setSelectedChat(u)}
          />
        </div>
      </div>
    </div>
  );
}

export default function CommunityPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-10 text-center text-[13px] text-muted">
          Loading community...
        </div>
      }
    >
      <CommunityContent />
    </Suspense>
  );
}
