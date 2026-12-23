import type { Metadata } from "next";

import { BrokerSeoLanding } from "@/components/BrokerSeoLanding";
import { fetchSeoFeedAndSentiment } from "@/lib/seoFeed";

export const revalidate = 60;

export const metadata: Metadata = {
  title: "Dhan Verified P&L — Share Live Broker-Verified Trades | RetailTraders.in",
  description:
    "Verify and share your Dhan P&L online with zero manual entry. View live Dhan verified traders, 3D performance maps, and authentic daily outcomes on RetailTraders.in.",
  keywords: ["Dhan verified P&L", "Dhan P&L", "DhanHQ verified P&L", "RetailTraders.in"],
  alternates: { canonical: "https://retailtraders.in/dhan-verified-pnl" },
  openGraph: {
    title: "Dhan Verified P&L — Share Live Broker-Verified Trades | RetailTraders.in",
    description:
      "Verify and share your Dhan P&L online with zero manual entry. View live Dhan verified traders, 3D performance maps, and authentic daily outcomes on RetailTraders.in.",
    url: "https://retailtraders.in/dhan-verified-pnl",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Dhan Verified P&L — Share Live Broker-Verified Trades | RetailTraders.in",
    description:
      "Verify and share your Dhan P&L online with zero manual entry. View live Dhan verified traders, 3D performance maps, and authentic daily outcomes on RetailTraders.in.",
  },
};

export default async function DhanVerifiedPnlPage() {
  const { entries, sentiment } = await fetchSeoFeedAndSentiment();

  return (
    <BrokerSeoLanding
      brokerName="Dhan"
      brokerSlug="dhan"
      routePath="/dhan-verified-pnl"
      h1="Dhan Verified P&L — 100% Broker-Synced, Zero Manual Entry"
      subtitle="Connect your Dhan account via official DhanHQ read-only OAuth to verify and share your daily realised P&L, 3D performance map, and verified leaderboard rank without screenshots."
      entries={entries}
      sentiment={sentiment}
      faqs={[
        {
          q: "How do I verify my Dhan P&L on RetailTraders.in?",
          a: "Log in free, open Publish P&L, and click Connect Dhan. After authorizing official DhanHQ read-only consent, click Sync Today's P&L to publish your broker-verified outcome.",
        },
        {
          q: "Is connecting my Dhan account safe?",
          a: "Yes. RetailTraders.in uses official read-only API consent. We hold zero funds, cannot place or modify orders, and never store your broker PIN or password.",
        },
        {
          q: "Can anyone manually edit or fake their Dhan P&L?",
          a: "No. Manual P&L entry and editing are completely disabled across RetailTraders.in. Every figure is synced directly from your Dhan trade/position settlement data.",
        },
        {
          q: "What do I get after verifying my Dhan trades?",
          a: "You receive a public verified trader profile, a 1-tap 1080×1350 shareable verification card, an interactive 3D Performance Map, and access to verified trader communities.",
        },
      ]}
    />
  );
}
