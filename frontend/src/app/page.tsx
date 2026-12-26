import Link from "next/link";

import { ResponsiveHome } from "@/components/ResponsiveHome";
import { formatSignedINR } from "@/lib/format";
import { fetchReportsOverview } from "@/lib/reportsApi";

export const revalidate = 60;

export default async function HomePage() {
  const overview = await fetchReportsOverview();
  const daily = overview?.daily;
  const latestDay = overview?.latest_day;

  const serverFallback = (
    <div className="min-h-[100dvh] bg-canvas text-foreground">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        <section className="rounded-2xl bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] p-6 text-white shadow-lg">
          <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
            Live India Retail Sentiment · 100% Broker-Verified
          </p>
          <h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">
            Indian Retail Traders Daily P&amp;L, Verified Leaderboard &amp; Live Chat
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-blue-100/90">
            Track how much Indian retail traders gained or lost today with 100% read-only
            broker-verified trades from Upstox, Angel One, and Dhan.
          </p>
          {daily && latestDay && (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-white/10 p-3.5">
                <div className="text-xs text-blue-200">Verified Net P&amp;L ({latestDay})</div>
                <div className="mt-1 text-xl font-bold">{formatSignedINR(daily.net_pnl_total)}</div>
              </div>
              <div className="rounded-xl bg-white/10 p-3.5">
                <div className="text-xs text-blue-200">Traders Logged</div>
                <div className="mt-1 text-xl font-bold">{daily.unique_traders}</div>
              </div>
              <div className="rounded-xl bg-white/10 p-3.5">
                <div className="text-xs text-blue-200">Traders in Profit</div>
                <div className="mt-1 text-xl font-bold">{daily.win_pct}%</div>
              </div>
            </div>
          )}
          <nav className="mt-5 flex flex-wrap gap-3 text-xs font-semibold">
            <Link href="/indian-retail-traders" className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
              Indian Retail Traders Report
            </Link>
            <Link href="/leaderboard" className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
              Verified Leaderboard
            </Link>
            <Link href="/community" className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
              Trader Communities
            </Link>
            <Link href="/upstox-verified-pnl" className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
              Upstox Verified P&amp;L
            </Link>
            <Link href="/angel-one-verified-pnl" className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
              Angel One Verified P&amp;L
            </Link>
            <Link href="/dhan-verified-pnl" className="rounded-lg bg-white/15 px-3 py-1.5 hover:bg-white/25">
              Dhan Verified P&amp;L
            </Link>
          </nav>
        </section>
      </div>
    </div>
  );

  return <ResponsiveHome serverFallback={serverFallback} />;
}
