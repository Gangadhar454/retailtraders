import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import {
  BrokerageSttRealityBox,
  EditorialTakeaway,
  ReportKpiGrid,
  ReportSentimentBar,
  SampleCoverageNote,
  TopTradersSection,
  VerifyBrokerCtaBanner,
  formatDayLabel,
  formatMonthLabel,
} from "@/components/RetailTradersReportView";
import {
  FrictionCompare,
  OutcomeDonut,
  PnlColumnChart,
} from "@/components/ReportCharts";
import { formatSignedINR } from "@/lib/format";
import { fetchDailyReport, fetchMonthlyReport } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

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
  return pageMetadata({
    title: `Indian Retail Traders P&L on ${label} (${pnlStr})`,
    description: `On ${label}, ${data.stats.unique_traders} broker-verified Indian retail traders recorded ${pnlStr} combined net P&L (${data.stats.win_pct}% profitable).`,
    path: `/indian-retail-traders/daily/${data.date}`,
  });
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
  const monthReport = await fetchMonthlyReport(data.year, data.month.slice(5));
  const monthPoints = [...(monthReport?.days ?? [])]
    .reverse()
    .map((d) => ({
      key: d.date,
      label: d.date.slice(8),
      value: d.net_pnl_total,
      href: `/indian-retail-traders/daily/${d.date}`,
    }));

  const label = formatDayLabel(data.date);
  const lossPct = Math.max(0, Math.round((100 - data.stats.win_pct) * 10) / 10);
  const isPositiveDay = data.stats.net_pnl_total >= 0;

  return (
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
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

      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-brand-soft px-3 py-1 uppercase tracking-wider text-brand">
            Daily Market Session Report
          </span>
          <span className="text-muted">Broker-Verified · IST</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          How Much Did Indian Retail Traders Gain or Lose on {label}?
        </h1>

        <EditorialTakeaway label="Session Summary">
          On <strong>{label}</strong>,{" "}
          <strong>{data.stats.unique_traders.toLocaleString("en-IN")} broker-verified Indian retail traders</strong>{" "}
          recorded a combined net P&amp;L of{" "}
          <strong className={isPositiveDay ? "text-profit" : "text-loss"}>
            {formatSignedINR(data.stats.net_pnl_total)}
          </strong>{" "}
          across {data.stats.sessions_count} sessions. Exactly{" "}
          <strong>{data.stats.win_pct}%</strong> closed profitable while{" "}
          <strong>{lossPct}%</strong> closed in loss.
        </EditorialTakeaway>
        <SampleCoverageNote traders={data.stats.unique_traders} />

        <div className="flex flex-wrap gap-2 pt-1 text-xs font-semibold">
          {data.prev_day && (
            <Link
              href={`/indian-retail-traders/daily/${data.prev_day}`}
              className="rounded-full border border-line bg-surface px-3.5 py-1.5 hover:border-brand"
            >
              ← Previous Session ({data.prev_day})
            </Link>
          )}
          {data.next_day && (
            <Link
              href={`/indian-retail-traders/daily/${data.next_day}`}
              className="rounded-full border border-line bg-surface px-3.5 py-1.5 hover:border-brand"
            >
              Next Session ({data.next_day}) →
            </Link>
          )}
        </div>
      </header>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-foreground">Session Breakdown</h2>
        <ReportSentimentBar stats={data.stats} />
        <OutcomeDonut
          profitable={data.stats.profitable_count}
          losing={data.stats.losing_count}
          winPct={data.stats.win_pct}
          title={`Win / loss split on ${label}`}
        />
        <ReportKpiGrid stats={data.stats} />
        {monthPoints.length > 1 && (
          <PnlColumnChart
            points={monthPoints}
            title={`${formatMonthLabel(data.month)} daily aggregate P&L`}
            caption="Tap a bar to open that session"
          />
        )}
        {(data.stats.est_brokerage || data.stats.est_stt_taxes) && (
          <FrictionCompare
            netPnl={data.stats.net_pnl_total}
            brokerage={data.stats.est_brokerage ?? 0}
            taxes={data.stats.est_stt_taxes ?? 0}
            periodLabel={label}
          />
        )}

        <div className="rounded-2xl border border-line bg-surface p-5 text-[15px] leading-7 text-ink-soft">
          <p>
            On <strong className="text-foreground">{label}</strong>,{" "}
            <strong className="text-foreground">{data.stats.unique_traders}</strong> verified
            Indian retail traders recorded a combined net P&amp;L of{" "}
            <strong className={isPositiveDay ? "text-profit" : "text-loss"}>
              {formatSignedINR(data.stats.net_pnl_total)}
            </strong>{" "}
            with <strong className="text-foreground">{data.stats.win_pct}%</strong> finishing
            profitable ({data.stats.profitable_count} green vs {data.stats.losing_count} red,{" "}
            {lossPct}% in drawdown). The top verified session reached{" "}
            <strong className="text-profit">{formatSignedINR(data.stats.biggest_gain)}</strong>,
            while the largest loss was{" "}
            <strong className="text-loss">{formatSignedINR(data.stats.biggest_loss)}</strong>.
            Every entry was pulled directly from Upstox, Angel One, or Dhan with zero manual
            editing.
          </p>
        </div>
      </section>

      <TopTradersSection traders={data.top_traders} heading={`Top Verified Traders on ${label}`} />
      <BrokerageSttRealityBox stats={data.stats} periodLabel={label} />
      <VerifyBrokerCtaBanner />
    </article>
  );
}
