import type { Metadata } from "next";
import Link from "next/link";

import { EditorialTakeaway } from "@/components/RetailTradersReportView";

export const metadata: Metadata = {
  title: "Sensibull Verified P&L Alternative for Upstox, Angel One & Dhan Traders",
  description:
    "Looking for a Sensibull Verified P&L alternative? RetailTraders.in supports Upstox, Angel One, and Dhan with live leaderboards, 3D performance maps, and verified trader chat.",
  keywords: [
    "Sensibull verified P&L alternative",
    "verified P&L without Sensibull",
    "Upstox Angel One Dhan verified P&L",
  ],
  alternates: { canonical: "/compare/sensibull-verified-pnl-alternative" },
};

export default function SensibullComparisonPage() {
  const rows = [
    { feature: "100% Broker-Verified P&L (Zero Manual Entry)", rt: "Yes", other: "Yes" },
    { feature: "Upstox, Angel One & Dhan Support", rt: "All 3 Live", other: "Broker-limited" },
    { feature: "Live India Retail Sentiment & Daily/Monthly Reports", rt: "Yes (Public Archive)", other: "Individual links only" },
    { feature: "Interactive 3D Performance Map", rt: "Included Free", other: "No" },
    { feature: "Real-Time Trader Chat & Verified Communities", rt: "Built-in Free", other: "No" },
    { feature: "0% Fee P2P UPI Tipping", rt: "Yes", other: "No" },
  ];

  return (
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
      <header className="space-y-4 border-b border-line pb-6">
        <span className="inline-block rounded-full bg-brand-soft px-3 py-1 text-xs font-bold uppercase tracking-wider text-brand">
          Platform Comparison · India
        </span>
        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          Sensibull Verified P&amp;L Alternative for Indian Retail Traders
        </h1>
        <EditorialTakeaway label="TL;DR">
          If you trade on <strong>Upstox, Angel One, or Dhan</strong> and want more than a static
          link — including live India-wide retail sentiment, public verified leaderboards, 3D
          equity maps, and direct chat with verified traders —{" "}
          <strong>RetailTraders.in</strong> is built specifically for you.
        </EditorialTakeaway>
      </header>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs overflow-x-auto">
        <h2 className="mb-4 text-lg font-extrabold text-foreground">
          Feature-by-Feature Comparison
        </h2>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
            <tr>
              <th className="py-2.5 pr-4">Capability</th>
              <th className="py-2.5 pr-4 text-brand">RetailTraders.in</th>
              <th className="py-2.5">Single-Link Tools</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.feature} className="hover:bg-surface-alt/50">
                <td className="py-3.5 pr-4 font-medium text-foreground">{r.feature}</td>
                <td className="py-3.5 pr-4 font-bold text-profit">✓ {r.rt}</td>
                <td className="py-3.5 text-muted">{r.other}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/publish"
          className="rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white hover:opacity-90"
        >
          Verify Your Broker P&amp;L Free →
        </Link>
        <Link
          href="/indian-retail-traders"
          className="rounded-xl border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-foreground hover:border-brand"
        >
          Explore Indian Retail Traders Report
        </Link>
      </div>
    </article>
  );
}
