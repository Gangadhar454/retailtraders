"use client";

import Link from "next/link";

import { BrokerIcon } from "@/components/BrokerIcon";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { avatarInk, avatarTint, formatINR, initials, pnlTone } from "@/lib/format";
import type { LeaderboardEntry } from "@/lib/types";

interface TopPerformerSpotlightProps {
  entry: LeaderboardEntry | null;
  loading?: boolean;
}

export function TopPerformerSpotlight({
  entry,
  loading = false,
}: TopPerformerSpotlightProps) {
  if (loading && !entry) {
    return (
      <div className="card overflow-hidden p-4">
        <div className="h-24 animate-pulse rounded-lg bg-surface-sunken" />
      </div>
    );
  }

  if (!entry) return null;

  const tone = pnlTone(entry.net_pnl);

  return (
    <div className="card overflow-hidden">
      {/* Green Header Strip */}
      <div className="flex items-center gap-2 bg-gradient-to-r from-emerald-500/20 via-emerald-500/10 to-transparent px-4 py-2 border-b border-emerald-500/15">
        <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 text-amber-500">
          <path
            d="M3 18h18l-1.5-9-4.5 3.5L12 6l-3 6.5L4.5 9 3 18z"
            fill="currentColor"
          />
        </svg>
        <span className="text-[12.5px] font-bold text-emerald-800 dark:text-emerald-300">
          Top Performer Today
        </span>
      </div>

      {/* Body */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-4">
        {/* Trader Info */}
        <div className="flex items-center gap-3.5">
          <div className="relative">
            <span
              className="grid h-14 w-14 place-items-center rounded-full text-[16px] font-bold ring-2 ring-emerald-500/25"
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
            <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-surface px-1.5 py-0.5 text-[9px] font-semibold text-profit shadow-2xs ring-1 ring-line flex items-center gap-1 whitespace-nowrap">
              <span className="h-1.5 w-1.5 rounded-full bg-profit" />
              Active
            </span>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                href={`/u/${entry.user.username}`}
                className="text-[15px] font-bold text-foreground hover:text-brand transition-colors"
              >
                {entry.user.display_name}
              </Link>
              {(entry.is_verified || entry.user.is_verified_publisher) && (
                <VerifiedBadge size="sm" label="" />
              )}
              <BrokerIcon brokerSource={entry.broker_source} size="sm" />
              <TraderTag tag={entry.user.trader_tag} size="xs" />
            </div>
            <p className="mt-0.5 text-[12px] text-muted line-clamp-1 max-w-44">
              {entry.user.bio || `@${entry.user.username}`}
            </p>
            <Link
              href={`/u/${entry.user.username}`}
              className="mt-2 inline-flex items-center gap-1 rounded-full border border-line-strong bg-surface-alt px-3 py-1 text-[11.5px] font-semibold text-brand transition-colors hover:border-brand hover:bg-brand-soft"
            >
              View Profile &rarr;
            </Link>
          </div>
        </div>

        {/* Metrics + Sparkline */}
        <div className="flex items-center gap-6">
          <div>
            <p className="text-[11px] font-medium text-muted">Daily P&amp;L</p>
            <p
              className={`numeric mt-0.5 text-[20px] font-extrabold leading-tight ${
                tone === "loss" ? "text-loss" : "text-profit"
              }`}
            >
              {formatINR(entry.net_pnl)}
            </p>
            <p className="text-[11px] font-semibold text-profit">
              {entry.is_verified ? "Verified Broker Sync" : "Community Share"}
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium text-muted">Trades</p>
            <p className="numeric mt-0.5 text-[18px] font-bold text-foreground">
              {entry.trade_count || 0}
            </p>
          </div>

          {/* Intraday Growth Sparkline */}
          <div className="hidden sm:block w-28">
            <svg viewBox="0 0 120 48" fill="none" className="h-12 w-full">
              <defs>
                <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="48" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#0F9960" stopOpacity="0.22" />
                  <stop offset="1" stopColor="#0F9960" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M4 42 L20 34 L34 38 L48 24 L62 28 L76 18 L92 21 L114 7 L114 46 L4 46 Z"
                fill="url(#sparkFill)"
              />
              <path
                d="M4 42 L20 34 L34 38 L48 24 L62 28 L76 18 L92 21 L114 7"
                stroke="#0F9960"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="114" cy="7" r="3" fill="#0F9960" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
