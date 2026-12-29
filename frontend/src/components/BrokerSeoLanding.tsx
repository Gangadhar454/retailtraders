import Link from "next/link";

import { BrokerIcon } from "@/components/BrokerIcon";
import { TraderTag } from "@/components/TraderTag";
import { formatSignedINR } from "@/lib/format";
import type { FeedEntry, Sentiment } from "@/lib/types";

export interface BrokerFaqItem {
  q: string;
  a: string;
}

interface BrokerSeoLandingProps {
  brokerName: string;
  brokerSlug: "dhan" | "upstox" | "angel_one";
  routePath: string;
  h1: string;
  subtitle: string;
  entries: FeedEntry[];
  sentiment: Sentiment | null;
  faqs: BrokerFaqItem[];
}

export function BrokerSeoLanding({
  brokerName,
  brokerSlug,
  routePath,
  h1,
  subtitle,
  entries,
  sentiment,
  faqs,
}: BrokerSeoLandingProps) {
  const brokerMatched = entries.filter(
    (e) => (e.record.broker_source || "").toLowerCase() === brokerSlug,
  );
  const usingFallback = brokerMatched.length === 0;
  const displayEntries = (usingFallback ? entries : brokerMatched).slice(0, 12);

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.a,
      },
    })),
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
      />

      {/* Hero Section */}
      <section className="rounded-2xl border border-line bg-surface p-6 sm:p-8 shadow-xs">
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <span className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface-alt">
            <BrokerIcon brokerSource={brokerSlug} size="md" />
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-profit-soft px-3 py-1 text-xs font-bold uppercase tracking-wider text-profit">
            ● 100% Broker-Verified · Zero Manual Entry
          </span>
          {sentiment && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface-alt px-3 py-1 text-xs font-semibold text-ink-soft">
              {sentiment.total_users_count ?? sentiment.trader_count} Active Traders on RetailTraders.in
            </span>
          )}
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          {h1}
        </h1>
        <p className="mt-3 max-w-3xl text-base leading-relaxed text-ink-soft">
          {subtitle}
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            href="/publish"
            className="btn-base btn-primary px-5 py-2.5 text-sm font-bold shadow-sm"
          >
            Connect {brokerName} (Read-Only) — Free
          </Link>
          <Link
            href="/leaderboard"
            className="btn-base border border-line bg-surface-alt px-5 py-2.5 text-sm font-semibold text-foreground hover:border-line-strong"
          >
            Explore Top Verified Traders
          </Link>
        </div>

        {/* Trust & Security Callout */}
        <div className="mt-6 rounded-xl border border-brand/25 bg-brand-soft/40 px-4 py-3 text-xs sm:text-[13px] font-medium text-foreground">
          <span className="font-bold text-brand">Security Guarantee:</span> Read-only API access
          &middot; Zero funds held &middot; Cannot place orders &middot; Unaffiliated with{" "}
          {brokerName}.
        </div>
      </section>

      {/* Live Filtered Verified Feed */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold text-foreground">
              {usingFallback
                ? `Latest Verified Daily Sessions (Syncing ${brokerName})`
                : `Live ${brokerName} Verified Daily Sessions (${brokerMatched.length})`}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-ink-soft">
              {usingFallback
                ? `No ${brokerName} sessions synced yet for the latest window — showing recent verified sessions across RetailTraders.in.`
                : `Real realised P&L outcomes synced directly from ${brokerName} accounts with zero manual editing.`}
            </p>
          </div>
          <Link
            href="/"
            className="text-xs font-bold text-brand hover:underline"
          >
            View Full Live Feed &rarr;
          </Link>
        </div>

        {displayEntries.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface p-8 text-center text-sm text-muted">
            Live verified sessions update automatically during NSE/BSE market sessions.{" "}
            <Link href="/publish" className="font-bold text-brand underline">
              Connect {brokerName}
            </Link>{" "}
            to publish your verified session first.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {displayEntries.map((item) => {
              const isProfit = item.record.net_pnl >= 0;
              return (
                <Link
                  key={item.record.record_id}
                  href={`/u/${encodeURIComponent(item.user.username)}`}
                  className="card p-4 transition hover:border-brand/40 hover:bg-surface-alt/40 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-foreground">
                          {item.user.display_name}
                        </span>
                        <BrokerIcon brokerSource={item.record.broker_source} size="sm" />
                        <TraderTag tag={item.user.trader_tag} size="xs" />
                      </div>
                      <p className="text-xs text-muted truncate">@{item.user.username}</p>
                    </div>
                    <span className="shrink-0 rounded-full bg-profit-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-profit">
                      Verified
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between gap-2 border-t border-line/60 pt-2.5">
                    <span
                      className={`text-lg font-extrabold tracking-tight ${
                        isProfit ? "text-profit" : "text-loss"
                      }`}
                    >
                      {formatSignedINR(item.record.net_pnl)}
                    </span>
                    <span className="text-[11px] font-medium text-muted">
                      {item.record.trade_count} trades &middot; {item.record.date}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* 3-Step How It Works */}
      <section className="rounded-2xl border border-line bg-surface p-6 sm:p-8 space-y-5">
        <h2 className="text-xl font-extrabold text-foreground">
          How to Verify Your {brokerName} P&amp;L in 3 Steps
        </h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {[
            {
              step: "1",
              title: `Authorize Read-Only ${brokerName} OAuth`,
              desc: `Sign in free on RetailTraders.in and connect your ${brokerName} account using official read-only OAuth consent.`,
            },
            {
              step: "2",
              title: "Auto-Sync Realised Trades",
              desc: "We pull your settled daily P&L and trade count directly from the broker API — manual entry and editing are completely disabled.",
            },
            {
              step: "3",
              title: "Share Verified Proof & 3D Map",
              desc: "Share your public verified profile link, export a 1080×1350 verification card, and explore your interactive 3D Performance Map.",
            },
          ].map((s) => (
            <div
              key={s.step}
              className="rounded-xl border border-line bg-surface-alt/50 p-4 space-y-1.5"
            >
              <span className="inline-grid h-7 w-7 place-items-center rounded-lg bg-brand/15 text-xs font-black text-brand">
                {s.step}
              </span>
              <h3 className="text-sm font-bold text-foreground">{s.title}</h3>
              <p className="text-xs leading-relaxed text-ink-soft">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* FAQ Section */}
      <section className="rounded-2xl border border-line bg-surface p-6 sm:p-8 space-y-4">
        <h2 className="text-xl font-extrabold text-foreground">
          {brokerName} Verified P&amp;L — Frequently Asked Questions
        </h2>
        <div className="divide-y divide-line">
          {faqs.map((faq) => (
            <div key={faq.q} className="py-4 first:pt-1 last:pb-1 space-y-1.5">
              <h3 className="text-sm font-bold text-foreground">{faq.q}</h3>
              <p className="text-xs sm:text-sm leading-relaxed text-ink-soft">{faq.a}</p>
            </div>
          ))}
        </div>
        <p className="pt-2 text-[11px] text-muted">
          Canonical URL: https://retailtraders.in{routePath}
        </p>
      </section>
    </div>
  );
}
