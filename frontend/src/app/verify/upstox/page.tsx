import type { Metadata } from "next";

import { BrokerVerifyLanding } from "@/components/BrokerVerifyLanding";

export const metadata: Metadata = {
  title: "Upstox Verified P&L Link — Share 100% Broker-Verified Trading Outcomes",
  description:
    "Connect your Upstox account via read-only OAuth in one click to publish 100% verified daily P&L, build a public track record, and join transparent Indian trader communities.",
  keywords: ["Upstox verified P&L", "share Upstox P&L link", "verified trading P&L India"],
  alternates: { canonical: "/verify/upstox" },
};

export default function VerifyUpstoxPage() {
  return (
    <BrokerVerifyLanding
      brokerName="Upstox"
      slug="upstox"
      iconPath="/brokers/upstox.svg"
      tagline="Sync your realised intraday, F&O, and equity P&L straight from Upstox with zero manual editing — backed by a public verified profile and 3D performance map."
      steps={[
        "Create a free account on RetailTraders.in and open the Publish P&L page.",
        "Tap Connect Upstox and approve read-only session access directly on Upstox's official OAuth screen.",
        "Sync your completed trades to publish a tamper-proof verified P&L link and 1080×1350 share card.",
      ]}
      faqs={[
        {
          q: "Does RetailTraders.in store my Upstox password or place orders?",
          a: "No. Connection uses official read-only Upstox OAuth. Your credentials never touch our servers and we cannot place or modify trades.",
        },
        {
          q: "Can anyone edit their Upstox P&L number manually?",
          a: "No. Manual P&L entry is disabled platform-wide so every Upstox entry is 100% broker-verified.",
        },
      ]}
    />
  );
}
