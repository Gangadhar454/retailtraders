import Link from "next/link";

import { formatSignedINR } from "@/lib/format";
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

export function ReportKpiGrid({ stats }: { stats: ReportStats }) {
  const isProfit = stats.net_pnl_total >= 0;
  const lossPct = Math.max(0, Math.round((100 - stats.win_pct) * 10) / 10);

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="rounded-xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-xs font-semibold text-muted">Aggregate Net P&amp;L</p>
        <p
          className={`numeric mt-1 text-2xl font-extrabold ${
            isProfit ? "text-profit" : "text-loss"
          }`}
        >
          {formatSignedINR(stats.net_pnl_total)}
        </p>
        <p className="mt-1 text-[11px] text-muted">
          Avg per session: {formatSignedINR(stats.average_pnl)}
        </p>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-xs font-semibold text-muted">Win vs Loss Ratio</p>
        <p className="numeric mt-1 text-2xl font-extrabold text-foreground">
          {stats.win_pct}% <span className="text-sm font-semibold text-profit">Green</span>
        </p>
        <p className="mt-1 text-[11px] text-muted">
          {lossPct}% closed in loss ({stats.losing_count} of {stats.sessions_count})
        </p>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-xs font-semibold text-muted">Verified Sessions</p>
        <p className="numeric mt-1 text-2xl font-extrabold text-foreground">
          {stats.sessions_count.toLocaleString("en-IN")}
        </p>
        <p className="mt-1 text-[11px] text-muted">
          Across {stats.unique_traders.toLocaleString("en-IN")} active traders
        </p>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-xs">
        <p className="text-xs font-semibold text-muted">Session Extremes</p>
        <p className="numeric mt-1 text-sm font-bold text-profit">
          Best: {formatSignedINR(stats.biggest_gain)}
        </p>
        <p className="numeric mt-0.5 text-sm font-bold text-loss">
          Worst: {formatSignedINR(stats.biggest_loss)}
        </p>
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
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-foreground">{heading}</h2>
        <Link href="/leaderboard" className="text-xs font-semibold text-brand hover:underline">
          Full Leaderboard →
        </Link>
      </div>
      <div className="mt-4 divide-y divide-line">
        {traders.map((t, idx) => (
          <Link
            key={t.username}
            href={`/u/${t.username}`}
            className="flex items-center justify-between gap-3 py-3 hover:bg-surface-alt/60 px-2 rounded-lg transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="numeric w-6 text-xs font-bold text-muted">#{idx + 1}</span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-foreground">{t.display_name}</p>
                <p className="truncate font-mono text-xs text-muted">
                  @{t.username} · {t.sessions} {t.sessions === 1 ? "session" : "sessions"}
                  {t.broker_source ? ` · ${t.broker_source}` : ""}
                </p>
              </div>
            </div>
            <span
              className={`numeric shrink-0 text-sm font-extrabold ${
                t.net_pnl >= 0 ? "text-profit" : "text-loss"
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

export function VerifyBrokerCtaBanner() {
  return (
    <section className="rounded-2xl bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] p-6 text-white shadow-md">
      <h2 className="text-xl font-extrabold">
        Verify Your Own Indian Retail Trading P&amp;L (Free &amp; Read-Only)
      </h2>
      <p className="mt-1.5 max-w-2xl text-sm text-blue-100/90">
        Manual screenshots are retired. Connect your Upstox, Angel One, or Dhan account in one
        click to publish 100% broker-verified daily P&amp;L and join transparent trader communities.
      </p>
      <div className="mt-4 flex flex-wrap gap-2.5 text-xs font-bold">
        <Link
          href="/verify/upstox"
          className="rounded-xl bg-[#1D63ED] px-4 py-2.5 text-white hover:bg-[#154EC4]"
        >
          Upstox Verified P&amp;L →
        </Link>
        <Link
          href="/verify/angel-one"
          className="rounded-xl bg-white/15 px-4 py-2.5 text-white hover:bg-white/25"
        >
          Angel One Verified P&amp;L →
        </Link>
        <Link
          href="/verify/dhan"
          className="rounded-xl bg-white/15 px-4 py-2.5 text-white hover:bg-white/25"
        >
          Dhan Verified P&amp;L →
        </Link>
        <Link
          href="/compare/sensibull-verified-pnl-alternative"
          className="rounded-xl border border-white/25 px-4 py-2.5 text-blue-100 hover:bg-white/10"
        >
          Sensibull Alternative
        </Link>
      </div>
    </section>
  );
}
