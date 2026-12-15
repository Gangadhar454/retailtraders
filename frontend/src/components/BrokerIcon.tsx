"use client";

interface BrokerIconProps {
  brokerSource?: string | null;
  size?: "xs" | "sm" | "md";
  showLabel?: boolean;
  className?: string;
}

const BROKER_META: Array<{
  match: string;
  src: string;
  label: string;
}> = [
  { match: "upstox", src: "/brokers/upstox.svg", label: "Upstox" },
  { match: "zerodha", src: "/brokers/zerodha.svg", label: "Zerodha" },
  { match: "angel", src: "/brokers/angel_one.svg", label: "Angel One" },
  { match: "dhan", src: "/brokers/dhan.svg", label: "Dhan" },
];

const SIZE_CLS = {
  xs: "h-3.5 w-3.5",
  sm: "h-4 w-4",
  md: "h-5 w-5",
};

export function BrokerIcon({
  brokerSource,
  size = "sm",
  showLabel = false,
  className = "",
}: BrokerIconProps) {
  if (!brokerSource) return null;
  const lower = brokerSource.toLowerCase();
  const matched = BROKER_META.filter((b) => lower.includes(b.match));
  if (matched.length === 0) {
    return showLabel ? (
      <span className={`text-[11px] text-muted ${className}`}>
        via {brokerSource}
      </span>
    ) : null;
  }

  return (
    <span
      className={`inline-flex items-center gap-1 align-middle ${className}`}
      title={`Verified via ${matched.map((m) => m.label).join(", ")}`}
    >
      {matched.map((b) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={b.match}
          src={b.src}
          alt={b.label}
          className={`${SIZE_CLS[size]} shrink-0 rounded-[4px] object-contain`}
        />
      ))}
      {showLabel && (
        <span className="text-[11px] font-medium text-muted">
          {matched.map((m) => m.label).join(", ")}
        </span>
      )}
    </span>
  );
}
