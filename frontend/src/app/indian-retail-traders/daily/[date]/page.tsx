import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ReportKpiGrid,
  TopTradersSection,
  VerifyBrokerCtaBanner,
  formatDayLabel,
  formatMonthLabel,
} from "@/components/RetailTradersReportView";
import { formatSignedINR } from "@/lib/format";
import { fetchDailyReport } from "@/lib/reportsApi";

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ date: string }>;
}): Promise<Metadata> {
  const { date } = await params;
  const data = await fetchDailyReport(date);
  if (!data) {
    return { title: "Daily Report Not Found", robots: { index: false } };
  }
  const label = formatDayLabel(data.date);
  const pnlStr = formatSignedINR(data.stats.net_pnl_total);
  return {
    title: `Indian Retail Traders P&L on ${label} (${pnlStr})`,
    description: `On ${label}, ${data.stats.unique_traders} broker-verified Indian retail traders recorded ${pnlStr} combined net P&L (${data.stats.win_pct}% profitable).`,
    alternates: { canonical: `/indian-retail-traders/daily/${data.date}` },
  };
}

export default async function DailyReportPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();

  const data = await fetchDailyReport(date);
  if (!data) notFound();

  const label = formatDayLabel(data.date);
  const lossPct = Math.max(0, Math.round((100 - data.stats.win_pct) * 10) / 10);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: "https://retailtraders.in/" },
              {
                "@type": "ListItem",
                position: 2,
                name: "Indian Retail Traders",
                item: "https://retailtraders.in/indian-retail-traders",
              },
              {
                "@type": "ListItem",
                position: 3,
                name: formatMonthLabel(data.month),
                item: `https://retailtraders.in/indian-retail-traders/monthly/${data.month}`,
              },
              {
                "@type": "ListItem",
                position: 4,
                name: label,
                item: `https://retailtraders.in/indian-retail-traders/daily/${data.date}`,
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
        <Link href={`/indian-retail-traders/yearly/${data.year}`} className="hover:text-brand">
          {data.year}
        </Link>
        <span>/</span>
        <Link href={`/indian-retail-traders/monthly/${data.month}`} className="hover:text-brand">
          {formatMonthLabel(data.month)}
        </Link>
        <span>/</span>
        <span className="text-foreground">{label}</span>
      </nav>

      <header className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-3">
        <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">
          How Much Did Indian Retail Traders Gain or Lose on {label}?
        </h1>
        <p className="text-sm leading-relaxed text-ink-soft sm:text-base">
          On <strong>{label}</strong>,{" "}
          <strong>{data.stats.unique_traders.toLocaleString("en-IN")} broker-verified Indian retail traders</strong>{" "}
          recorded a combined net P&amp;L of{" "}
          <strong className={data.stats.net_pnl_total >= 0 ? "text-profit" : "text-loss"}>
            {formatSignedINR(data.stats.net_pnl_total)}
          </strong>{" "}
          across {data.stats.sessions_count} sessions. <strong>{data.stats.win_pct}%</strong>{" "}
          finished profitable and <strong>{lossPct}%</strong> finished in loss.
        </p>

        <div className="flex flex-wrap gap-2 pt-1 text-xs font-semibold">
          {data.prev_day && (
            <Link
              href={`/indian-retail-traders/daily/${data.prev_day}`}
              className="rounded-lg border border-line bg-surface-alt px-3 py-1.5 hover:border-brand"
            >
              ← Previous Session ({data.prev_day})
            </Link>
          )}
          {data.next_day && (
            <Link
              href={`/indian-retail-traders/daily/${data.next_day}`}
              className="rounded-lg border border-line bg-surface-alt px-3 py-1.5 hover:border-brand"
            >
              Next Session ({data.next_day}) →
            </Link>
          )}
        </div>
      </header>

      <ReportKpiGrid stats={data.stats} />
      <TopTradersSection traders={data.top_traders} heading={`Top Verified Traders on ${label}`} />
      <VerifyBrokerCtaBanner />
    </div>
  );
}
