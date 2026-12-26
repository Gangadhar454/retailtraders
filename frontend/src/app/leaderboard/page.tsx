import type { Metadata } from "next";

import { LeaderboardClient } from "@/components/LeaderboardClient";
import type { LeaderboardFilter, LeaderboardSort } from "@/components/HallOfPain";
import { pageMetadata } from "@/lib/seo";
import { fetchLeaderboardSnapshot } from "@/lib/reportsApi";
import type { LeaderboardResponse } from "@/lib/types";

export const revalidate = 30;

export const metadata: Metadata = pageMetadata({
  title: "Top 100 Verified Traders in India — Live Broker-Synced Leaderboard",
  description:
    "Explore the top verified retail traders in India ranked by real broker-synced P&L across Dhan, Upstox, and Angel One. Zero edited screenshots, updated live.",
  path: "/leaderboard",
  keywords: [
    "top 100 traders in India",
    "top verified traders in India",
    "verified trading leaderboard India",
    "RetailTraders.in",
  ],
});

const LEADERBOARD_FAQS = [
  {
    q: "How are the top traders in India verified?",
    a: "Every trader on the RetailTraders.in leaderboard connects their Dhan, Upstox, or Angel One account through official read-only OAuth APIs. Realised P&L and trade counts are pulled straight from the broker.",
  },
  {
    q: "Can anyone fake their ranking on this leaderboard?",
    a: "No. Manual P&L entry and screenshot uploads are completely disabled, and every broker account is cryptographically deduplicated so rankings cannot be spoofed or edited.",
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

  const snapshot =
    initialFilter === "following"
      ? null
      : await fetchLeaderboardSnapshot({
          scope: initialScope,
          sort: initialSort,
          limit: 50,
        });

  const initialBoard: LeaderboardResponse | null = snapshot
    ? { entries: snapshot.entries, total: snapshot.total, scope: snapshot.scope }
    : null;

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: LEADERBOARD_FAQS.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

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
