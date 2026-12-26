"use client";

import { useState } from "react";

import type { TradeDetailItem } from "@/lib/types";

interface TradeDetailsChipsProps {
  details?: TradeDetailItem[] | null;
  compact?: boolean;
}

export function TradeDetailsChips({ details, compact = false }: TradeDetailsChipsProps) {
  const [expanded, setExpanded] = useState(false);

  if (!details || details.length === 0) return null;

  const visible = expanded ? details : details.slice(0, 2);
  const extraCount = details.length - 2;

  return (
    <div className="mt-2 space-y-1.5">
      <div className={compact ? "flex flex-col gap-1.5" : "flex flex-wrap gap-1.5"}>
        {visible.map((td, idx) => (
          <div
            key={`${td.symbol}-${idx}`}
            className={
              compact
                ? "w-full rounded-xl border border-line/80 bg-surface-alt/60 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono"
                : "inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-alt/70 px-2 py-0.5 text-[11px] font-mono text-ink-soft"
            }
          >
            <strong className="text-foreground">{td.symbol}</strong>
            <span className={compact ? "text-muted" : ""}>
              Qty {td.qty} &middot; B ₹{td.buy_price} &rarr; S ₹{td.sell_price}
            </span>
          </div>
        ))}
      </div>

      {extraCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setExpanded((prev) => !prev);
          }}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand hover:underline cursor-pointer"
        >
          {expanded ? (
            <>
              <span>View less trades</span>
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                <path
                  fillRule="evenodd"
                  d="M14.77 12.79a.75.75 0 01-1.06-.02L10 8.832 6.29 12.77a.75.75 0 11-1.08-1.04l4.25-4.5a.75.75 0 011.08 0l4.25 4.5a.75.75 0 01-.02 1.06z"
                  clipRule="evenodd"
                />
              </svg>
            </>
          ) : (
            <>
              <span>
                View {extraCount} more {extraCount === 1 ? "trade" : "trades"}
              </span>
              <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5">
                <path
                  fillRule="evenodd"
                  d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                  clipRule="evenodd"
                />
              </svg>
            </>
          )}
        </button>
      )}
    </div>
  );
}
