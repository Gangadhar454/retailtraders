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
  formatMonthLabel,
} from "@/components/RetailTradersReportView";
import {
  FrictionCompare,
  OutcomeDonut,
  PnlColumnChart,
  WinRateBars,
} from "@/components/ReportCharts";
import { formatSignedINR } from "@/lib/format";
import { fetchYearlyReport } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ year: string }>;
}): Promise<Metadata> {
  const { year } = await params;
  const data = /^\d{4}$/.test(year) ? await fetchYearlyReport(year) : null;
  if (!data) {
    return { title: "Yearly Report Not Found", robots: { index: false } };
  }
  const pnlStr = formatSignedINR(data.stats.net_pnl_total);
  return pageMetadata({
    title: `How Much Indian Retail Traders Gained or Lost in ${data.year} (${pnlStr})`,
    description: `${data.year} annual report: ${data.stats.sessions_count} broker-verified sessions across ${data.stats.unique_traders} Indian retail traders with ${pnlStr} aggregate P&L.`,
    path: `/indian-retail-traders/yearly/${data.year}`,
  });
}

export default async function YearlyReportPage({
  params,
}: {
  params: Promise<{ year: string }>;
}) {
  const { year } = await params;
  if (!/^\d{4}$/.test(year)) notFound();
  const data = await fetchYearlyReport(year);
  if (!data) notFound();
  const monthPoints = [...data.months].reverse().map((m) => ({
    key: m.month,
    label: formatMonthLabel(m.month).slice(0, 3),
    value: m.net_pnl_total,
    href: `/indian-retail-traders/monthly/${m.month}`,
    secondary: m.win_pct,
  }));

  return (
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
      <nav className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
        <Link href="/indian-retail-traders" className="hover:text-brand">
          Indian Retail Traders
        </Link>
        <span>/</span>
        <span className="text-foreground">{data.year} Annual Report</span>
      </nav>

      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-brand-soft px-3 py-1 uppercase tracking-wider text-brand">
            Annual Transparency Report
          </span>
          <span className="text-muted">{data.year} · Broker-Verified</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          How Much Did Indian Retail Traders Gain or Lose in {data.year}?
        </h1>

        <EditorialTakeaway label={`${data.year} Annual Takeaway`}>
          Across <strong>{data.year}</strong>,{" "}
          <strong>{data.stats.unique_traders.toLocaleString("en-IN")} broker-verified Indian retail traders</strong>{" "}
          logged <strong>{data.stats.sessions_count.toLocaleString("en-IN")} sessions</strong>{" "}
          with an aggregate net P&amp;L of{" "}
          <strong className={data.stats.net_pnl_total >= 0 ? "text-profit" : "text-loss"}>
            {formatSignedINR(data.stats.net_pnl_total)}
          </strong>{" "}
          and a <strong>{data.stats.win_pct}%</strong> session win rate.
        </EditorialTakeaway>
        <SampleCoverageNote traders={data.stats.unique_traders} />
      </header>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-foreground">Annual Sentiment &amp; Metrics</h2>
        <ReportSentimentBar stats={data.stats} />
        <OutcomeDonut
          profitable={data.stats.profitable_count}
          losing={data.stats.losing_count}
          winPct={data.stats.win_pct}
          title={`${data.year} win / loss split`}
        />
        <ReportKpiGrid stats={data.stats} />
        {monthPoints.length > 0 && (
          <>
            <PnlColumnChart
              points={monthPoints}
              title={`${data.year} month-by-month aggregate P&L`}
              caption="Each bar is one calendar month"
            />
            <WinRateBars points={monthPoints} title={`${data.year} monthly win rate`} />
          </>
        )}
        <BrokerageSttRealityBox stats={data.stats} periodLabel={`${data.year} YTD`} />
        {(data.stats.est_brokerage || data.stats.est_stt_taxes) && (
          <FrictionCompare
            netPnl={data.stats.net_pnl_total}
            brokerage={data.stats.est_brokerage ?? 0}
            taxes={data.stats.est_stt_taxes ?? 0}
            periodLabel={`${data.year} YTD`}
          />
        )}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
        <h2 className="text-lg font-extrabold text-foreground">
          Month-by-Month Breakdown ({data.year})
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2.5 pr-4">Month</th>
                <th className="py-2.5 pr-4">Sessions</th>
                <th className="py-2.5 pr-4">Win Rate</th>
                <th className="py-2.5 text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.months.map((m) => (
                <tr key={m.month} className="hover:bg-surface-alt/50">
                  <td className="py-3 pr-4 font-semibold">
                    <Link
                      href={`/indian-retail-traders/monthly/${m.month}`}
                      className="text-brand hover:underline"
                    >
                      {formatMonthLabel(m.month)}
                    </Link>
                  </td>
                  <td className="numeric py-3 pr-4 text-ink-soft">
                    {m.sessions_count.toLocaleString("en-IN")}
                  </td>
                  <td className="py-3 pr-4">
                    <span
                      className={`numeric inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        m.win_pct >= 50
                          ? "bg-profit-soft text-profit"
                          : "bg-loss-soft text-loss"
                      }`}
                    >
                      {m.win_pct}%
                    </span>
                  </td>
                  <td
                    className={`numeric py-3 text-right font-extrabold ${
                      m.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                    }`}
                  >
                    {formatSignedINR(m.net_pnl_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <TopTradersSection traders={data.top_traders} heading={`Top Verified Traders in ${data.year}`} />
      <VerifyBrokerCtaBanner />
    </article>
  );
}
