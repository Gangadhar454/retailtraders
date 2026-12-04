"use client";

import Link from "next/link";

import { UserAvatar } from "@/components/UserAvatar";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { formatSignedINR } from "@/lib/format";
import type { PnlAggregateStats } from "@/lib/types";

export function VerifiedCumulativePnlPill({
  amount,
  sharesCount = 0,
  compact = false,
  darkBg = false,
}: {
  amount: number;
  sharesCount?: number;
  compact?: boolean;
  darkBg?: boolean;
}) {
  if (sharesCount === 0 && amount === 0) return null;
  const isPos = amount >= 0;
  return (
    <span
      title={`All-time cumulative verified P&L (${sharesCount} verified ${
        sharesCount === 1 ? "share" : "shares"
      })`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-full font-bold numeric ${
        compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"
      } ${
        darkBg
          ? isPos
            ? "bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/30"
            : "bg-rose-400/20 text-rose-200 ring-1 ring-rose-400/30"
          : isPos
            ? "bg-profit-soft text-profit"
            : "bg-loss-soft text-loss"
      }`}
    >
      <span>{formatSignedINR(amount)}</span>
      <VerifiedBadge size="sm" label="" />
    </span>
  );
}

export function PnlStatsSummaryCard({
  stats,
  title = "Verified P&L & Stats",
  onNavigate,
}: {
  stats?: PnlAggregateStats | null;
  title?: string;
  onNavigate?: () => void;
}) {
  const s = stats ?? {
    cumulative_verified_pnl: 0,
    total_published_pnl: 0,
    today_verified_pnl: 0,
    verified_shares_count: 0,
    total_shares_count: 0,
    win_rate_pct: 0,
    top_contributors: [],
  };

  return (
    <div className="rounded-xl border border-line bg-surface-alt/50 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-bold text-foreground">{title}</span>
        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-muted">
          <VerifiedBadge size="sm" label="" />
          {s.verified_shares_count} verified / {s.total_shares_count} total
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-line bg-surface p-2.5">
          <div className="flex items-center gap-1 text-[10.5px] font-medium text-muted">
            <span>All-Time Verified</span>
            <VerifiedBadge size="sm" label="" />
          </div>
          <p
            className={`mt-0.5 numeric text-[15px] font-bold ${
              s.cumulative_verified_pnl >= 0 ? "text-profit" : "text-loss"
            }`}
          >
            {formatSignedINR(s.cumulative_verified_pnl)}
          </p>
        </div>

        <div className="rounded-lg border border-line bg-surface p-2.5">
          <p className="text-[10.5px] font-medium text-muted">
            Today&apos;s Verified
          </p>
          <p
            className={`mt-0.5 numeric text-[15px] font-bold ${
              s.today_verified_pnl >= 0 ? "text-profit" : "text-loss"
            }`}
          >
            {formatSignedINR(s.today_verified_pnl)}
          </p>
        </div>

        <div className="rounded-lg border border-line bg-surface p-2.5">
          <p className="text-[10.5px] font-medium text-muted">
            Total Published
          </p>
          <p
            className={`mt-0.5 numeric text-[13.5px] font-bold ${
              s.total_published_pnl >= 0 ? "text-profit" : "text-loss"
            }`}
          >
            {formatSignedINR(s.total_published_pnl)}
          </p>
        </div>

        <div className="rounded-lg border border-line bg-surface p-2.5">
          <p className="text-[10.5px] font-medium text-muted">Win Rate</p>
          <p className="mt-0.5 numeric text-[13.5px] font-bold text-foreground">
            {s.win_rate_pct}%
          </p>
        </div>
      </div>

      {s.top_contributors.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[10.5px] font-bold uppercase tracking-wider text-muted">
            Top P&amp;L Contributors
          </p>
          <div className="divide-y divide-line rounded-lg border border-line bg-surface overflow-hidden">
            {s.top_contributors.map((c) => (
              <Link
                key={c.user_id}
                href={`/u/${c.username}`}
                onClick={onNavigate}
                className="flex items-center justify-between gap-2 px-2.5 py-2 hover:bg-surface-alt transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <UserAvatar
                    user={{
                      display_name: c.display_name,
                      username: c.username,
                      avatar_seed: c.avatar_seed,
                      avatar_url: c.avatar_url,
                    }}
                    className="h-6 w-6 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-semibold text-foreground">
                      {c.display_name}
                    </p>
                    <p className="text-[10px] text-muted">
                      {c.shares_count}{" "}
                      {c.shares_count === 1 ? "share" : "shares"}
                    </p>
                  </div>
                </div>
                <span
                  className={`numeric shrink-0 text-[12px] font-bold ${
                    c.verified_pnl >= 0 ? "text-profit" : "text-loss"
                  }`}
                >
                  {formatSignedINR(c.verified_pnl)}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
