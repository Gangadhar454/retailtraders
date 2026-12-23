import type { Metadata } from "next";
import Link from "next/link";

import { BrokerIcon } from "@/components/BrokerIcon";
import { formatSignedINR } from "@/lib/format";
import { fetchSeoFeedAndSentiment } from "@/lib/seoFeed";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Sensibull Verified P&L Alternative for Dhan, Upstox & Angel One | RetailTraders.in",
  description:
    "Looking for a Sensibull Verified P&L alternative? RetailTraders.in offers free multi-broker verified P&L for Dhan, Upstox, and Angel One, 3D performance maps, and verified trader communities.",
  keywords: [
    "Sensibull verified P&L alternative",
    "Sensibull verified P&L",
    "Dhan Upstox Angel One verified P&L",
    "RetailTraders.in",
  ],
  alternates: { canonical: "https://retailtraders.in/sensibull-verified-pnl-alternative" },
  openGraph: {
    title: "Sensibull Verified P&L Alternative for Dhan, Upstox & Angel One | RetailTraders.in",
    description:
      "Looking for a Sensibull Verified P&L alternative? RetailTraders.in offers free multi-broker verified P&L for Dhan, Upstox, and Angel One, 3D performance maps, and verified trader communities.",
    url: "https://retailtraders.in/sensibull-verified-pnl-alternative",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Sensibull Verified P&L Alternative for Dhan, Upstox & Angel One | RetailTraders.in",
    description:
      "Free multi-broker verified P&L for Dhan, Upstox, and Angel One, 3D performance maps, and verified trader communities.",
  },
};

const FAQS = [
  {
    q: "Which brokers are supported on RetailTraders.in?",
    a: "RetailTraders.in currently supports live read-only OAuth P&L verification for Dhan, Upstox, and Angel One, with zero manual entry or screenshot uploads.",
  },
  {
    q: "Is RetailTraders.in free to browse and verify?",
    a: "Yes. Browsing the live Market Pulse, leaderboards, trader profiles, and 3D Performance Maps is 100% free with no login required, and connecting your broker to verify P&L is also free.",
  },
  {
    q: "What makes RetailTraders.in different from single-link P&L tools?",
    a: "Beyond verified daily links, RetailTraders.in provides interactive 3D Performance & Drawdown Maps, verified trader communities with transparent group P&L, and a public India-wide Live Market Pulse.",
  },
];

export default async function SensibullAlternativeRootPage() {
  const { entries, sentiment } = await fetchSeoFeedAndSentiment();
  const previewEntries = entries.slice(0, 4);

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };

  const rows = [
    {
      feature: "Multi-Broker Support (Dhan, Upstox, Angel One)",
      rt: "All 3 Live (Read-Only OAuth)",
      other: "Varies by broker tie-up",
    },
    {
      feature: "Interactive 3D Performance & Drawdown Maps",
      rt: "Included Free",
      other: "Not available",
    },
    {
      feature: "Verified Trader Communities & Group P&L",
      rt: "Built-in Live Chat & Group P&L",
      other: "Individual share links only",
    },
    {
      feature: "Public Live Market Pulse",
      rt: "Live India Retail Sentiment & Feed",
      other: "No community pulse",
    },
    {
      feature: "Free Open Browsing",
      rt: "No Login Needed to Browse",
      other: "Link-by-link",
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      {/* Hero */}
      <header className="rounded-2xl border border-line bg-surface p-6 sm:p-8 space-y-4">
        <span className="inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand">
          Multi-Broker Verified P&amp;L · India
        </span>
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          Multi-Broker Verified P&amp;L — Built for Indian Retail Traders
        </h1>
        <p className="max-w-3xl text-base leading-relaxed text-ink-soft">
          If you trade on <strong>Dhan, Upstox, or Angel One</strong> and want an open,
          multi-broker verified P&amp;L platform with 3D equity &amp; drawdown maps, verified
          communities, and live market-wide retail sentiment — RetailTraders.in is built for you.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link href="/publish" className="btn-base btn-primary px-5 py-2.5 text-sm font-bold">
            Connect Your Broker — Free
          </Link>
          <Link
            href="/leaderboard"
            className="btn-base border border-line bg-surface-alt px-5 py-2.5 text-sm font-semibold text-foreground hover:border-line-strong"
          >
            Explore Live Verified Traders
          </Link>
        </div>
      </header>

      {/* Feature Comparison Table */}
      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs overflow-x-auto">
        <h2 className="mb-4 text-xl font-extrabold text-foreground">
          Platform Capabilities Comparison
        </h2>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-2.5 pr-4">Capability</th>
              <th className="py-2.5 pr-4 text-brand">RetailTraders.in</th>
              <th className="py-2.5">Single-Link Verified Tools</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.feature} className="hover:bg-surface-alt/40">
                <td className="py-3.5 pr-4 font-semibold text-foreground">{r.feature}</td>
                <td className="py-3.5 pr-4 font-bold text-profit">{r.rt}</td>
                <td className="py-3.5 text-ink-soft">{r.other}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Live Market Pulse Preview */}
      <section className="rounded-2xl border border-line bg-surface p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-foreground">
              Live Market Pulse Preview
            </h2>
            <p className="text-xs sm:text-sm text-ink-soft">
              Real-time verified trader outcomes currently live on RetailTraders.in.
            </p>
          </div>
          <Link href="/" className="text-xs font-bold text-brand hover:underline">
            Open Full Dashboard &rarr;
          </Link>
        </div>

        {sentiment && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface-alt/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Active Verified Traders
              </div>
              <div className="mt-1 text-2xl font-black text-foreground">
                {sentiment.total_users_count ?? sentiment.trader_count}
              </div>
            </div>
            <div className="rounded-xl border border-line bg-surface-alt/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Latest Session Net P&amp;L
              </div>
              <div
                className={`mt-1 text-2xl font-black ${
                  sentiment.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                }`}
              >
                {formatSignedINR(sentiment.net_pnl_total)}
              </div>
            </div>
            <div className="rounded-xl border border-line bg-surface-alt/60 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-muted">
                Traders in Profit
              </div>
              <div className="mt-1 text-2xl font-black text-brand">
                {sentiment.trader_count > 0
                  ? `${Math.round((sentiment.profitable_count / sentiment.trader_count) * 100)}%`
                  : "—"}
              </div>
            </div>
          </div>
        )}

        {previewEntries.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {previewEntries.map((item) => {
              const isProfit = item.record.net_pnl >= 0;
              return (
                <Link
                  key={item.record.record_id}
                  href={`/u/${encodeURIComponent(item.user.username)}`}
                  className="rounded-xl border border-line bg-surface-alt/40 p-4 flex items-center justify-between gap-3 hover:border-brand/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-foreground">
                        {item.user.display_name}
                      </span>
                      <BrokerIcon brokerSource={item.record.broker_source} size="sm" />
                    </div>
                    <p className="text-xs text-muted truncate">
                      @{item.user.username} &middot; {item.record.trade_count} trades
                    </p>
                  </div>
                  <span
                    className={`shrink-0 text-base font-extrabold ${
                      isProfit ? "text-profit" : "text-loss"
                    }`}
                  >
                    {formatSignedINR(item.record.net_pnl)}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* FAQ Section */}
      <section className="rounded-2xl border border-line bg-surface p-6 space-y-4">
        <h2 className="text-xl font-extrabold text-foreground">
          Frequently Asked Questions
        </h2>
        <div className="divide-y divide-line">
          {FAQS.map((faq) => (
            <div key={faq.q} className="py-3.5 first:pt-1 last:pb-1 space-y-1">
              <h3 className="text-sm font-bold text-foreground">{faq.q}</h3>
              <p className="text-xs sm:text-sm text-ink-soft leading-relaxed">{faq.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
