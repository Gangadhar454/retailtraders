import type { Metadata } from "next";

import { BrokerSeoLanding } from "@/components/BrokerSeoLanding";
import { fetchSeoFeedAndSentiment } from "@/lib/seoFeed";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Upstox Verified P&L — Live Broker-Synced Trade Verification | RetailTraders.in",
  description:
    "Sync and share your Upstox verified P&L directly via read-only OAuth. Explore live Upstox trader outcomes, drawdown analytics, and verified communities.",
  keywords: ["Upstox verified P&L", "Upstox P&L link", "Upstox OAuth P&L", "RetailTraders.in"],
  alternates: { canonical: "https://retailtraders.in/upstox-verified-pnl" },
  openGraph: {
    title: "Upstox Verified P&L — Live Broker-Synced Trade Verification | RetailTraders.in",
    description:
      "Sync and share your Upstox verified P&L directly via read-only OAuth. Explore live Upstox trader outcomes, drawdown analytics, and verified communities.",
    url: "https://retailtraders.in/upstox-verified-pnl",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Upstox Verified P&L — Live Broker-Synced Trade Verification | RetailTraders.in",
    description:
      "Sync and share your Upstox verified P&L directly via read-only OAuth. Explore live Upstox trader outcomes, drawdown analytics, and verified communities.",
  },
};

export default async function UpstoxVerifiedPnlPage() {
  const { entries, sentiment } = await fetchSeoFeedAndSentiment();

  return (
    <BrokerSeoLanding
      brokerName="Upstox"
      brokerSlug="upstox"
      routePath="/upstox-verified-pnl"
      h1="Upstox Verified P&L — Share Real Verified Trades"
      subtitle="Link your Upstox account via read-only OAuth 2.0 in seconds. Share 100% broker-verified daily outcomes, track drawdown analytics on your 3D Performance Map, and join live trader communities."
      entries={entries}
      sentiment={sentiment}
      faqs={[
        {
          q: "How do I verify my Upstox P&L online?",
          a: "Create a free account on RetailTraders.in, visit Publish P&L, and authorize Upstox via official read-only OAuth. Your settled P&L and trade count sync in one click.",
        },
        {
          q: "Can RetailTraders.in place orders or access my Upstox funds?",
          a: "No. Access is strictly read-only for trade and P&L verification. RetailTraders.in holds zero funds, cannot place orders, and is unaffiliated with Upstox.",
        },
        {
          q: "Is manual P&L entry allowed for Upstox?",
          a: "No. Manual P&L entry is retired across the platform so every single leaderboard rank and community card reflects genuine broker-synced trades.",
        },
      ]}
    />
  );
}
