import type { Metadata } from "next";

import { BrokerSeoLanding } from "@/components/BrokerSeoLanding";
import { fetchSeoFeedAndSentiment } from "@/lib/seoFeed";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Angel One Verified P&L — Share Real Broker-Verified Outcomes | RetailTraders.in",
  description:
    "Generate broker-verified Angel One P&L links and shareable cards with zero manual editing. Track live Angel One traders on RetailTraders.in.",
  keywords: [
    "Angel One verified P&L",
    "Angel One SmartAPI P&L",
    "Angel Broking verified P&L",
    "RetailTraders.in",
  ],
  alternates: { canonical: "https://retailtraders.in/angel-one-verified-pnl" },
  openGraph: {
    title: "Angel One Verified P&L — Share Real Broker-Verified Outcomes | RetailTraders.in",
    description:
      "Generate broker-verified Angel One P&L links and shareable cards with zero manual editing. Track live Angel One traders on RetailTraders.in.",
    url: "https://retailtraders.in/angel-one-verified-pnl",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Angel One Verified P&L — Share Real Broker-Verified Outcomes | RetailTraders.in",
    description:
      "Generate broker-verified Angel One P&L links and shareable cards with zero manual editing. Track live Angel One traders on RetailTraders.in.",
  },
};

export default async function AngelOneVerifiedPnlPage() {
  const { entries, sentiment } = await fetchSeoFeedAndSentiment();

  return (
    <BrokerSeoLanding
      brokerName="Angel One"
      brokerSlug="angel_one"
      routePath="/angel-one-verified-pnl"
      h1="Angel One Verified P&L — Zero Manual Entry"
      subtitle="Sync your Angel One SmartAPI trade book directly with zero manual editing. Publish your verified daily P&L, generate 1080×1350 proof cards, and compare performance across real Indian retail traders."
      entries={entries}
      sentiment={sentiment}
      faqs={[
        {
          q: "How does Angel One P&L verification work on RetailTraders.in?",
          a: "Open Publish P&L, select Angel One, and sign in via official SmartAPI read-only consent. Your realised P&L and trade count are fetched directly from Angel One.",
        },
        {
          q: "Is it safe to connect Angel One?",
          a: "Yes. We only request read-only session data to verify realised P&L. Zero funds are held, orders cannot be placed, and RetailTraders.in is unaffiliated with Angel One.",
        },
        {
          q: "Can anyone edit their Angel One P&L numbers after syncing?",
          a: "No. Every synced session is locked at the broker level with zero manual entry or post-sync editing allowed.",
        },
      ]}
    />
  );
}
