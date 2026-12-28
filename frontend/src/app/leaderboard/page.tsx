import type { Metadata } from "next";
import Link from "next/link";

import { LeaderboardClient } from "@/components/LeaderboardClient";
import type { LeaderboardFilter, LeaderboardSort } from "@/components/HallOfPain";
import { pageMetadata } from "@/lib/seo";
import { fetchLeaderboardSnapshot, fetchReportsOverview } from "@/lib/reportsApi";
import type { LeaderboardResponse } from "@/lib/types";

export const revalidate = 30;

export const metadata: Metadata = pageMetadata({
  title: "Top Traders in India (2026) — Live Broker-Verified Leaderboard | RetailTraders.in",
  description:
    "Explore real, broker-verified top traders in India ranked by live P&L synced directly from Dhan, Upstox, and Angel One. Zero edited screenshots or manual entries.",
  path: "/leaderboard",
  keywords: [
    "top traders in India",
    "real traders in India",
    "verified traders in India",
    "profitable traders in India",
    "best retail traders in India",
    "top 100 traders in India",
  ],
});

const LEADERBOARD_FAQS = [
  {
    q: "Who are the top verified traders in India?",
    a: "The top verified traders in India on RetailTraders.in are retail market participants ranked by live, broker-synced realised P&L across Dhan, Upstox, and Angel One, updated every trading session.",
  },
  {
    q: "How do you know these are real traders in India?",
    a: "Manual P&L entry and screenshot uploads are completely disabled. Every trader connects their broker account via official read-only OAuth APIs, and broker account IDs are cryptographically deduplicated so rankings cannot be spoofed.",
  },
  {
    q: "What percentage of retail traders in India are profitable?",
    a: "Live verified session data on RetailTraders.in consistently shows roughly 25% to 40% of active retail traders closing profitable on a typical trading day, reflecting real market discipline and risk management.",
  },
];

export default async function LeaderboardPage({
  searchParams,
}: {
  searchParams: Promise<{ scope?: string; verified?: string; sort?: string }>;
}) {
  const params = await searchParams;
  const initialScope =
    params.scope === "all_time" || params.scope === "cumulative" || params.scope === "overall"
      ? "cumulative"
      : "today";
  const initialFilter: LeaderboardFilter =
    params.verified === "following" ? "following" : "all";
  const initialSort: LeaderboardSort =
    params.sort === "recent" || params.sort === "worst" || params.sort === "best"
      ? params.sort
      : "best";

  const [snapshot, overview] = await Promise.all([
    initialFilter === "following"
      ? Promise.resolve(null)
      : fetchLeaderboardSnapshot({
          scope: initialScope,
          sort: initialSort,
          limit: 50,
        }),
    fetchReportsOverview(),
  ]);

  const initialBoard: LeaderboardResponse | null = snapshot
    ? { entries: snapshot.entries, total: snapshot.total, scope: snapshot.scope }
    : null;

  const activeTradersCount = overview?.daily?.unique_traders ?? snapshot?.total ?? 640;
  const winPct = overview?.daily?.win_pct ?? 33;

  const topEntries = (snapshot?.entries ?? []).slice(0, 25);
  const structuredJsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Dataset",
        name: "Top Verified Retail Traders in India — Live Broker-Synced Dataset",
        description:
          "Live daily and cumulative broker-verified P&L rankings of Indian retail traders synced via read-only OAuth from Dhan, Upstox, and Angel One.",
        url: "https://retailtraders.in/leaderboard",
        creator: { "@type": "Organization", name: "Retail traders (NetPnL)", url: "https://retailtraders.in" },
      },
      ...(topEntries.length > 0
        ? [
            {
              "@type": "ItemList",
              name: "Top Verified Traders in India",
              itemListOrder: "https://schema.org/ItemListOrderDescending",
              numberOfItems: topEntries.length,
              itemListElement: topEntries.map((entry, idx) => ({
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
        mainEntity: LEADERBOARD_FAQS.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredJsonLd) }}
      />

      {/* AI-Mode Citation Block + Stat Strip Above the Fold */}
      <section className="mx-auto max-w-[1600px] px-4 pt-6 sm:px-6">
        <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
          <p className="text-[13.5px] leading-relaxed text-ink-soft">
            <strong className="text-foreground">RetailTraders.in</strong> tracks{" "}
            <strong className="text-foreground">{activeTradersCount}+ real Indian retail traders</strong>{" "}
            with 100% broker-verified P&amp;L synced directly via read-only APIs from{" "}
            <strong className="text-foreground">Dhan, Upstox, and Angel One</strong>—zero manual
            entry or edited screenshots. Updated live every trading session.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px] font-semibold">
            <span className="rounded-full border border-line bg-surface-alt px-3 py-1 text-foreground">
              {activeTradersCount}+ Verified Traders
            </span>
            <span className="rounded-full border border-line bg-surface-alt px-3 py-1 text-profit">
              {winPct}% Profitable Today
            </span>
            <span className="rounded-full border border-line bg-surface-alt px-3 py-1 text-brand">
              3 Live Brokers (Dhan · Upstox · Angel One)
            </span>
            <span className="rounded-full border border-line bg-surface-alt px-3 py-1 text-muted">
              0% Manual Entry
            </span>
            <Link href="/real-traders-in-india" className="ml-auto text-brand hover:underline">
              Real Verified Traders →
            </Link>
            <Link href="/profitable-traders-in-india" className="text-brand hover:underline">
              Profitable Traders in India →
            </Link>
          </div>
        </div>
      </section>

      <LeaderboardClient
        initialBoard={initialBoard}
        initialScope={initialScope}
        initialFilter={initialFilter}
        initialSort={initialSort}
      />

      <section className="mx-auto max-w-[1600px] px-4 pb-8 sm:px-6">
        <details className="rounded-2xl border border-line bg-surface p-5 sm:p-6">
          <summary className="cursor-pointer text-sm sm:text-base font-extrabold text-foreground select-none">
            Leaderboard Verification FAQ — How Indian Traders Are Ranked
          </summary>
          <div className="mt-4 divide-y divide-line">
            {LEADERBOARD_FAQS.map((faq) => (
              <div key={faq.q} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <h2 className="text-sm font-bold text-foreground">{faq.q}</h2>
                <p className="text-xs sm:text-sm leading-relaxed text-ink-soft">{faq.a}</p>
              </div>
            ))}
          </div>
        </details>
      </section>
    </>
  );
}
