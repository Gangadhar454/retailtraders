import type { Metadata } from "next";

import { BrokerVerifyLanding } from "@/components/BrokerVerifyLanding";

export const metadata: Metadata = {
  title: "Dhan Verified P&L Link — Share 100% Broker-Verified Dhan Trades",
  description:
    "Connect Dhan via official DhanHQ OAuth to verify and share your daily realised P&L link with zero manual entry.",
  keywords: ["Dhan verified P&L", "Dhan P&L link", "DhanHQ verified P&L India"],
  alternates: { canonical: "/verify/dhan" },
};

export default function VerifyDhanPage() {
  return (
    <BrokerVerifyLanding
      brokerName="Dhan"
      slug="dhan"
      iconPath="/brokers/dhan.svg"
      tagline="Fetch realised P&L straight from DhanHQ v2 with zero screenshots and zero manual entry — built for active Indian F&O and equity traders."
      steps={[
        "Sign up free on RetailTraders.in and open Publish P&L.",
        "Click Connect Dhan to complete official DhanHQ read-only consent.",
        "Tap Sync Today's P&L to publish your verified session, cumulative track record, and 3D performance map.",
      ]}
      faqs={[
        {
          q: "Why does RetailTraders.in block manual P&L entry for Dhan traders?",
          a: "To eliminate edited screenshots and fake claims. Every figure comes straight from DhanHQ's positions and trade history API.",
        },
        {
          q: "What if I only have open unrealised positions on Dhan?",
          a: "Only completed trades with realised P&L are published so active open MTM swings don't distort verified records.",
        },
      ]}
    />
  );
}
