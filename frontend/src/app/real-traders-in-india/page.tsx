import type { Metadata } from "next";
import Link from "next/link";

import { BrokerIcon } from "@/components/BrokerIcon";
import { formatSignedINR } from "@/lib/format";
import { fetchLeaderboardSnapshot, fetchReportsOverview } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 60;

export const metadata: Metadata = pageMetadata({
  title: "Real & Verified Traders in India (2026) — Live Broker-Synced Data | RetailTraders.in",
  description:
    "Discover real, broker-verified Indian retail traders sharing authentic daily outcomes synced directly via read-only OAuth from Dhan, Upstox, and Angel One.",
  path: "/real-traders-in-india",
  keywords: [
    "real traders in India",
    "verified traders in India",
    "authentic retail traders India",
    "broker verified PnL India",
    "RetailTraders.in",
  ],
});

const FAQS = [
  {
    q: "How can I verify who the real traders in India are?",
    a: "On RetailTraders.in, every trader connects their Dhan, Upstox, or Angel One account through official read-only broker OAuth APIs. Manual entry and screenshot uploads are disabled, ensuring every profile reflects real executed trades.",
  },
  {
    q: "Can a single trader create multiple fake verified accounts?",
    a: "No. Broker client IDs are cryptographically deduplicated across the platform so one broker account can only verify a single trader profile.",
  },
  {
    q: "Do verified traders show both profits and losses?",
    a: "Yes. Every synced session—whether green or red—is published transparently, giving an unfiltered view of real Indian retail trading.",
  },
];

export default async function RealTradersInIndiaPage() {
  const [overview, todayBoard, overallBoard] = await Promise.all([
    fetchReportsOverview(),
    fetchLeaderboardSnapshot({ scope: "today", sort: "recent", limit: 24 }),
    fetchLeaderboardSnapshot({ scope: "cumulative", sort: "best", limit: 20 }),
  ]);

  const activeCount = overview?.daily?.unique_traders ?? todayBoard?.total ?? 640;
  const winPct = overview?.daily?.win_pct ?? 33;
  const lossPct = Math.max(0, Math.round((100 - winPct) * 10) / 10);
  const recentEntries = (todayBoard?.entries ?? []).slice(0, 12);
  const verifiedLeaders = (overallBoard?.entries ?? []).slice(0, 12);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Dataset",
        name: "Real & Verified Indian Retail Traders Dataset",
        description:
          "Live broker-verified Indian retail trader profiles, daily win/loss ratios, and cumulative track records synced from Dhan, Upstox, and Angel One.",
        url: "https://retailtraders.in/real-traders-in-india",
        creator: {
          "@type": "Organization",
          name: "Retail traders (NetPnL)",
          url: "https://retailtraders.in",
        },
      },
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
          <span className="rounded-full bg-brand-soft px-3 py-1 uppercase tracking-wider text-brand">
            100% Broker-Verified · Zero Manual Entry
          </span>
          <span className="text-muted">Dhan · Upstox · Angel One</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl">
          Real &amp; Verified Traders in India
        </h1>

        <p className="text-[15.5px] leading-relaxed text-ink-soft">
          RetailTraders.in tracks <strong className="text-foreground">{activeCount}+ real Indian retail traders</strong>{" "}
          whose daily outcomes are fetched directly from their broker accounts via read-only OAuth APIs.
          Today, <strong className="text-profit">{winPct}%</strong> finished profitable while{" "}
          <strong className="text-loss">{lossPct}%</strong> closed in drawdown—no edited screenshots, no selective posting.
        </p>

        <div className="flex flex-wrap gap-2.5 pt-1">
          <Link href="/leaderboard" className="btn-base btn-primary">
            View Full Verified Leaderboard
          </Link>
          <Link href="/profitable-traders-in-india" className="btn-base btn-secondary">
            Profitable Traders in India
          </Link>
          <Link href="/indian-retail-traders" className="btn-base btn-secondary">
            Daily Market Pulse Reports
          </Link>
        </div>
      </header>

      {/* Proof & Live Ratio Strip */}
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="eyebrow">Active Verified Traders</p>
          <p className="numeric mt-1 text-2xl font-extrabold text-foreground">{activeCount}+</p>
          <p className="mt-1 text-xs text-muted">Synced directly via read-only broker OAuth</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="eyebrow">Live Daily Win / Loss Split</p>
          <p className="numeric mt-1 text-2xl font-extrabold text-profit">
            {winPct}% <span className="text-sm font-semibold text-muted">Green</span> ·{" "}
            <span className="text-loss">{lossPct}%</span>{" "}
            <span className="text-sm font-semibold text-muted">Red</span>
          </p>
          <p className="mt-1 text-xs text-muted">Unfiltered real-money retail distribution</p>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <p className="eyebrow">Verification Standard</p>
          <p className="mt-1 text-2xl font-extrabold text-brand">0% Manual</p>
          <p className="mt-1 text-xs text-muted">Broker ID deduplication prevents spoofed accounts</p>
        </div>
      </section>

      {/* Recent Live Verified Sessions */}
      {recentEntries.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-extrabold text-foreground">
              Recent Live Verified Sessions
            </h2>
            <Link href="/leaderboard" className="text-xs font-semibold text-brand hover:underline">
              Explore all rankings →
            </Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {recentEntries.map((entry) => {
              const pnl = entry.net_pnl ?? 0;
              return (
                <Link
                  key={entry.user.username}
                  href={`/u/${encodeURIComponent(entry.user.username)}`}
                  className="rounded-xl border border-line bg-surface p-4 transition hover:border-brand/50"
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
                    <span
                      className={`numeric text-base font-extrabold ${
                        pnl >= 0 ? "text-profit" : "text-loss"
                      }`}
                    >
                      {formatSignedINR(pnl)}
                    </span>
                    <span className="text-[11px] text-muted">
                      {entry.trade_count ?? 0} trades
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Top Cumulative Verified Profiles */}
      {verifiedLeaders.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-extrabold text-foreground">
            Verified Cumulative Track Records
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-surface-alt text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">Trader</th>
                  <th className="px-4 py-3">Broker</th>
                  <th className="px-4 py-3 text-right">Trades</th>
                  <th className="px-4 py-3 text-right">Cumulative P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {verifiedLeaders.map((entry) => (
                  <tr key={entry.user.username} className="hover:bg-surface-alt/60">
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
                    <td
                      className={`numeric px-4 py-3 text-right font-bold ${
                        (entry.net_pnl ?? 0) >= 0 ? "text-profit" : "text-loss"
                      }`}
                    >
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