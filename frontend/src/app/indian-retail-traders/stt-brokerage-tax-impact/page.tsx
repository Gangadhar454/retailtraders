import type { Metadata } from "next";
import Link from "next/link";

import {
  BrokerageSttRealityBox,
  EditorialTakeaway,
  SampleCoverageNote,
  VerifyBrokerCtaBanner,
} from "@/components/RetailTradersReportView";
import { FrictionCompare } from "@/components/ReportCharts";
import { formatINR } from "@/lib/format";
import { fetchReportsOverview } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 120;

export const metadata: Metadata = pageMetadata({
  title: "STT, Brokerage & LTCG/STCG Tax: The Hidden Bill Indian Retail Traders Pay",
  description:
    "How much brokerage and STT do Indian retail traders actually pay? Explore live estimated transaction charges, STT on options, and STCG vs LTCG tax impact in India.",
  path: "/indian-retail-traders/stt-brokerage-tax-impact",
  keywords: [
    "STT on options India",
    "brokerage and STT paid by retail traders",
    "LTCG STCG tax on trading India",
    "how much STT retail traders pay",
    "hidden charges in F&O trading India",
  ],
});

export default async function SttBrokerageTaxArticlePage() {
  const overview = await fetchReportsOverview();
  const daily = overview?.daily;
  const monthly = overview?.monthly;
  const allTime = overview?.all_time;

  const faqs = [
    {
      q: "Do I still pay STT and brokerage if my trade ends in a loss?",
      a: "Yes. STT (Securities Transaction Tax), brokerage, exchange transaction fees, SEBI turnover fees, stamp duty, and 18% GST are charged on turnover — regardless of whether you close in profit or loss.",
    },
    {
      q: "How are F&O, STCG, and LTCG taxed in India?",
      a: "Equity delivery held over 12 months attracts 12.5% LTCG (above the ₹1.25L annual exemption), short-term equity delivery under 12 months attracts 20% STCG, while F&O and intraday trades are treated as business income taxed at your income tax slab.",
    },
    {
      q: "Why do active option scalpers struggle after STT and brokerage?",
      a: "Taking 15–20 round-trip trades a day creates ₹1,100–₹1,500+ in guaranteed daily friction (~₹25,000+/month), meaning even a 50% win-rate trader finishes red after costs.",
    },
  ];

  return (
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Article",
                headline:
                  "STT, Brokerage & LTCG/STCG Tax: The Hidden Bill Indian Retail Traders Pay",
                description:
                  "Data-backed breakdown of estimated brokerage, STT, and capital gains taxes paid by Indian retail traders.",
                author: { "@type": "Organization", name: "Retail traders (NetPnL)" },
              },
              {
                "@type": "FAQPage",
                mainEntity: faqs.map((f) => ({
                  "@type": "Question",
                  name: f.q,
                  acceptedAnswer: { "@type": "Answer", text: f.a },
                })),
              },
            ],
          }),
        }}
      />

      <nav className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
        <Link href="/indian-retail-traders" className="hover:text-brand">
          Indian Retail Traders
        </Link>
        <span>/</span>
        <span className="text-foreground">STT, Brokerage &amp; Tax Impact</span>
      </nav>

      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-amber-500/15 px-3 py-1 uppercase tracking-wider text-amber-700 dark:text-amber-300">
            Deep Dive · Taxes &amp; Trading Friction
          </span>
          <span className="text-muted">4 min read · Live Data</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          STT, Brokerage &amp; LTCG/STCG: The Hidden Bill Indian Retail Traders Pay Every Day
        </h1>

        <EditorialTakeaway label="The Uncomfortable Truth">
          Even when Indian retail traders think they broke even on the chart,{" "}
          <strong>brokerage, STT, exchange fees, and GST</strong> quietly drain lakhs of rupees
          every single session — and <strong>even losing traders pay STT on every exit</strong>.
        </EditorialTakeaway>
        <SampleCoverageNote traders={daily?.unique_traders} />
      </header>

      {/* Live Data Box from Actual Platform Trade Counts */}
      {daily && <BrokerageSttRealityBox stats={daily} periodLabel="Latest Market Session" />}
      {daily && (daily.est_brokerage || daily.est_stt_taxes) && (
        <FrictionCompare
          netPnl={daily.net_pnl_total}
          brokerage={daily.est_brokerage ?? 0}
          taxes={daily.est_stt_taxes ?? 0}
          periodLabel="Latest Market Session"
        />
      )}
      {monthly && <BrokerageSttRealityBox stats={monthly} periodLabel="Current Month" />}
      {monthly && (monthly.est_brokerage || monthly.est_stt_taxes) && (
        <FrictionCompare
          netPnl={monthly.net_pnl_total}
          brokerage={monthly.est_brokerage ?? 0}
          taxes={monthly.est_stt_taxes ?? 0}
          periodLabel="Current Month"
        />
      )}

      {allTime && allTime.total_trades && allTime.total_trades > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-3">
          <h2 className="text-xl font-extrabold text-foreground">
            Cumulative Platform Friction Since Launch
          </h2>
          <p className="text-[15.5px] leading-7 text-ink-soft">
            Across{" "}
            <strong className="text-foreground">
              {allTime.total_trades.toLocaleString("en-IN")} broker-verified trades
            </strong>{" "}
            logged on RetailTraders.in, traders have generated an estimated{" "}
            <strong className="text-amber-600 dark:text-amber-300">
              {formatINR(allTime.est_brokerage ?? 0)}
            </strong>{" "}
            in brokerage and{" "}
            <strong className="text-loss">{formatINR(allTime.est_stt_taxes ?? 0)}</strong> in STT,
            exchange, SEBI &amp; GST charges.
          </p>
        </section>
      )}

      {/* Spicy Educational Breakdown: STT vs STCG vs LTCG */}
      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-5">
        <h2 className="text-xl font-extrabold text-foreground">
          Why Traders Talk About STT, STCG &amp; LTCG Non-Stop
        </h2>

        <div className="space-y-4 text-[15px] leading-7 text-ink-soft">
          <div>
            <h3 className="text-base font-bold text-foreground">
              1. STT (Securities Transaction Tax) — Paid Win or Lose
            </h3>
            <p className="mt-1">
              Unlike income tax, STT is collected directly at the exchange on every sell side in
              options and futures. Whether your expiry trade doubled or went to zero, STT is
              deducted automatically — punishing high-frequency overtrading more than anything else.
            </p>
          </div>

          <div>
            <h3 className="text-base font-bold text-foreground">
              2. STCG (20%) &amp; LTCG (12.5%) — The Equity Investor Squeeze
            </h3>
            <p className="mt-1">
              After India&apos;s revised capital gains regime, short-term equity gains (held under
              12 months) are taxed at <strong>20% STCG</strong>, while long-term gains (over 12
              months) face <strong>12.5% LTCG</strong> above ₹1.25 lakh — on top of the STT you
              already paid when buying and selling.
            </p>
          </div>

          <div>
            <h3 className="text-base font-bold text-foreground">
              3. Overtrading: The Silent Account Killer
            </h3>
            <p className="mt-1">
              A trader taking 20 round-trip option trades a day pays roughly ₹1,500/day in pure
              brokerage + statutory taxes (~₹30,000/month across 20 trading days). Cutting out
              low-conviction revenge trades often improves net P&amp;L faster than any new indicator.
            </p>
          </div>
        </div>
      </section>

      <VerifyBrokerCtaBanner />

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-4">
        <h2 className="text-lg font-extrabold text-foreground">Tax &amp; Charges FAQs</h2>
        <div className="space-y-4">
          {faqs.map((f) => (
            <div key={f.q} className="border-b border-line/60 pb-4 last:border-b-0 last:pb-0">
              <h3 className="text-sm font-bold text-foreground">{f.q}</h3>
              <p className="mt-1.5 text-sm leading-6 text-ink-soft">{f.a}</p>
            </div>
          ))}
        </div>
      </section>
    </article>
  );
}
