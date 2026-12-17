import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Verified Indian Retail Traders Leaderboard",
  description:
    "Live daily and all-time rankings of 100% broker-verified Indian retail traders from Upstox, Angel One, and Dhan.",
  alternates: { canonical: "/leaderboard" },
};

export default function LeaderboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
