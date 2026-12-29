import Link from "next/link";

import { TraderTag } from "@/components/TraderTag";
import { avatarInk, avatarTint, formatINR, formatSignedINR, initials } from "@/lib/format";
import type { ReportStats, ReportTraderRow } from "@/lib/reportsApi";

export function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function formatDayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    weekday: "short",
    timeZone: "UTC",
  });
}

export function SampleCoverageNote({ traders }: { traders?: number | null }) {
  return (
    <p className="text-xs leading-5 text-muted">
      Figures cover{" "}
      {traders ? `${traders.toLocaleString("en-IN")} ` : ""}
      broker-verified traders who published on RetailTraders.in. They describe this
      verified sample, not every retail trader in India.
    </p>
  );
}

export function EditorialTakeaway({
  label = "Key Takeaway",
  children,
}: {
  label?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-r-xl border-l-4 border-brand bg-brand-soft/45 px-5 py-4 text-[15.5px] leading-7 text-foreground">
      <p className="mb-1 text-[11px] font-extrabold uppercase tracking-wider text-brand">
        {label}
      </p>
      <div className="text-ink-soft">{children}</div>
    </div>
  );
}

export function ReportSentimentBar({ stats }: { stats: ReportStats }) {
  const winPct = Math.min(100, Math.max(0, stats.win_pct));
  const lossPct = Math.max(0, Math.round((100 - winPct) * 10) / 10);

  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <span className="inline-flex items-center gap-1.5 text-profit">
          <span className="h-2.5 w-2.5 rounded-full bg-profit" />
          {winPct}% Profitable ({stats.profitable_count.toLocaleString("en-IN")} sessions)
        </span>
        <span className="inline-flex items-center gap-1.5 text-loss">
          {lossPct}% In Loss ({stats.losing_count.toLocaleString("en-IN")} sessions)
          <span className="h-2.5 w-2.5 rounded-full bg-loss" />
        </span>
      </div>

      <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-loss-soft">
        <div
          className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all"
          style={{ width: `${winPct}%` }}
        />
      </div>

      <p className="text-xs text-muted">
        Based on {stats.sessions_count.toLocaleString("en-IN")} broker-verified sessions across{" "}
        {stats.unique_traders.toLocaleString("en-IN")} active Indian retail traders.
      </p>
    </div>
  );
}

export function ReportKpiGrid({ stats }: { stats: ReportStats }) {
  const isProfit = stats.net_pnl_total >= 0;

  return (
    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
          Aggregate Net P&amp;L
        </p>
        <p
          className={`numeric mt-1.5 text-2xl font-extrabold tracking-tight ${
            isProfit ? "text-profit" : "text-loss"
          }`}
        >
          {formatSignedINR(stats.net_pnl_total)}
        </p>
        <p className="mt-1.5 text-xs text-muted">
          Avg session: <span className="font-semibold text-foreground">{formatSignedINR(stats.average_pnl)}</span>
        </p>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
          Active Traders
        </p>
        <p className="numeric mt-1.5 text-2xl font-extrabold tracking-tight text-foreground">
          {stats.unique_traders.toLocaleString("en-IN")}
        </p>
        <p className="mt-1.5 text-xs text-muted">
          {stats.sessions_count.toLocaleString("en-IN")} verified sessions
        </p>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
          Top Session Gain
        </p>
        <p className="numeric mt-1.5 text-2xl font-extrabold tracking-tight text-profit">
          {formatSignedINR(stats.biggest_gain)}
        </p>
        <p className="mt-1.5 text-xs text-muted">Highest verified single day</p>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
          Largest Drawdown
        </p>
        <p className="numeric mt-1.5 text-2xl font-extrabold tracking-tight text-loss">
          {formatSignedINR(stats.biggest_loss)}
        </p>
        <p className="mt-1.5 text-xs text-muted">Honest, unedited broker data</p>
      </div>
    </div>
  );
}

export function TopTradersSection({
  traders,
  heading,
}: {
  traders: ReportTraderRow[];
  heading: string;
}) {
  if (traders.length === 0) return null;

  return (
    <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-foreground">{heading}</h2>
          <p className="mt-0.5 text-xs text-muted">
            Ranked by cumulative broker-verified net P&amp;L
          </p>
        </div>
        <Link
          href="/leaderboard"
          className="rounded-full border border-line bg-surface-alt px-3.5 py-1.5 text-xs font-semibold text-brand hover:border-brand"
        >
          View Full Leaderboard →
        </Link>
      </div>

      <div className="mt-2 divide-y divide-line">
        {traders.map((t, idx) => (
          <Link
            key={t.username}
            href={`/u/${t.username}`}
            className="flex items-center justify-between gap-3 py-3.5 px-2.5 rounded-xl hover:bg-surface-alt/70 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span
                className={`numeric grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-extrabold ${
                  idx < 3
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                    : "bg-surface-alt text-muted"
                }`}
              >
                {idx + 1}
              </span>
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-xs font-bold"
                style={{
                  background: avatarTint(t.username),
                  color: avatarInk(t.username),
                }}
              >
                {initials(t.display_name)}
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="truncate text-sm font-bold text-foreground">{t.display_name}</p>
                  <TraderTag tag={t.trader_tag} size="xs" />
                </div>
                <p className="truncate font-mono text-xs text-muted">
                  @{t.username} · {t.sessions} {t.sessions === 1 ? "session" : "sessions"}
                  {t.broker_source ? ` · ${t.broker_source}` : ""}
                </p>
              </div>
            </div>
            <span
              className={`numeric shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${
                t.net_pnl >= 0
                  ? "bg-profit-soft text-profit"
                  : "bg-loss-soft text-loss"
              }`}
            >
              {formatSignedINR(t.net_pnl)}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function BrokerageSttRealityBox({
  stats,
  periodLabel,
}: {
  stats: ReportStats;
  periodLabel: string;
}) {
  const trades = stats.total_trades ?? 0;
  if (trades <= 0) return null;
  const estBrokerage = stats.est_brokerage ?? trades * 40;
  const estSttTaxes = stats.est_stt_taxes ?? trades * 35;
  const totalFriction = estBrokerage + estSttTaxes;

  return (
    <section className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-6 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300">
          🔥 The Hidden Bill · {periodLabel}
        </span>
        <Link
          href="/indian-retail-traders/stt-brokerage-tax-impact"
          className="text-xs font-bold text-brand hover:underline"
        >
          Read Full STT, Brokerage &amp; Tax Breakdown →
        </Link>
      </div>

      <h2 className="text-lg font-extrabold text-foreground">
        Before P&amp;L: Traders Paid an Estimated{" "}
        <span className="text-loss">{formatINR(totalFriction)}</span> in Brokerage &amp; STT
      </h2>

      <p className="text-sm leading-6 text-ink-soft">
        Win or lose, the exchange and taxman always get paid first. Across{" "}
        <strong className="text-foreground">{trades.toLocaleString("en-IN")} completed trades</strong>{" "}
        in {periodLabel}, Indian retail traders racked up an estimated{" "}
        <strong className="text-foreground">{formatINR(estBrokerage)}</strong> in flat discount
        brokerage and{" "}
        <strong className="text-foreground">{formatINR(estSttTaxes)}</strong> in STT, exchange
        transaction fees, SEBI charges, stamp duty &amp; 18% GST —{" "}
        <em>before counting a single rupee of profit or loss</em>.
      </p>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Completed Trades
          </p>
          <p className="numeric mt-1 text-lg font-extrabold text-foreground">
            {trades.toLocaleString("en-IN")}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Est. Discount Brokerage
          </p>
          <p className="numeric mt-1 text-lg font-extrabold text-amber-600 dark:text-amber-300">
            {formatINR(estBrokerage)}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-3.5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted">
            Est. STT, Exchange &amp; GST
          </p>
          <p className="numeric mt-1 text-lg font-extrabold text-loss">
            {formatINR(estSttTaxes)}
          </p>
        </div>
      </div>

      <p className="text-[11px] text-muted">
        *Benchmark estimate based on standard ₹20/order (₹40 round-trip) discount brokerage plus
        average ₹35 STT/exchange/SEBI/stamp/GST charges per completed trade.
      </p>
    </section>
  );
}

export function VerifyBrokerCtaBanner() {
  return (
    <section className="rounded-2xl bg-gradient-to-br from-[#0B1F44] via-[#122D61] to-[#163D7A] p-6 sm:p-8 text-white shadow-lg">
      <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
        100% Read-Only OAuth · Zero Manual Entry
      </p>
      <h2 className="mt-2 text-xl font-extrabold sm:text-2xl">
        Add Your Own Verified Session to Tomorrow&apos;s Report
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-100/90">
        No screenshots or manual typing. Connect your Upstox, Angel One, or Dhan account in one
        click to publish tamper-proof verified outcomes and track your 3D equity curve.
      </p>
      <div className="mt-5 flex flex-wrap gap-2.5 text-xs font-bold">
        <Link
          href="/upstox-verified-pnl"
          className="rounded-xl bg-[#1D63ED] px-4 py-2.5 text-white shadow-sm hover:bg-[#154EC4]"
        >
          Connect Upstox →
        </Link>
        <Link
          href="/angel-one-verified-pnl"
          className="rounded-xl bg-white/15 px-4 py-2.5 text-white hover:bg-white/25"
        >
          Connect Angel One →
        </Link>
        <Link
          href="/dhan-verified-pnl"
          className="rounded-xl bg-white/15 px-4 py-2.5 text-white hover:bg-white/25"
        >
          Connect Dhan →
        </Link>
        <Link
          href="/sensibull-verified-pnl-alternative"
          className="rounded-xl border border-white/25 px-4 py-2.5 text-blue-100 hover:bg-white/10"
        >
          Why RetailTraders.in?
        </Link>
      </div>
    </section>
  );
}
