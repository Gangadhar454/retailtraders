"use client";

import Link from "next/link";
import { useState } from "react";

import { useAuth } from "@/components/AuthProvider";
import { BrokerIcon } from "@/components/BrokerIcon";
import { PostReactions } from "@/components/PostReactions";
import { TopPerformerSpotlight } from "@/components/TopPerformerSpotlight";
import { TradeDetailsChips } from "@/components/TradeDetailsChips";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { socialApi } from "@/lib/api";
import {
  avatarInk,
  avatarTint,
  formatINR,
  formatSignedINR,
  initials,
  pnlTone,
} from "@/lib/format";
import type { LeaderboardEntry, PostComment, PublicUser } from "@/lib/types";

export type FeedFilter = "all" | "following";
export type FeedSort = "recent" | "best" | "worst";

interface CommunityFeedProps {
  entries: LeaderboardEntry[];
  topPerformer: LeaderboardEntry | null;
  filter: FeedFilter;
  sort: FeedSort;
  loading?: boolean;
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  onFilterChange: (f: FeedFilter) => void;
  onSortChange: (s: FeedSort) => void;
  onLoadMore: () => void;
  onMessageTrader?: (trader: PublicUser) => void;
}

function relativeTime(iso?: string | null): string {
  if (!iso) return "Today";
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function FeedPostCard({
  entry,
  onMessageTrader,
}: {
  entry: LeaderboardEntry;
  onMessageTrader?: (trader: PublicUser) => void;
}) {
  const { isAuthenticated } = useAuth();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [addedComments, setAddedComments] = useState(0);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const displayedCommentCount =
    comments.length > 0
      ? comments.length
      : (entry.comments_count ?? 0) + addedComments;

  const tone = pnlTone(entry.net_pnl);
  const isPositive = entry.net_pnl >= 0;

  async function toggleComments() {
    const next = !commentsOpen;
    setCommentsOpen(next);
    if (next && entry.record_id && comments.length === 0) {
      setCommentsLoading(true);
      try {
        const list = await socialApi.comments(entry.record_id);
        setComments(list);
      } catch {
        // Ignore
      } finally {
        setCommentsLoading(false);
      }
    }
  }

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!entry.record_id || !commentText.trim() || submitting) return;
    setSubmitting(true);
    try {
      const created = await socialApi.addComment(
        entry.record_id,
        commentText.trim(),
      );
      setComments((prev) => [...prev, created]);
      setAddedComments((n) => n + 1);
      setCommentText("");
    } catch {
      // Ignore
    } finally {
      setSubmitting(false);
    }
  }

  function handleShare() {
    const url = `${window.location.origin}/u/${entry.user.username}`;
    void navigator.clipboard?.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <article className="card p-4 transition-shadow hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Link href={`/u/${entry.user.username}`} className="shrink-0">
            {entry.user.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={entry.user.avatar_url}
                alt={entry.user.display_name}
                className="h-10 w-10 rounded-full object-cover"
              />
            ) : (
              <span
                className="grid h-10 w-10 place-items-center rounded-full text-[12px] font-bold"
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
            )}
          </Link>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
              <Link
                href={`/u/${entry.user.username}`}
                className="font-bold text-foreground hover:text-brand transition-colors"
              >
                {entry.user.display_name}
              </Link>
              {(entry.is_verified || entry.user.is_verified_publisher) && (
                <VerifiedBadge size="sm" label="" />
              )}
              <BrokerIcon brokerSource={entry.broker_source} size="sm" />
              <TraderTag tag={entry.user.trader_tag} size="xs" />
              <span className="text-muted">
                shared verified P&amp;L
              </span>
              <span className="text-muted">&middot;</span>
              <span className="text-[11.5px] text-muted">
                {relativeTime(entry.created_at)}
              </span>
            </div>

            <p className="mt-1.5 text-[13.5px] leading-relaxed text-foreground">
              {entry.note
                ? entry.note
                : `Closed the session with ${formatSignedINR(entry.net_pnl)} across ${entry.trade_count || 1} ${
                    entry.trade_count === 1 ? "trade" : "trades"
                  }.`}
            </p>
            <TradeDetailsChips details={entry.trade_details} />
          </div>
        </div>

        {/* Right P&L Pill */}
        <span
          className={`numeric shrink-0 rounded-full px-3 py-1 text-[12.5px] font-bold ${
            tone === "loss"
              ? "bg-loss-soft text-loss"
              : "bg-profit-soft text-profit"
          }`}
        >
          {isPositive ? "+" : ""}
          {formatINR(entry.net_pnl)}
        </span>
      </div>

      {/* Footer Actions */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-2.5">
        <div className="flex items-center gap-3">
          {entry.record_id && (
            <PostReactions
              recordId={entry.record_id}
              initialReactions={entry.reactions}
              initialUserReactions={entry.user_reactions}
            />
          )}

          {entry.record_id && (
            <button
              type="button"
              onClick={toggleComments}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft hover:bg-surface-alt hover:text-foreground transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
                <path
                  d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>
                {displayedCommentCount > 0 ? displayedCommentCount : "Comment"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={handleShare}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-ink-soft hover:bg-surface-alt hover:text-foreground transition-colors cursor-pointer"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
              <path
                d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>{copied ? "Copied!" : "Share"}</span>
          </button>
        </div>

        {onMessageTrader && (
          <button
            type="button"
            onClick={() => onMessageTrader(entry.user)}
            className="inline-flex items-center gap-1 rounded-lg bg-brand-soft/80 px-2.5 py-1 text-[11.5px] font-semibold text-brand transition-colors hover:bg-brand hover:text-white cursor-pointer"
          >
            <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5">
              <path
                d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Message
          </button>
        )}
      </div>

      {/* Expandable Comments */}
      {commentsOpen && (
        <div className="mt-3 border-t border-line/70 pt-3 space-y-2.5">
          {commentsLoading ? (
            <p className="text-[12px] text-muted">Loading comments...</p>
          ) : comments.length === 0 ? (
            <p className="text-[12px] text-muted">
              No comments yet. Start the discussion!
            </p>
          ) : (
            <div className="space-y-2">
              {comments.map((c) => (
                <div
                  key={c.comment_id}
                  className="rounded-lg bg-surface-alt px-3 py-2 text-[12.5px]"
                >
                  <div className="flex items-center justify-between">
                    <Link
                      href={`/u/${c.user.username}`}
                      className="font-semibold text-foreground hover:text-brand"
                    >
                      {c.user.display_name}
                    </Link>
                    <span className="text-[10.5px] text-muted">
                      {relativeTime(c.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-ink-soft">{c.body}</p>
                </div>
              ))}
            </div>
          )}

          {isAuthenticated ? (
            <form onSubmit={handleCommentSubmit} className="flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Write a comment..."
                maxLength={500}
                className="flex-1 rounded-lg border border-line bg-surface-alt px-3 py-1.5 text-[12.5px] text-foreground focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={submitting || !commentText.trim()}
                className="rounded-lg bg-brand px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-brand-dark disabled:opacity-50 cursor-pointer"
              >
                Post
              </button>
            </form>
          ) : (
            <p className="text-[11.5px] text-muted">
              <Link href="/login" className="font-semibold text-brand hover:underline">
                Sign in
              </Link>{" "}
              to comment on this post.
            </p>
          )}
        </div>
      )}
    </article>
  );
}

export function CommunityFeed({
  entries,
  topPerformer,
  filter,
  sort,
  loading = false,
  total,
  hasMore,
  loadingMore,
  onFilterChange,
  onSortChange,
  onLoadMore,
  onMessageTrader,
}: CommunityFeedProps) {
  return (
    <section className="space-y-4">
      {/* Feed Header & Filter Pills */}
      <div className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-soft text-brand">
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
              <path d="M19 7v10c0 .6-.4 1-1 1-.2 0-.4-.1-.6-.2L11 14H6c-1.1 0-2-.9-2-2v-1c0-1.1.9-2 2-2h5l6.4-3.8c.5-.3 1.1-.1 1.4.4.1.1.2.3.2.4zM6 15h2.5l1.2 4.2c.2.6-.2 1.2-.8 1.3-.5.1-1-.1-1.2-.6L6 15zm14.5-4.5c.8.6 1.5 1.5 1.5 2.5s-.7 1.9-1.5 2.5v-5z" />
            </svg>
          </span>
          <h2 className="text-[16px] font-bold text-foreground">
            Community Feed
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: "All" },
              { id: "following", label: "Following" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onFilterChange(tab.id)}
              className={`rounded-full px-3.5 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                filter === tab.id
                  ? "bg-brand text-white shadow-xs"
                  : "border border-line bg-surface-alt text-ink-soft hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          ))}

          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as FeedSort)}
            aria-label="Sort community feed"
            className="ml-1 rounded-full border border-line bg-surface-alt px-3 py-1 text-[12px] font-medium text-ink-soft focus:border-brand focus:outline-none cursor-pointer"
          >
            <option value="recent">Recent</option>
            <option value="best">Top P&amp;L</option>
            <option value="worst">Biggest Loss</option>
          </select>
        </div>
      </div>

      {/* Top Performer Today Spotlight */}
      <TopPerformerSpotlight entry={topPerformer} loading={loading} />

      {/* Feed Cards */}
      <div className="space-y-3">
        {loading && entries.length === 0 ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card p-4">
              <div className="h-16 animate-pulse rounded-lg bg-surface-sunken" />
            </div>
          ))
        ) : entries.length === 0 ? (
          <div className="card px-6 py-10 text-center">
            <p className="text-[14px] font-semibold text-foreground">
              {filter === "following"
                ? "No posts from traders you follow today"
                : "No community posts yet today"}
            </p>
            <p className="mt-1 text-[12.5px] text-muted">
              {filter === "following"
                ? "Follow traders from the leaderboard to see their updates here."
                : "Be the first to share your P&L with the community!"}
            </p>
          </div>
        ) : (
          entries.map((entry, idx) => (
            <FeedPostCard
              key={entry.record_id || `${entry.user.user_id}-${idx}`}
              entry={entry}
              onMessageTrader={onMessageTrader}
            />
          ))
        )}
      </div>

      {/* Load More */}
      {hasMore && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={onLoadMore}
            disabled={loadingMore}
            className="btn-base btn-secondary rounded-full px-6"
          >
            {loadingMore
              ? "Loading more..."
              : `Load more (${entries.length} of ${total})`}
          </button>
        </div>
      )}
    </section>
  );
}
