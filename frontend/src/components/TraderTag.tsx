import React from "react";

interface TagMeta {
  title: string;
  tone: string;
}

const TRADER_TAG_META: Record<string, TagMeta> = {
  Beginner: {
    title: "Building a verified track record",
    tone: "border-slate-500/25 bg-slate-500/10 text-slate-600 dark:text-slate-300",
  },
  "Options trader": {
    title: "Most recent trades are F&O",
    tone: "border-violet-500/25 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  },
  "Intraday trader": {
    title: "Most recent trades are same-day",
    tone: "border-sky-500/25 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  },
  "Cash trader": {
    title: "Most recent trades are equity",
    tone: "border-indigo-500/25 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  },
  "Consistent trader": {
    title: "Regular verified publishing with controlled swings",
    tone: "border-teal-500/25 bg-teal-500/10 text-teal-700 dark:text-teal-300",
  },
  "Steady hand": {
    title: "Stays transparent on red days",
    tone: "border-blue-500/25 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  },
  "Open book": {
    title: "Publishes both green and red verified days",
    tone: "border-stone-500/25 bg-stone-500/10 text-stone-700 dark:text-stone-300",
  },
  Firefighter: {
    title: "Working through a drawdown and still publishing verified P&L",
    tone: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  },
  Rebuilding: {
    title: "Recent verified sessions are improving",
    tone: "border-rose-500/25 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  },
  Comeback: {
    title: "Recovering after a losing stretch",
    tone: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  },
};

interface TraderTagProps {
  tag?: string | null;
  size?: "xs" | "sm";
  className?: string;
}

/**
 * Quiet single-chip factual identity tag describing a trader's stage, style, or recovery.
 * Intentionally more subdued than VerifiedBadge so broker verification stays primary.
 */
export function TraderTag({ tag, size = "sm", className = "" }: TraderTagProps) {
  if (!tag) return null;
  const meta = TRADER_TAG_META[tag];
  if (!meta) return null;

  const sizeClass =
    size === "xs"
      ? "px-1.5 py-[1px] text-[10px] leading-tight"
      : "px-2 py-0.5 text-[11px] leading-tight";

  return (
    <span
      title={meta.title}
      className={`inline-flex shrink-0 select-none items-center rounded-full border font-medium whitespace-nowrap ${meta.tone} ${sizeClass} ${className}`}
    >
      {tag}
    </span>
  );
}
