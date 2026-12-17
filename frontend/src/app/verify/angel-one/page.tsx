import type { Metadata } from "next";

import { BrokerVerifyLanding } from "@/components/BrokerVerifyLanding";

export const metadata: Metadata = {
  title: "Angel One Verified P&L Link — Share Real Broker-Synced Trades",
  description:
    "Verify and share your Angel One trading P&L with zero manual entry. Read-only SmartAPI sync, public trader profile, and live Indian retail sentiment.",
  keywords: ["Angel One verified P&L", "Angel One P&L link", "verified trader India"],
  alternates: { canonical: "/verify/angel-one" },
};

export default function VerifyAngelOnePage() {
  return (
    <BrokerVerifyLanding
      brokerName="Angel One"
      slug="angel_one"
      iconPath="/brokers/angel_one.svg"
      tagline="Publish 100% broker-verified Angel One trading outcomes in one click, track your equity curve on an interactive 3D performance map, and connect with verified peers."
      steps={[
        "Sign in free at RetailTraders.in and go to Publish P&L.",
        "Select Angel One and authorize read-only SmartAPI access on Angel One's official login page.",
        "Fetch your realised session P&L and share your public verified profile on X, WhatsApp, or Telegram.",
      ]}
      faqs={[
        {
          q: "Is Angel One SmartAPI sync safe and read-only?",
          a: "Yes. We only read realised P&L and completed trade counts — no order placement permissions are used.",
        },
        {
          q: "Can I use Angel One alongside Upstox or Dhan?",
          a: "Yes! If you trade across multiple supported brokers, RetailTraders.in aggregates your verified daily P&L automatically.",
        },
      ]}
    />
  );
}
