import type { Metadata } from "next";
import Link from "next/link";

import {
  ReportKpiGrid,
  VerifyBrokerCtaBanner,
  formatDayLabel,
  formatMonthLabel,
} from "@/components/RetailTradersReportView";
import { formatSignedINR } from "@/lib/format";
import { fetchReportsOverview } from "@/lib/reportsApi";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Indian Retail Traders — How Much Retail Traders Lost or Gained (Daily, Monthly & Yearly)",
  description:
    "Live broker-verified data on how much Indian retail traders gained or lost today, this month, and this year across Upstox, Angel One, and Dhan.",
  keywords: [
    "Indian retail traders",
    "how much retail traders lost",
    "retail traders loss in India",
    "Indian retail traders profit and loss today",
    "SEBI retail traders data live",
  ],
  alternates: { canonical: "/indian-retail-traders" },
};

export default async function IndianRetailTradersHubPage() {
  const overview = await fetchReportsOverview();
  const daily = overview?.daily;
  const monthly = overview?.monthly;
  const yearly = overview?.yearly;
  const latestDay = overview?.latest_day;

  const faqs = [
    {
      q: "How much do Indian retail traders lose or gain each day?",
      a: daily && latestDay
        ? `On ${formatDayLabel(latestDay)}, ${daily.unique_traders} broker-verified Indian retail traders logged a combined net P&L of ${formatSignedINR(daily.net_pnl_total)}, with ${daily.win_pct}% finishing profitable.`
        : "Retail traders (NetPnL) aggregates live, 100% broker-verified daily outcomes from Upstox, Angel One, and Dhan.",
    },
    {
      q: "How is this Indian retail trader data verified?",
      a: "Manual P&L entry is completely disabled. Every figure on RetailTraders.in is fetched directly via read-only OAuth from supported Indian brokers (Upstox, Angel One, and Dhan).",
    },
    {
      q: "How often are daily, monthly, and yearly pages updated?",
      a: "New daily, monthly, and yearly reports populate automatically as traders sync their sessions each market day, with no manual intervention.",
    },
  ];

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Dataset",
                name: "Indian Retail Traders Broker-Verified P&L Dataset",
                description:
                  "Daily, monthly, and yearly aggregate verified trading outcomes of Indian retail traders.",
                url: "https://retailtraders.in/indian-retail-traders",
                creator: { "@type": "Organization", name: "Retail traders (NetPnL)" },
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

      {/* Featured-Snippet Answer Header */}
      <header className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-brand">
          Live &amp; Historical Transparency Report · India
        </p>
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground sm:text-3xl">
          Indian Retail Traders: How Much Did Retail Traders Gain or Lose?
        </h1>
        {daily && latestDay ? (
          <p className="text-sm leading-relaxed text-ink-soft sm:text-base">
            On <strong>{formatDayLabel(latestDay)}</strong>,{" "}
            <strong>{daily.unique_traders.toLocaleString("en-IN")} verified Indian retail traders</strong>{" "}
            logged a combined net P&amp;L of{" "}
            <strong className={daily.net_pnl_total >= 0 ? "text-profit" : "text-loss"}>
              {formatSignedINR(daily.net_pnl_total)}
            </strong>{" "}
            on RetailTraders.in. <strong>{daily.win_pct}%</strong> closed profitable while{" "}
            <strong>{Math.max(0, Math.round((100 - daily.win_pct) * 10) / 10)}%</strong> closed in loss.
          </p>
        ) : (
          <p className="text-sm text-ink-soft">
            Live broker-verified daily, monthly, and yearly performance archive of Indian retail traders.
          </p>
        )}

        <div className="flex flex-wrap gap-2 pt-2 text-xs font-semibold">
          {latestDay && (
            <Link
              href={`/indian-retail-traders/daily/${latestDay}`}
              className="rounded-full bg-brand px-4 py-1.5 text-white hover:opacity-90"
            >
              Latest Daily Report ({latestDay}) →
            </Link>
          )}
          {overview?.months?.[0] && (
            <Link
              href={`/indian-retail-traders/monthly/${overview.months[0]}`}
              className="rounded-full border border-line bg-surface-alt px-4 py-1.5 text-foreground hover:border-brand"
            >
              {formatMonthLabel(overview.months[0])} Report →
            </Link>
          )}
          {overview?.years?.[0] && (
            <Link
              href={`/indian-retail-traders/yearly/${overview.years[0]}`}
              className="rounded-full border border-line bg-surface-alt px-4 py-1.5 text-foreground hover:border-brand"
            >
              {overview.years[0]} Yearly Report →
            </Link>
          )}
        </div>
      </header>

      {/* Latest Day KPIs */}
      {daily && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-foreground">
            Latest Session ({latestDay ? formatDayLabel(latestDay) : "Today"})
          </h2>
          <ReportKpiGrid stats={daily} />
        </section>
      )}

      {/* Monthly & Yearly Summary Cards */}
      {(monthly || yearly) && (
        <section className="grid gap-4 md:grid-cols-2">
          {monthly && overview?.months?.[0] && (
            <Link
              href={`/indian-retail-traders/monthly/${overview.months[0]}`}
              className="rounded-2xl border border-line bg-surface p-5 shadow-xs hover:border-brand transition-colors"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-muted">
                Current Month ({formatMonthLabel(overview.months[0])})
              </p>
              <p
                className={`numeric mt-2 text-2xl font-extrabold ${
                  monthly.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                }`}
              >
                {formatSignedINR(monthly.net_pnl_total)}
              </p>
              <p className="mt-1 text-xs text-ink-soft">
                {monthly.sessions_count.toLocaleString("en-IN")} verified sessions ·{" "}
                {monthly.win_pct}% profitable · View day-by-day breakdown →
              </p>
            </Link>
          )}

          {yearly && overview?.years?.[0] && (
            <Link
              href={`/indian-retail-traders/yearly/${overview.years[0]}`}
              className="rounded-2xl border border-line bg-surface p-5 shadow-xs hover:border-brand transition-colors"
            >
              <p className="text-xs font-bold uppercase tracking-wider text-muted">
                {overview.years[0]} Year-to-Date
              </p>
              <p
                className={`numeric mt-2 text-2xl font-extrabold ${
                  yearly.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                }`}
              >
                {formatSignedINR(yearly.net_pnl_total)}
              </p>
              <p className="mt-1 text-xs text-ink-soft">
                {yearly.sessions_count.toLocaleString("en-IN")} verified sessions ·{" "}
                {yearly.win_pct}% profitable · View month-by-month report →
              </p>
            </Link>
          )}
        </section>
      )}

      {/* Recent 30 Trading Days Table */}
      {overview && overview.recent_days.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
          <h2 className="text-lg font-bold text-foreground">
            Recent Trading Sessions (Daily Archive)
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase text-muted">
                <tr>
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Traders</th>
                  <th className="py-2 pr-4">Win Rate</th>
                  <th className="py-2 text-right">Net P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {overview.recent_days.map((d) => (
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
      )}

      {/* Monthly & Yearly Links */}
      {overview && (overview.months.length > 0 || overview.years.length > 0) && (
        <section className="grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <h2 className="text-base font-bold text-foreground">Monthly Reports</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {overview.months.map((m) => (
                <Link
                  key={m}
                  href={`/indian-retail-traders/monthly/${m}`}
                  className="rounded-lg border border-line bg-surface-alt px-3 py-1.5 text-xs font-semibold text-foreground hover:border-brand"
                >
                  {formatMonthLabel(m)}
                </Link>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <h2 className="text-base font-bold text-foreground">Yearly Reports</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {overview.years.map((y) => (
                <Link
                  key={y}
                  href={`/indian-retail-traders/yearly/${y}`}
                  className="rounded-lg border border-line bg-surface-alt px-3 py-1.5 text-xs font-semibold text-foreground hover:border-brand"
                >
                  {y} Annual Report
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <VerifyBrokerCtaBanner />

      {/* FAQ Section */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs space-y-4">
        <h2 className="text-lg font-bold text-foreground">Frequently Asked Questions</h2>
        <div className="space-y-3">
          {faqs.map((f) => (
            <div key={f.q} className="border-b border-line/60 pb-3 last:border-b-0 last:pb-0">
              <h3 className="text-sm font-bold text-foreground">{f.q}</h3>
              <p className="mt-1 text-sm text-ink-soft">{f.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
