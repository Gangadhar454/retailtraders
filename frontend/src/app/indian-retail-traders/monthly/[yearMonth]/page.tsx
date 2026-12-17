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
import { fetchMonthlyReport } from "@/lib/reportsApi";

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
  return {
    title: `Indian Retail Traders P&L — ${label} Report (${pnlStr})`,
    description: `${label} report: ${data.stats.sessions_count} broker-verified sessions across ${data.stats.unique_traders} Indian retail traders with ${pnlStr} aggregate P&L (${data.stats.win_pct}% profitable).`,
    alternates: { canonical: `/indian-retail-traders/monthly/${data.month}` },
  };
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

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-6">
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

      <header className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-3">
        <h1 className="text-2xl font-extrabold text-foreground sm:text-3xl">
          Indian Retail Traders P&amp;L Report — {label}
        </h1>
        <p className="text-sm leading-relaxed text-ink-soft sm:text-base">
          In <strong>{label}</strong>,{" "}
          <strong>{data.stats.unique_traders.toLocaleString("en-IN")} broker-verified Indian retail traders</strong>{" "}
          logged <strong>{data.stats.sessions_count.toLocaleString("en-IN")} sessions</strong> with a
          combined net P&amp;L of{" "}
          <strong className={data.stats.net_pnl_total >= 0 ? "text-profit" : "text-loss"}>
            {formatSignedINR(data.stats.net_pnl_total)}
          </strong>{" "}
          ({data.green_days} green days vs {data.red_days} red days; {data.stats.win_pct}% session win rate).
        </p>
      </header>

      <ReportKpiGrid stats={data.stats} />

      <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
        <h2 className="text-lg font-bold text-foreground">
          Day-by-Day Sessions in {label}
        </h2>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase text-muted">
              <tr>
                <th className="py-2 pr-4">Trading Day</th>
                <th className="py-2 pr-4">Traders</th>
                <th className="py-2 pr-4">Win Rate</th>
                <th className="py-2 text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.days.map((d) => (
                <tr key={d.date} className="hover:bg-surface-alt/50">
                  <td className="py-2.5 pr-4 font-semibold">
                    <Link
                      href={`/indian-retail-traders/daily/${d.date}`}
                      className="text-brand hover:underline"
                    >
                      {formatDayLabel(d.date)}
                    </Link>
                  </td>
                  <td className="numeric py-2.5 pr-4 text-ink-soft">{d.trader_count}</td>
                  <td className="numeric py-2.5 pr-4 text-ink-soft">{d.win_pct}%</td>
                  <td
                    className={`numeric py-2.5 text-right font-bold ${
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
    </div>
  );
}
