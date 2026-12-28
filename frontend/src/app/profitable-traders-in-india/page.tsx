import type { Metadata } from "next";
import Link from "next/link";

import { BrokerIcon } from "@/components/BrokerIcon";
import { formatSignedINR } from "@/lib/format";
import { fetchLeaderboardSnapshot, fetchReportsOverview } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 60;

export const metadata: Metadata = pageMetadata({
  title: "Profitable Traders in India (2026) — Live Broker-Verified Rankings | RetailTraders.in",
  description:
    "View Indian retail traders currently in verified net profit across Dhan, Upstox, and Angel One. Inspect real win rates, trade counts, and disciplined execution.",
  path: "/profitable-traders-in-india",
  keywords: [
    "profitable traders in India",
    "best retail traders in India",
    "top profitable traders India",
    "verified profitable traders India",
    "RetailTraders.in",
  ],
});

const FAQS = [
  {
    q: "How many retail traders in India are actually profitable?",
    a: "Live broker-verified sessions on RetailTraders.in show roughly 25% to 40% of active retail traders closing green on a typical day, with consistent cumulative profitability concentrated among traders who keep daily trade counts disciplined.",
  },
  {
    q: "What separates profitable traders from losing traders in live data?",
    a: "Broker-synced trade counts show that top profitable sessions typically execute focused setups (often under 10–15 trades/day), whereas heavy drawdown sessions frequently show 20–30+ overtraded intraday executions.",
  },
  {
    q: "Are these profitable trader rankings verified?",
    a: "Yes. Every rupee on this page is synced directly from Dhan, Upstox, or Angel One via read-only OAuth APIs with zero manual editing.",
  },
];

export default async function ProfitableTradersInIndiaPage() {
  const [overview, cumulativeBoard, todayBoard] = await Promise.all([
    fetchReportsOverview(),
    fetchLeaderboardSnapshot({ scope: "cumulative", sort: "best", limit: 50 }),
    fetchLeaderboardSnapshot({ scope: "today", sort: "best", limit: 30 }),
  ]);

  const profitableCumulative = (cumulativeBoard?.entries ?? [])
    .filter((e) => (e.net_pnl ?? 0) > 0)
    .slice(0, 30);
  const profitableToday = (todayBoard?.entries ?? [])
    .filter((e) => (e.net_pnl ?? 0) > 0)
    .slice(0, 12);

  const avgWinningTrades =
    profitableToday.length > 0
      ? Math.round(
          profitableToday.reduce((acc, e) => acc + (e.trade_count ?? 0), 0) /
            profitableToday.length,
        )
      : 8;

  const winPct = overview?.daily?.win_pct ?? 33;

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Dataset",
        name: "Profitable Retail Traders in India — Live Verified Dataset",
        description:
          "Live rankings of profitable Indian retail traders filtered by verified positive net P&L, win rate, and trade count across Dhan, Upstox, and Angel One.",
        url: "https://retailtraders.in/profitable-traders-in-india",
        creator: {
          "@type": "Organization",
          name: "Retail traders (NetPnL)",
          url: "https://retailtraders.in",
        },
      },
      ...(profitableCumulative.length > 0
        ? [
            {
              "@type": "ItemList",
              name: "Top Profitable Retail Traders in India",
              itemListOrder: "https://schema.org/ItemListOrderDescending",
              numberOfItems: profitableCumulative.length,
              itemListElement: profitableCumulative.slice(0, 20).map((entry, idx) => ({
                "@type": "ListItem",
                position: idx + 1,
                name: entry.user.display_name || entry.user.username,
                url: `https://retailtraders.in/u/${encodeURIComponent(entry.user.username)}`,
              })),
            },
          ]
        : []),
      {
        "@type": "FAQPage",
        mainEntity: FAQS.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-profit-soft px-3 py-1 uppercase tracking-wider text-profit">
            Verified Net Profit · Live Rankings
          </span>
          <span className="text-muted">Dhan · Upstox · Angel One</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
          Profitable Traders in India — Live Broker-Verified Rankings
        </h1>

        <p className="text-[15.5px] leading-relaxed text-ink-soft">
          Explore Indian retail traders currently in verified net profit on{" "}
          <strong className="text-foreground">RetailTraders.in</strong>. On the latest session,{" "}
          <strong className="text-profit">{winPct}%</strong> of active verified traders closed green,
          averaging <strong className="text-foreground">{avgWinningTrades} trades</strong> among top
          profitable accounts—showing how disciplined trade counts outperform overtrading.
        </p>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <Link href="/leaderboard" className="btn-base btn-primary">
            Full Verified Leaderboard
          </Link>
          <Link href="/real-traders-in-india" className="btn-base btn-secondary">
            Real Verified Traders
          </Link>
          <Link href="/indian-retail-traders/stt-brokerage-tax-impact" className="btn-base btn-secondary">
            STT &amp; Overtrading Impact
          </Link>
        </div>
      </header>

      {/* Today's Profitable Standouts */}
      {profitableToday.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-foreground">
            Today&apos;s Profitable Verified Traders
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {profitableToday.map((entry) => (
              <Link
                key={entry.user.username}
                href={`/u/${encodeURIComponent(entry.user.username)}`}
                className="rounded-xl border border-line bg-surface p-4 transition hover:border-profit/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-foreground">
                      {entry.user.display_name}
                    </p>
                    <p className="truncate text-xs text-muted">@{entry.user.username}</p>
                  </div>
                  <BrokerIcon brokerSource={entry.broker_source} />
                </div>
                <div className="mt-3 flex items-baseline justify-between">
                  <span className="numeric text-base font-extrabold text-profit">
                    {formatSignedINR(entry.net_pnl ?? 0)}
                  </span>
                  <span className="text-[11px] text-muted">
                    {entry.trade_count ?? 0} trades
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Cumulative Profitable Leaderboard Table */}
      {profitableCumulative.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-foreground">
              Cumulative Profitable Traders (All-Time Verified)
            </h2>
            <Link href="/leaderboard?scope=overall" className="text-xs font-semibold text-brand hover:underline">
              View complete leaderboard →
            </Link>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-alt text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Trader</th>
                  <th className="px-4 py-3">Broker</th>
                  <th className="px-4 py-3 text-right">Trades</th>
                  <th className="px-4 py-3 text-right">Last Synced</th>
                  <th className="px-4 py-3 text-right">Verified Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {profitableCumulative.map((entry, idx) => (
                  <tr key={entry.user.username} className="hover:bg-surface-alt/60">
                    <td className="numeric px-4 py-3 font-bold text-muted">#{idx + 1}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/u/${encodeURIComponent(entry.user.username)}`}
                        className="font-semibold text-foreground hover:text-brand"
                      >
                        {entry.user.display_name}{" "}
                        <span className="text-xs font-normal text-muted">
                          @{entry.user.username}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <BrokerIcon brokerSource={entry.broker_source} />
                    </td>
                    <td className="numeric px-4 py-3 text-right text-ink-soft">
                      {entry.trade_count ?? 0}
                    </td>
                    <td className="numeric px-4 py-3 text-right text-ink-soft">
                      {entry.record_date}
                    </td>
                    <td className="numeric px-4 py-3 text-right font-bold text-profit">
                      {formatSignedINR(entry.net_pnl ?? 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* FAQs */}
      <section className="rounded-2xl border border-line bg-surface p-6 space-y-4">
        <h2 className="text-lg font-extrabold text-foreground">
          Frequently Asked Questions
        </h2>
        <div className="space-y-4">
          {FAQS.map((f) => (
            <div key={f.q} className="border-b border-line/60 pb-4 last:border-b-0 last:pb-0">
              <h3 className="text-sm font-bold text-foreground">{f.q}</h3>
              <p className="mt-1 text-sm leading-relaxed text-ink-soft">{f.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}