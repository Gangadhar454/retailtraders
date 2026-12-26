import Link from "next/link";

import { formatSignedCompact, formatSignedINR } from "@/lib/format";

export interface ChartPoint {
  key: string;
  label: string;
  value: number;
  href?: string;
  secondary?: number;
}

function chartMax(values: number[]): number {
  const peak = Math.max(...values.map((v) => Math.abs(v)), 1);
  return peak * 1.08;
}

function AxisLabels({ points }: { points: ChartPoint[] }) {
  if (points.length <= 8) {
    return (
      <div className="mt-2 flex gap-px sm:gap-0.5">
        {points.map((point) => (
          <div
            key={`${point.key}-label`}
            className="min-w-0 flex-1 truncate text-center text-[10px] font-medium text-muted"
          >
            {point.label}
          </div>
        ))}
      </div>
    );
  }

  const mid = points[Math.floor((points.length - 1) / 2)];
  return (
    <div className="mt-2 flex justify-between text-[10px] font-medium text-muted">
      <span>{points[0].label}</span>
      <span>{mid.label}</span>
      <span>{points[points.length - 1].label}</span>
    </div>
  );
}

export function OutcomeDonut({
  profitable,
  losing,
  winPct,
  title = "Session outcomes",
}: {
  profitable: number;
  losing: number;
  winPct: number;
  title?: string;
}) {
  const total = Math.max(profitable + losing, 1);
  const profitShare = profitable / total;
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const profitLen = profitShare * circumference;
  const lossLen = circumference - profitLen;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <h2 className="text-lg font-extrabold text-foreground">{title}</h2>
      <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row sm:items-center">
        <svg
          viewBox="0 0 140 140"
          className="h-40 w-40 shrink-0"
          role="img"
          aria-label={`${winPct}% of sessions closed profitable`}
        >
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-loss-soft"
            strokeWidth="16"
          />
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-profit"
            strokeWidth="16"
            strokeDasharray={`${profitLen} ${circumference}`}
            strokeLinecap="butt"
            transform="rotate(-90 70 70)"
          />
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="currentColor"
            className="text-loss"
            strokeWidth="16"
            strokeDasharray={`${lossLen} ${circumference}`}
            strokeDashoffset={-profitLen}
            transform="rotate(-90 70 70)"
          />
          <text
            x="70"
            y="66"
            textAnchor="middle"
            className="fill-foreground"
            fontSize="22"
            fontWeight="800"
          >
            {winPct}%
          </text>
          <text
            x="70"
            y="84"
            textAnchor="middle"
            className="fill-muted"
            fontSize="10"
            fontWeight="700"
          >
            profitable
          </text>
        </svg>

        <div className="grid w-full gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-profit-soft/50 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-profit">
              Closed in profit
            </p>
            <p className="numeric mt-1 text-2xl font-extrabold text-profit">
              {profitable.toLocaleString("en-IN")}
            </p>
          </div>
          <div className="rounded-xl border border-line bg-loss-soft/60 p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-loss">
              Closed in loss
            </p>
            <p className="numeric mt-1 text-2xl font-extrabold text-loss">
              {losing.toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function PnlColumnChart({
  points,
  title,
  caption,
}: {
  points: ChartPoint[];
  title: string;
  caption?: string;
}) {
  if (points.length === 0) return null;

  const values = points.map((p) => p.value);
  const dataMax = Math.max(...values, 0);
  const dataMin = Math.min(...values, 0);
  const span = Math.max(dataMax - dataMin, 1);
  const profitShare = dataMax / span;
  const lossShare = Math.abs(dataMin) / span;
  const mixed = dataMax > 0 && dataMin < 0;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-lg font-extrabold text-foreground">{title}</h2>
        {caption && <p className="text-xs text-muted">{caption}</p>}
      </div>
      <div className="mt-4 flex items-stretch gap-2">
        <div className="relative h-52 w-14 shrink-0 text-right text-[10px] font-semibold text-muted">
          <span className="absolute right-0 top-0">
            {dataMax > 0 ? formatSignedCompact(dataMax) : "₹0"}
          </span>
          {mixed && (
            <span
              className="absolute right-0 -translate-y-1/2"
              style={{ top: `${profitShare * 100}%` }}
            >
              ₹0
            </span>
          )}
          <span className="absolute right-0 bottom-0">
            {dataMin < 0 ? formatSignedCompact(dataMin) : "₹0"}
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div
            className="flex h-52 items-stretch gap-px sm:gap-0.5"
            role="group"
            aria-label={title}
          >
            {points.map((point) => {
              const positive = point.value >= 0;
              const mag = positive
                ? Math.max(2, dataMax > 0 ? (point.value / dataMax) * 100 : 2)
                : Math.max(2, dataMin < 0 ? (Math.abs(point.value) / Math.abs(dataMin)) * 100 : 2);
              const bar = (
                <div className="flex h-full w-full flex-col">
                  <div
                    className="flex items-end justify-center"
                    style={{ flexGrow: profitShare || 0.001, flexBasis: 0 }}
                  >
                    {positive && (
                      <div
                        className="w-[70%] max-w-12 rounded-t-sm bg-profit"
                        style={{ height: `${mag}%` }}
                        title={`${point.label}: ${formatSignedINR(point.value)}`}
                      />
                    )}
                  </div>
                  <div className="h-px shrink-0 bg-line-strong" />
                  <div
                    className="flex items-start justify-center"
                    style={{ flexGrow: lossShare || 0.001, flexBasis: 0 }}
                  >
                    {!positive && (
                      <div
                        className="w-[70%] max-w-12 rounded-b-sm bg-loss"
                        style={{ height: `${mag}%` }}
                        title={`${point.label}: ${formatSignedINR(point.value)}`}
                      />
                    )}
                  </div>
                </div>
              );

              return point.href ? (
                <Link
                  key={point.key}
                  href={point.href}
                  className="min-w-0 flex-1 rounded-sm hover:bg-surface-sunken"
                  aria-label={`${point.label}: ${formatSignedINR(point.value)}`}
                >
                  {bar}
                </Link>
              ) : (
                <div key={point.key} className="min-w-0 flex-1">
                  {bar}
                </div>
              );
            })}
          </div>
          <AxisLabels points={points} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-[11px] font-semibold text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-profit" />
          Net profit session
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-loss" />
          Net loss session
        </span>
      </div>
    </section>
  );
}

export function WinRateBars({
  points,
  title,
}: {
  points: ChartPoint[];
  title: string;
}) {
  if (points.length === 0) return null;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <h2 className="text-lg font-extrabold text-foreground">{title}</h2>
      <div className="mt-4 flex items-stretch gap-2">
        <div className="relative h-40 w-8 shrink-0 text-right text-[10px] font-semibold text-muted">
          <span className="absolute right-0 top-0">100%</span>
          <span className="absolute right-0 top-1/2 -translate-y-1/2">50%</span>
          <span className="absolute right-0 bottom-0">0%</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-40" role="img" aria-label={title}>
            <div className="absolute inset-x-0 top-0 border-t border-dashed border-line" />
            <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-line" />
            <div className="absolute inset-x-0 bottom-0 border-t border-line" />
            <div className="absolute inset-0 flex items-end gap-px sm:gap-0.5">
              {points.map((point) => {
                const value = Math.max(0, Math.min(100, point.secondary ?? point.value));
                return (
                  <div key={point.key} className="flex h-full min-w-0 flex-1 items-end justify-center">
                    <div
                      className={`w-[70%] max-w-12 rounded-t-sm ${value >= 50 ? "bg-profit" : "bg-brand"}`}
                      style={{ height: `${Math.max(value, 2)}%` }}
                      title={`${point.label}: ${value}% profitable`}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          <AxisLabels points={points} />
        </div>
      </div>
    </section>
  );
}

export function FrictionCompare({
  netPnl,
  brokerage,
  taxes,
  periodLabel,
}: {
  netPnl: number;
  brokerage: number;
  taxes: number;
  periodLabel: string;
}) {
  const friction = brokerage + taxes;
  const max = chartMax([Math.abs(netPnl), brokerage, taxes, friction]);
  const rows = [
    { label: "Aggregate net P&L", value: netPnl, tone: netPnl >= 0 ? "profit" : "loss" },
    { label: "Estimated brokerage", value: brokerage, tone: "amber" },
    { label: "Estimated STT, exchange & GST", value: taxes, tone: "loss" },
    { label: "Combined trading friction", value: friction, tone: "amber" },
  ] as const;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs">
      <h2 className="text-lg font-extrabold text-foreground">
        P&amp;L vs trading friction · {periodLabel}
      </h2>
      <p className="mt-1 text-xs text-muted">
        Charges are estimated from completed trades. Net P&amp;L is broker-verified.
      </p>
      <div className="mt-4 space-y-3">
        {rows.map((row) => {
          const widthPct = Math.max(4, (Math.abs(row.value) / max) * 100);
          const barClass =
            row.tone === "profit"
              ? "bg-profit"
              : row.tone === "loss"
                ? "bg-loss"
                : "bg-amber-500";
          return (
            <div key={row.label}>
              <div className="mb-1 flex items-center justify-between gap-3 text-xs font-semibold">
                <span className="text-ink-soft">{row.label}</span>
                <span
                  className={`numeric ${
                    row.tone === "profit"
                      ? "text-profit"
                      : row.tone === "loss"
                        ? "text-loss"
                        : "text-amber-700 dark:text-amber-300"
                  }`}
                >
                  {row.label.includes("P&L")
                    ? formatSignedINR(row.value)
                    : formatSignedCompact(Math.abs(row.value)).replace("+", "")}
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-surface-sunken">
                <div className={`h-full rounded-full ${barClass}`} style={{ width: `${widthPct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function ChartPointLinkList({ points }: { points: ChartPoint[] }) {
  const linked = points.filter((p) => p.href);
  if (linked.length === 0) return null;
  return (
    <p className="sr-only">
      {linked.map((p) => (
        <Link key={p.key} href={p.href!}>
          {p.label} {formatSignedINR(p.value)}
        </Link>
      ))}
    </p>
  );
}
