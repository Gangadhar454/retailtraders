import type { Metadata } from "next";

import { LeaderboardClient } from "@/components/LeaderboardClient";

export const metadata: Metadata = {
  title: "Top 100 Verified Traders in India — Live Broker-Synced Leaderboard | RetailTraders.in",
  description:
    "Explore the top verified retail traders in India ranked by real broker-synced P&L across Dhan, Upstox, and Angel One. Zero edited screenshots, updated live.",
  keywords: [
    "top 100 traders in India",
    "top verified traders in India",
    "verified trading leaderboard India",
    "RetailTraders.in",
  ],
  alternates: { canonical: "https://retailtraders.in/leaderboard" },
  openGraph: {
    title: "Top 100 Verified Traders in India — Live Broker-Synced Leaderboard | RetailTraders.in",
    description:
      "Explore the top verified retail traders in India ranked by real broker-synced P&L across Dhan, Upstox, and Angel One. Zero edited screenshots, updated live.",
    url: "https://retailtraders.in/leaderboard",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Top 100 Verified Traders in India — Live Broker-Synced Leaderboard | RetailTraders.in",
    description:
      "Explore the top verified retail traders in India ranked by real broker-synced P&L across Dhan, Upstox, and Angel One.",
  },
};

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

export default function LeaderboardPage() {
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

      <LeaderboardClient />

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
