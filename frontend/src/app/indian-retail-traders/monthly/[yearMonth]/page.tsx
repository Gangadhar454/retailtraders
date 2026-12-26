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
  WinRateBars,
} from "@/components/ReportCharts";
import { formatSignedINR } from "@/lib/format";
import { fetchMonthlyReport } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 120;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ yearMonth: string }>;
}): Promise<Metadata> {
  const { yearMonth } = await params;
  const [y, m] = yearMonth.split("-");
  const data = y && m ? await fetchMonthlyReport(y, m) : null;
  if (!data) {
    return { title: "Monthly Report Not Found", robots: { index: false } };
  }
  const label = formatMonthLabel(data.month);
  const pnlStr = formatSignedINR(data.stats.net_pnl_total);
  return pageMetadata({
    title: `Indian Retail Traders P&L — ${label} Report (${pnlStr})`,
    description: `${label} report: ${data.stats.sessions_count} broker-verified sessions across ${data.stats.unique_traders} Indian retail traders with ${pnlStr} aggregate P&L (${data.stats.win_pct}% profitable).`,
    path: `/indian-retail-traders/monthly/${data.month}`,
  });
}

export default async function MonthlyReportPage({
  params,
}: {
  params: Promise<{ yearMonth: string }>;
}) {
  const { yearMonth } = await params;
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) notFound();
  const [y, m] = yearMonth.split("-");
  const data = await fetchMonthlyReport(y, m);
  if (!data) notFound();

  const label = formatMonthLabel(data.month);
  const dayPoints = [...data.days].reverse().map((d) => ({
    key: d.date,
    label: d.date.slice(8),
    value: d.net_pnl_total,
    href: `/indian-retail-traders/daily/${d.date}`,
    secondary: d.win_pct,
  }));

  return (
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
      <nav className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted">
        <Link href="/indian-retail-traders" className="hover:text-brand">
          Indian Retail Traders
        </Link>
        <span>/</span>
        <Link href={`/indian-retail-traders/yearly/${data.year}`} className="hover:text-brand">
          {data.year}
        </Link>
        <span>/</span>
        <span className="text-foreground">{label}</span>
      </nav>

      <header className="space-y-4 border-b border-line pb-6">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-brand-soft px-3 py-1 uppercase tracking-wider text-brand">
            Monthly Performance Report
          </span>
          <span className="text-muted">
            {data.green_days} Green Days · {data.red_days} Red Days
          </span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          Indian Retail Traders P&amp;L Report — {label}
        </h1>

        <EditorialTakeaway label={`${label} Executive Summary`}>
          In <strong>{label}</strong>,{" "}
          <strong>{data.stats.unique_traders.toLocaleString("en-IN")} broker-verified Indian retail traders</strong>{" "}
          logged <strong>{data.stats.sessions_count.toLocaleString("en-IN")} sessions</strong>{" "}
          with a combined net P&amp;L of{" "}
          <strong className={data.stats.net_pnl_total >= 0 ? "text-profit" : "text-loss"}>
            {formatSignedINR(data.stats.net_pnl_total)}
          </strong>{" "}
          ({data.green_days} net-positive market days vs {data.red_days} net-negative days, and a{" "}
          <strong>{data.stats.win_pct}%</strong> session win rate).
        </EditorialTakeaway>
        <SampleCoverageNote traders={data.stats.unique_traders} />
      </header>

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-foreground">Monthly Sentiment &amp; Metrics</h2>
        <ReportSentimentBar stats={data.stats} />
        <OutcomeDonut
          profitable={data.stats.profitable_count}
          losing={data.stats.losing_count}
          winPct={data.stats.win_pct}
          title={`${label} win / loss split`}
        />
        <ReportKpiGrid stats={data.stats} />
        {dayPoints.length > 1 && (
          <>
            <PnlColumnChart
              points={dayPoints}
              title={`${label} daily aggregate P&L`}
              caption="Green days vs red days across the month"
            />
            <WinRateBars points={dayPoints} title={`${label} daily win rate`} />
          </>
        )}
        <BrokerageSttRealityBox stats={data.stats} periodLabel={label} />
        {(data.stats.est_brokerage || data.stats.est_stt_taxes) && (
          <FrictionCompare
            netPnl={data.stats.net_pnl_total}
            brokerage={data.stats.est_brokerage ?? 0}
            taxes={data.stats.est_stt_taxes ?? 0}
            periodLabel={label}
          />
        )}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
        <h2 className="text-lg font-extrabold text-foreground">
          Day-by-Day Trading Sessions in {label}
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="py-2.5 pr-4">Trading Day</th>
                <th className="py-2.5 pr-4">Traders</th>
                <th className="py-2.5 pr-4">Win Rate</th>
                <th className="py-2.5 text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.days.map((d) => (
                <tr key={d.date} className="hover:bg-surface-alt/50">
                  <td className="py-3 pr-4 font-semibold">
                    <Link
                      href={`/indian-retail-traders/daily/${d.date}`}
                      className="text-brand hover:underline"
                    >
                      {formatDayLabel(d.date)}
                    </Link>
                  </td>
                  <td className="numeric py-3 pr-4 text-ink-soft">{d.trader_count}</td>
                  <td className="py-3 pr-4">
                    <span
                      className={`numeric inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        d.win_pct >= 50
                          ? "bg-profit-soft text-profit"
                          : "bg-loss-soft text-loss"
                      }`}
                    >
                      {d.win_pct}%
                    </span>
                  </td>
                  <td
                    className={`numeric py-3 text-right font-extrabold ${
                      d.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                    }`}
                  >
                    {formatSignedINR(d.net_pnl_total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <TopTradersSection traders={data.top_traders} heading={`Top Verified Traders in ${label}`} />
      <VerifyBrokerCtaBanner />
    </article>
  );
}
