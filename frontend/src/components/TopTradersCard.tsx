"use client";

import Link from "next/link";

import { BrokerIcon } from "@/components/BrokerIcon";
import { TraderTag } from "@/components/TraderTag";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { avatarInk, avatarTint, formatINR, initials, pnlTone } from "@/lib/format";
import type { LeaderboardEntry } from "@/lib/types";

interface TopTradersCardProps {
  title: string;
  icon: "trophy" | "bolt";
  entries: LeaderboardEntry[];
  viewAllHref: string;
  loading?: boolean;
  useTotalPnl?: boolean;
}

function RankBadge({ rank }: { rank: number }) {
  if (rank === 1 || rank === 2 || rank === 3) {
    const palette =
      rank === 1
        ? {
            rim: "#F59E0B",
            face: "#FBBF24",
            inner: "#D97706",
            ribbon: "#DC2626",
            text: "#78350F",
          }
        : rank === 2
          ? {
              rim: "#94A3B8",
              face: "#E2E8F0",
              inner: "#64748B",
              ribbon: "#2563EB",
              text: "#1E293B",
            }
          : {
              rim: "#C26D27",
              face: "#F59E6C",
              inner: "#9A3412",
              ribbon: "#2563EB",
              text: "#431407",
            };

    return (
      <span
        className="relative grid h-7 w-7 shrink-0 place-items-center"
        aria-label={`Rank ${rank}`}
      >
        <svg viewBox="0 0 28 32" fill="none" className="h-7 w-7">
          {/* Top ribbon tails */}
          <path d="M9 18l-3 11 5-3 3 3-1-11H9z" fill={palette.ribbon} />
          <path d="M19 18l3 11-5-3-3 3 1-11h4z" fill={palette.ribbon} opacity="0.85" />
          {/* Medal circle */}
          <circle cx="14" cy="12" r="10" fill={palette.face} stroke={palette.rim} strokeWidth="2" />
          <circle cx="14" cy="12" r="7.2" stroke={palette.inner} strokeWidth="1" strokeOpacity="0.4" />
          <text
            x="14"
            y="15.5"
            textAnchor="middle"
            fontSize="10"
            fontWeight="800"
            fill={palette.text}
          >
            {rank}
          </text>
        </svg>
      </span>
    );
  }
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center text-[12.5px] font-bold text-muted">
      {rank}
    </span>
  );
}

export function TopTradersCard({
  title,
  icon,
  entries,
  viewAllHref,
  loading = false,
  useTotalPnl = false,
}: TopTradersCardProps) {
  return (
    <section className="card overflow-hidden">
      {/* Dark Navy Header */}
      <div className="flex items-center justify-between gap-2 bg-gradient-to-r from-[#0B1F44] to-[#13316C] px-3.5 py-2.5 text-white">
        <div className="flex min-w-0 items-center gap-1.5">
          {icon === "trophy" ? (
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5 shrink-0 text-amber-400">
              <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5 shrink-0 text-amber-400">
              <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
            </svg>
          )}
          <h2 className="truncate text-[11px] font-bold uppercase tracking-wide text-white whitespace-nowrap">
            {title}
          </h2>
        </div>

        <Link
          href={viewAllHref}
          className="shrink-0 whitespace-nowrap text-[11px] font-semibold text-blue-200 transition-colors hover:text-white"
        >
          View all &rarr;
        </Link>
      </div>

      {/* Rows */}
      <div className="divide-y divide-line">
        {loading && entries.length === 0 ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-3">
              <div className="h-6 w-6 animate-pulse rounded-full bg-surface-sunken" />
              <div className="h-8 w-8 animate-pulse rounded-full bg-surface-sunken" />
              <div className="h-3.5 flex-1 animate-pulse rounded bg-surface-sunken" />
              <div className="h-3.5 w-16 animate-pulse rounded bg-surface-sunken" />
            </div>
          ))
        ) : entries.length === 0 ? (
          <p className="px-4 py-6 text-center text-[12px] text-muted">
            No traders ranked yet.
          </p>
        ) : (
          entries.slice(0, 5).map((entry, idx) => {
            const val = useTotalPnl
              ? entry.total_pnl || entry.net_pnl
              : entry.net_pnl;
            const tone = pnlTone(val);

            return (
              <Link
                key={`${entry.user.user_id}-${idx}`}
                href={`/u/${entry.user.username}`}
                className="flex items-center gap-2.5 px-4 py-2.5 transition-colors hover:bg-surface-alt"
              >
                <RankBadge rank={idx + 1} />

                {entry.user.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={entry.user.avatar_url}
                    alt={entry.user.display_name}
                    className="h-8 w-8 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <span
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[11px] font-bold"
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

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="truncate text-[13px] font-semibold text-foreground">
                      {entry.user.display_name}
                    </span>
                    {(entry.is_verified || entry.user.is_verified_publisher) && (
                      <VerifiedBadge size="sm" label="" />
                    )}
                    <BrokerIcon brokerSource={entry.broker_source} size="xs" />
                    <TraderTag tag={entry.user.trader_tag} size="xs" />
                  </div>
                </div>

                <span
                  className={`numeric shrink-0 text-[13px] font-bold ${
                    tone === "loss" ? "text-loss" : "text-profit"
                  }`}
                >
                  {formatINR(val)}
                </span>
              </Link>
            );
          })
        )}
      </div>
    </section>
  );
}
