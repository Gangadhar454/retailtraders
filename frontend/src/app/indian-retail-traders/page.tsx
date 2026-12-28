import type { Metadata } from "next";
import Link from "next/link";

import {
  BrokerageSttRealityBox,
  EditorialTakeaway,
  ReportKpiGrid,
  ReportSentimentBar,
  SampleCoverageNote,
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
import { fetchReportsIndex, fetchReportsOverview } from "@/lib/reportsApi";
import { pageMetadata } from "@/lib/seo";

export const revalidate = 60;

export const metadata: Metadata = pageMetadata({
  title: "Indian Retail Traders — How Much Retail Traders Lost or Gained (Daily, Monthly & Yearly)",
  description:
    "Live broker-verified data on how much Indian retail traders gained or lost today, this month, and this year across Upstox, Angel One, and Dhan.",
  path: "/indian-retail-traders",
  keywords: [
    "Indian retail traders",
    "how much retail traders lost",
    "retail traders loss in India",
    "Indian retail traders profit and loss today",
    "SEBI retail traders data live",
  ],
});

export default async function IndianRetailTradersHubPage() {
  const [overview, indexData] = await Promise.all([
    fetchReportsOverview(),
    fetchReportsIndex(),
  ]);
  const daily = overview?.daily;
  const monthly = overview?.monthly;
  const yearly = overview?.yearly;
  const latestDay = overview?.latest_day;
  const trendDays = [...(overview?.recent_days ?? [])].reverse();
  const trendPoints = trendDays.map((d) => ({
    key: d.date,
    label: d.date.slice(5),
    value: d.net_pnl_total,
    href: `/indian-retail-traders/daily/${d.date}`,
    secondary: d.win_pct,
  }));

  const faqs = [
    {
      q: "How much do Indian retail traders lose or gain each day?",
      a:
        daily && latestDay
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
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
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

      {/* Editorial Article Hero */}
      <header className="space-y-4 border-b border-line pb-7">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <span className="rounded-full bg-brand-soft px-3 py-1 uppercase tracking-wider text-brand">
            India Market Pulse · Live Research
          </span>
          <span className="text-muted">Updated daily · 100% Broker-Synced</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-foreground sm:text-4xl sm:leading-[1.15]">
          Indian Retail Traders: How Much Did Retail Traders Gain or Lose?
        </h1>

        <p className="text-[16px] leading-7 text-ink-soft">
          While annual regulatory studies look backward once a year,{" "}
          <strong className="text-foreground">RetailTraders.in</strong> tracks real,
          unedited broker outcomes from Indian retail traders every single trading day —
          synced directly via read-only OAuth from Upstox, Angel One, and Dhan.
        </p>

        {daily && latestDay && (
          <EditorialTakeaway label={`Latest Session Summary · ${formatDayLabel(latestDay)}`}>
            On <strong>{formatDayLabel(latestDay)}</strong>,{" "}
            <strong>{daily.unique_traders.toLocaleString("en-IN")} verified Indian retail traders</strong>{" "}
            recorded a combined net P&amp;L of{" "}
            <strong className={daily.net_pnl_total >= 0 ? "text-profit" : "text-loss"}>
              {formatSignedINR(daily.net_pnl_total)}
            </strong>
            . Exactly <strong>{daily.win_pct}%</strong> closed in profit while{" "}
            <strong>{Math.max(0, Math.round((100 - daily.win_pct) * 10) / 10)}%</strong>{" "}
            closed in loss, averaging{" "}
            <strong className="text-foreground">{formatSignedINR(daily.average_pnl)}</strong> per
            session.
          </EditorialTakeaway>
        )}
        <SampleCoverageNote traders={daily?.unique_traders} />

        <div className="flex flex-wrap gap-2 pt-1 text-xs font-semibold">
          {latestDay && (
            <Link
              href={`/indian-retail-traders/daily/${latestDay}`}
              className="rounded-full bg-brand px-4 py-2 text-white hover:opacity-90"
            >
              Read Daily Report ({latestDay}) →
            </Link>
          )}
          {overview?.months?.[0] && (
            <Link
              href={`/indian-retail-traders/monthly/${overview.months[0]}`}
              className="rounded-full border border-line bg-surface px-4 py-2 text-foreground hover:border-brand"
            >
              {formatMonthLabel(overview.months[0])} Report →
            </Link>
          )}
          {overview?.years?.[0] && (
            <Link
              href={`/indian-retail-traders/yearly/${overview.years[0]}`}
              className="rounded-full border border-line bg-surface px-4 py-2 text-foreground hover:border-brand"
            >
              {overview.years[0]} Yearly Report →
            </Link>
          )}
        </div>
      </header>

      {/* Latest Session Breakdown */}
      {daily && (
        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xl font-extrabold text-foreground">
              Latest Market Session Snapshot
            </h2>
            {latestDay && (
              <span className="text-xs font-semibold text-muted">
                {formatDayLabel(latestDay)}
              </span>
            )}
          </div>
          <ReportSentimentBar stats={daily} />
          <OutcomeDonut
            profitable={daily.profitable_count}
            losing={daily.losing_count}
            winPct={daily.win_pct}
            title="Latest session win / loss split"
          />
          <ReportKpiGrid stats={daily} />
          {trendPoints.length > 1 && (
            <>
              <PnlColumnChart
                points={trendPoints}
                title="Last 30 sessions: aggregate net P&L"
                caption="Each bar is one verified market day"
              />
              <WinRateBars points={trendPoints} title="Last 30 sessions: win rate" />
            </>
          )}
          <BrokerageSttRealityBox stats={daily} periodLabel={latestDay ? formatDayLabel(latestDay) : "Latest Session"} />
          {(daily.est_brokerage || daily.est_stt_taxes) && (
            <FrictionCompare
              netPnl={daily.net_pnl_total}
              brokerage={daily.est_brokerage ?? 0}
              taxes={daily.est_stt_taxes ?? 0}
              periodLabel={latestDay ? formatDayLabel(latestDay) : "Latest Session"}
            />
          )}
        </section>
      )}

      {/* Monthly & Yearly Highlights */}
      {(monthly || yearly) && (
        <section className="space-y-4">
          <h2 className="text-xl font-extrabold text-foreground">
            Bigger Picture: Monthly &amp; Yearly Trends
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {monthly && overview?.months?.[0] && (
              <Link
                href={`/indian-retail-traders/monthly/${overview.months[0]}`}
                className="group rounded-2xl border border-line bg-surface p-5 shadow-xs hover:border-brand transition-colors"
              >
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  Monthly Report · {formatMonthLabel(overview.months[0])}
                </p>
                <p
                  className={`numeric mt-2 text-3xl font-extrabold ${
                    monthly.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                  }`}
                >
                  {formatSignedINR(monthly.net_pnl_total)}
                </p>
                <p className="mt-2 text-xs leading-5 text-ink-soft">
                  {monthly.sessions_count.toLocaleString("en-IN")} verified sessions ·{" "}
                  {monthly.win_pct}% profitable
                </p>
                <span className="mt-3 inline-block text-xs font-bold text-brand group-hover:underline">
                  Read day-by-day breakdown →
                </span>
              </Link>
            )}

            {yearly && overview?.years?.[0] && (
              <Link
                href={`/indian-retail-traders/yearly/${overview.years[0]}`}
                className="group rounded-2xl border border-line bg-surface p-5 shadow-xs hover:border-brand transition-colors"
              >
                <p className="text-xs font-bold uppercase tracking-wider text-muted">
                  Annual Report · {overview.years[0]} YTD
                </p>
                <p
                  className={`numeric mt-2 text-3xl font-extrabold ${
                    yearly.net_pnl_total >= 0 ? "text-profit" : "text-loss"
                  }`}
                >
                  {formatSignedINR(yearly.net_pnl_total)}
                </p>
                <p className="mt-2 text-xs leading-5 text-ink-soft">
                  {yearly.sessions_count.toLocaleString("en-IN")} verified sessions ·{" "}
                  {yearly.win_pct}% profitable
                </p>
                <span className="mt-3 inline-block text-xs font-bold text-brand group-hover:underline">
                  Read month-by-month report →
                </span>
              </Link>
            )}
          </div>
        </section>
      )}

      {/* Recent 30 Trading Days Table */}
      {overview && overview.recent_days.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
          <h2 className="text-lg font-extrabold text-foreground">
            Day-by-Day Trading Ledger (Last 30 Sessions)
          </h2>
          <p className="mt-1 text-xs text-muted">
            Click any session date to read the full breakdown and top verified traders of that day.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="py-2.5 pr-4">Session Date</th>
                  <th className="py-2.5 pr-4">Traders</th>
                  <th className="py-2.5 pr-4">Win Rate</th>
                  <th className="py-2.5 text-right">Aggregate P&amp;L</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {overview.recent_days.map((d) => (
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
      )}

      {/* Monthly & Yearly Archives */}
      {overview && (overview.months.length > 0 || overview.years.length > 0) && (
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
            <h2 className="text-base font-extrabold text-foreground">Monthly Archives</h2>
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
            <h2 className="text-base font-extrabold text-foreground">Yearly Archives</h2>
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

      {/* All Daily Session Reports (Internal Crawl Discovery for Googlebot) */}
      {indexData && indexData.dates.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-foreground">
              All Daily Session Reports ({indexData.dates.length})
            </h2>
            <span className="text-xs text-muted">
              Direct verified session archives
            </span>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {indexData.dates.map((d) => (
              <Link
                key={d}
                href={`/indian-retail-traders/daily/${d}`}
                className="rounded-md border border-line bg-surface-alt px-2.5 py-1 text-[11.5px] font-medium text-ink-soft hover:border-brand hover:text-foreground"
              >
                {d}
              </Link>
            ))}
          </div>
        </section>
      )}

      <VerifyBrokerCtaBanner />

      {/* Editorial FAQ */}
      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-4">
        <h2 className="text-lg font-extrabold text-foreground">
          Methodology &amp; Frequently Asked Questions
        </h2>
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
