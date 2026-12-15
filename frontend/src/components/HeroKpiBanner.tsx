"use client";

import Link from "next/link";

import { AnimatedNumber } from "@/components/AnimatedNumber";
import { useAuth } from "@/components/AuthProvider";
import { pnlTone } from "@/lib/format";
import type { Sentiment } from "@/lib/types";

interface HeroKpiBannerProps {
  sentiment: Sentiment | null;
  loading?: boolean;
  verifiedPnlToday?: number;
  tradersInProfitPct?: number;
}

export function HeroKpiBanner({
  sentiment,
  loading = false,
  verifiedPnlToday,
  tradersInProfitPct,
}: HeroKpiBannerProps) {
  const { isAuthenticated } = useAuth();
  const todayPnl = sentiment?.net_pnl_total ?? 0;
  const verifiedTotal =
    verifiedPnlToday ?? sentiment?.verified_net_pnl ?? 0;
  const activeTraders =
    sentiment?.total_users_count ?? sentiment?.trader_count ?? 0;
  const joinedToday = sentiment?.joined_today_count ?? 0;
  const pnlDeltaPct = sentiment?.pnl_delta_pct ?? null;
  const verifiedDeltaPct = sentiment?.verified_delta_pct ?? null;

  const computedWinPct =
    tradersInProfitPct ??
    (sentiment && sentiment.trader_count > 0
      ? Math.round((sentiment.profitable_count / sentiment.trader_count) * 100)
      : 0);

  return (
    <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] px-3.5 py-4 text-white shadow-lg sm:px-7 sm:py-5">
      {/* Glowing 3D Bull Background Artwork */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 right-0 w-full sm:w-3/4 lg:w-1/2 overflow-hidden"
      >
        <img
          src="/images/hero-bull.jpg"
          alt=""
          className="h-full w-full object-cover object-right opacity-90"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B1F44] via-[#122D61]/75 to-transparent" />
      </div>

      <div className="relative z-10 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        {/* Welcome Copy & First-Time Visitor CTA */}
        <div className="shrink-0 xl:max-w-[325px]">
          {sentiment?.market_notice ? (
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-200">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
              {sentiment.market_notice}
            </div>
          ) : (
            <div className="mb-1.5 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              Live Market Pulse
            </div>
          )}
          <h1 className="text-[20px] font-bold tracking-tight text-white sm:text-[25px]">
            Welcome to <span className="text-[#60A5FA]">NetPnL</span>
          </h1>
          <p className="mt-1 text-[12.5px] font-medium text-blue-100/90 sm:text-[13px]">
            Verified broker P&amp;L, live leaderboard &amp; real-time trader chat
          </p>

          {!isAuthenticated && (
            <>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  href="/register"
                  className="rounded-xl bg-[#1D63ED] px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-sm hover:bg-[#154EC4] transition-colors"
                >
                  Join Free &amp; Sign In
                </Link>
                <Link
                  href="/community"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-[12.5px] font-semibold text-white backdrop-blur-xs hover:bg-white/20 transition-colors"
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
                  Chat &amp; Communities
                </Link>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-blue-200/85">
                <span className="rounded-md bg-white/10 px-2 py-0.5">✓ Broker-Verified</span>
                <span className="rounded-md bg-white/10 px-2 py-0.5">🏆 Daily Ranks</span>
                <span className="rounded-md bg-white/10 px-2 py-0.5">💬 Instant Chat</span>
              </div>
            </>
          )}
        </div>

        {/* 4 Floating White KPI Cards (1-col <420px, 2x2 420px+, 4-col lg+) */}
        <div className="grid flex-1 grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          {/* 1. Today's Community P&L */}
          <div className="flex flex-col gap-1.5 rounded-xl bg-white/95 backdrop-blur-sm p-2.5 text-slate-900 shadow-md sm:flex-row sm:items-start sm:gap-3 sm:p-3.5 dark:bg-surface/95 dark:text-foreground">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-blue-50 text-[#1D63ED] sm:h-10 sm:w-10 dark:bg-brand-soft">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 sm:h-6 sm:w-6">
                <rect x="4" y="14" width="3.5" height="6" rx="0.8" fill="#1E40AF" />
                <rect x="9.5" y="10" width="3.5" height="10" rx="0.8" fill="#1D63ED" />
                <rect x="15" y="6" width="3.5" height="14" rx="0.8" fill="#0F9960" />
                <path
                  d="M4 11l5.5-4.5 3.5 2L19 3.5m0 0h-3.5m3.5 0V7"
                  stroke="#0F9960"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[10.5px] font-semibold text-slate-500 sm:text-[11.5px] dark:text-muted">
                Today&apos;s Community P&amp;L
              </p>
              <div className="mt-0.5 text-[15px] font-bold leading-tight sm:text-[18px]">
                {loading && !sentiment ? (
                  <span className="inline-block h-5 w-20 animate-pulse rounded bg-slate-200 sm:w-24 dark:bg-surface-sunken" />
                ) : (
                  <AnimatedNumber
                    value={todayPnl}
                    signed={false}
                    className={`numeric ${
                      pnlTone(todayPnl) === "loss"
                        ? "text-loss"
                        : "text-profit"
                    }`}
                  />
                )}
              </div>
              {pnlDeltaPct !== null && (
                <p
                  className={`mt-0.5 text-[10.5px] font-semibold sm:text-[11px] ${
                    pnlDeltaPct >= 0 ? "text-profit" : "text-loss"
                  }`}
                >
                  {pnlDeltaPct >= 0 ? "\u25B2 +" : "\u25BC "}
                  {pnlDeltaPct.toFixed(1)}%
                </p>
              )}
            </div>
          </div>

          {/* 2. Verified P&L */}
          <div className="flex flex-col gap-1.5 rounded-xl bg-white/95 backdrop-blur-sm p-2.5 text-slate-900 shadow-md sm:flex-row sm:items-start sm:gap-3 sm:p-3.5 dark:bg-surface/95 dark:text-foreground">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-emerald-50 text-[#0F9960] sm:h-10 sm:w-10 dark:bg-profit-soft">
              <svg viewBox="0 0 24 24" fill="none" className="h-4 w-4 sm:h-6 sm:w-6">
                <path
                  d="M12 2.5l7.5 3.2v5.6c0 5-3.2 9.4-7.5 10.7C7.7 20.7 4.5 16.3 4.5 11.3V5.7L12 2.5z"
                  fill="#0D9488"
                />
                <path
                  d="M9 12.2l2 2 4.2-4.4"
                  stroke="#FFFFFF"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[10.5px] font-semibold text-slate-500 sm:text-[11.5px] dark:text-muted">
                Today&apos;s Verified P&amp;L
              </p>
              <div className="mt-0.5 text-[15px] font-bold leading-tight sm:text-[18px]">
                {loading && !sentiment ? (
                  <span className="inline-block h-5 w-20 animate-pulse rounded bg-slate-200 sm:w-24 dark:bg-surface-sunken" />
                ) : (
                  <AnimatedNumber
                    value={verifiedTotal}
                    signed={false}
                    className={`numeric ${
                      pnlTone(verifiedTotal) === "loss"
                        ? "text-loss"
                        : "text-profit"
                    }`}
                  />
                )}
              </div>
              {verifiedDeltaPct !== null && (
                <p
                  className={`mt-0.5 text-[10.5px] font-semibold sm:text-[11px] ${
                    verifiedDeltaPct >= 0 ? "text-profit" : "text-loss"
                  }`}
                >
                  {verifiedDeltaPct >= 0 ? "\u25B2 +" : "\u25BC "}
                  {verifiedDeltaPct.toFixed(1)}%
                </p>
              )}
            </div>
          </div>

          {/* 3. Active Traders */}
          <div className="flex flex-col gap-1.5 rounded-xl bg-white/95 backdrop-blur-sm p-2.5 text-slate-900 shadow-md sm:flex-row sm:items-start sm:gap-3 sm:p-3.5 dark:bg-surface/95 dark:text-foreground">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-sky-50 text-[#1D63ED] sm:h-10 sm:w-10 dark:bg-brand-soft">
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 sm:h-6 sm:w-6">
                <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[10.5px] font-semibold text-slate-500 sm:text-[11.5px] dark:text-muted">
                Active Traders
              </p>
              <p className="numeric mt-0.5 text-[15px] font-bold leading-tight text-slate-900 sm:text-[18px] dark:text-foreground">
                {loading && !sentiment
                  ? "—"
                  : activeTraders.toLocaleString("en-IN")}
              </p>
              {joinedToday > 0 && (
                <p className="mt-0.5 text-[10.5px] font-semibold text-profit sm:text-[11px]">
                  &#9650; +{joinedToday}
                </p>
              )}
            </div>
          </div>

          {/* 4. Traders in Profit */}
          <div className="flex flex-col gap-1.5 rounded-xl bg-white/95 backdrop-blur-sm p-2.5 text-slate-900 shadow-md sm:flex-row sm:items-start sm:gap-3 sm:p-3.5 dark:bg-surface/95 dark:text-foreground">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-amber-50 text-amber-500 sm:h-10 sm:w-10 dark:bg-amber-soft">
              <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 sm:h-6 sm:w-6">
                <path d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.1c1.63-.33 2.98-1.46 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z" />
              </svg>
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[10.5px] font-semibold text-slate-500 sm:text-[11.5px] dark:text-muted">
                Traders in Profit
              </p>
              <p className="numeric mt-0.5 text-[15px] font-bold leading-tight text-profit sm:text-[18px]">
                {loading && !sentiment ? "—" : `${computedWinPct}%`}
              </p>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-surface-sunken">
                <div
                  className="h-full rounded-full bg-profit transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, computedWinPct))}%` }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
