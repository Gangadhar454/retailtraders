import { ImageResponse } from "next/og";

export const alt =
  "NetPnL — India's Retail Trader Community, Broker-Verified Daily P&L & Live Sentiment";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";
export const revalidate = 300;

interface SentimentPayload {
  net_pnl_total?: number;
  trader_count?: number;
  verified_count?: number;
  profitable_count?: number;
}

function formatInrCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "+";
  if (abs >= 1e7) {
    return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  }
  if (abs >= 1e5) {
    return `${sign}₹${(abs / 1e5).toFixed(2)} L`;
  }
  if (abs >= 1e3) {
    return `${sign}₹${(abs / 1e3).toFixed(1)}K`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

async function loadLiveSentiment(): Promise<SentimentPayload | null> {
  const apiBase =
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ??
    "https://retailtraders.in";
  try {
    const res = await fetch(`${apiBase}/api/v1/leaderboard/sentiment`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) return null;
    return (await res.json()) as SentimentPayload;
  } catch {
    return null;
  }
}

export default async function OpenGraphImage() {
  const sentiment = await loadLiveSentiment();
  const hasStats =
    sentiment !== null && typeof sentiment.trader_count === "number";

  const netPnl = sentiment?.net_pnl_total ?? 0;
  const traderCount = sentiment?.trader_count ?? 0;
  const verifiedCount = sentiment?.verified_count ?? 0;
  const profitableCount = sentiment?.profitable_count ?? 0;
  const winPct =
    traderCount > 0 ? Math.round((profitableCount / traderCount) * 100) : 0;
  const isPositive = netPnl >= 0;

  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "52px 60px",
          background:
            "linear-gradient(135deg, #07142B 0%, #0B1F44 52%, #13316C 100%)",
          color: "#FFFFFF",
          fontFamily: "Inter, system-ui, sans-serif",
          position: "relative",
        }}
      >
        {/* Top bar: Brand + Live badge */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "54px",
                height: "54px",
                borderRadius: "14px",
                background: "#1D63ED",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: "26px",
                fontWeight: 800,
                color: "#FFFFFF",
                boxShadow: "0 8px 24px rgba(29, 99, 237, 0.45)",
              }}
            >
              ₹
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  fontSize: "30px",
                  fontWeight: 800,
                  letterSpacing: "-0.02em",
                }}
              >
                <span>Net</span>
                <span style={{ color: "#60A5FA" }}>PnL</span>
              </div>
              <span
                style={{
                  fontSize: "15px",
                  color: "#93C5FD",
                  fontWeight: 600,
                }}
              >
                retailtraders.in
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              padding: "10px 20px",
              borderRadius: "999px",
              background: "rgba(16, 185, 129, 0.14)",
              border: "1px solid rgba(52, 211, 153, 0.4)",
              color: "#6EE7B7",
              fontSize: "16px",
              fontWeight: 700,
              letterSpacing: "0.04em",
            }}
          >
            <div
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "999px",
                background: "#34D399",
              }}
            />
            <span>INDIA RETAIL SENTIMENT</span>
          </div>
        </div>

        {/* Middle: Hero copy */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            marginTop: "10px",
          }}
        >
          <div
            style={{
              fontSize: "58px",
              fontWeight: 800,
              lineHeight: 1.1,
              letterSpacing: "-0.03em",
              color: "#FFFFFF",
              maxWidth: "980px",
            }}
          >
            Did Retail Traders Gain or Lose Today?
          </div>
          <div
            style={{
              fontSize: "24px",
              lineHeight: 1.4,
              color: "#CBD5E1",
              maxWidth: "940px",
            }}
          >
            Broker-verified daily P&amp;L, live trader leaderboard &amp; real-time
            community chat for Indian retail traders.
          </div>
        </div>

        {/* Bottom: 3 KPI cards + broker strip */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "18px",
            width: "100%",
          }}
        >
          <div style={{ display: "flex", gap: "20px", width: "100%" }}>
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                padding: "20px 24px",
                borderRadius: "16px",
                background: "rgba(255, 255, 255, 0.07)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
              }}
            >
              <span
                style={{
                  fontSize: "15px",
                  color: "#94A3B8",
                  fontWeight: 600,
                }}
              >
                {hasStats ? "TODAY'S COMMUNITY P&L" : "BROKER-VERIFIED P&L"}
              </span>
              <span
                style={{
                  fontSize: "34px",
                  fontWeight: 800,
                  color: hasStats
                    ? isPositive
                      ? "#34D399"
                      : "#FB7185"
                    : "#34D399",
                }}
              >
                {hasStats ? formatInrCompact(netPnl) : "100% Real Trades"}
              </span>
            </div>

            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                padding: "20px 24px",
                borderRadius: "16px",
                background: "rgba(255, 255, 255, 0.07)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
              }}
            >
              <span
                style={{
                  fontSize: "15px",
                  color: "#94A3B8",
                  fontWeight: 600,
                }}
              >
                {hasStats ? "PROFITABLE TRADERS" : "DAILY PULSE"}
              </span>
              <span
                style={{
                  fontSize: "34px",
                  fontWeight: 800,
                  color: "#60A5FA",
                }}
              >
                {hasStats ? `${winPct}% Green` : "Live Sentiment"}
              </span>
            </div>

            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                padding: "20px 24px",
                borderRadius: "16px",
                background: "rgba(255, 255, 255, 0.07)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
              }}
            >
              <span
                style={{
                  fontSize: "15px",
                  color: "#94A3B8",
                  fontWeight: 600,
                }}
              >
                {hasStats ? "TRADERS LOGGED TODAY" : "TRADER CHAT"}
              </span>
              <span
                style={{
                  fontSize: "34px",
                  fontWeight: 800,
                  color: "#F8FAFC",
                }}
              >
                {hasStats
                  ? `${traderCount.toLocaleString("en-IN")} (${verifiedCount} Verified)`
                  : "Real-Time Rooms"}
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              fontSize: "16px",
              color: "#93C5FD",
              fontWeight: 600,
            }}
          >
            <span>Supports Zerodha · Upstox · Angel One · Dhan</span>
            <span style={{ color: "#E2E8F0" }}>
              Join at retailtraders.in →
            </span>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
