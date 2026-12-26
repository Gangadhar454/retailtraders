import type { Metadata } from "next";

import { ProfileView } from "@/components/ProfileView";
import { fetchPublicProfile } from "@/lib/reportsApi";
import { formatSignedINR } from "@/lib/format";

export async function generateMetadata({
  params,
}: PageProps<"/u/[username]">): Promise<Metadata> {
  const { username } = await params;
  const profile = await fetchPublicProfile(username);
  const displayName = profile?.user.display_name || `@${username}`;
  const verifiedNote = profile?.user.is_verified_publisher
    ? "Broker-Verified Trader"
    : "Trader";
  const pnlNote =
    profile?.stats && typeof profile.stats.total_pnl === "number"
      ? ` Cumulative verified P&L ${formatSignedINR(profile.stats.total_pnl)}.`
      : "";
  const description =
    profile?.user.bio?.trim() ||
    `View ${displayName} (@${username}) — ${verifiedNote} on Retail traders (NetPnL). Verified daily P&L, 3D equity curve & community stats.${pnlNote}`;

  return {
    title: `${displayName} (@${username}) — Verified Trader Profile`,
    description,
    alternates: {
      canonical: `/u/${encodeURIComponent(username)}`,
    },
    openGraph: {
      title: `${displayName} (@${username}) · Retail traders`,
      description,
      url: `https://retailtraders.in/u/${encodeURIComponent(username)}`,
      type: "profile",
    },
  };
}

export default async function ProfilePage({ params }: PageProps<"/u/[username]">) {
  const { username } = await params;
  const profile = await fetchPublicProfile(username);
  const displayName = profile?.user.display_name || `@${username}`;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            mainEntity: {
              "@type": "Person",
              name: displayName,
              alternateName: `@${username}`,
              url: `https://retailtraders.in/u/${encodeURIComponent(username)}`,
              description: profile?.user.bio || undefined,
            },
          }),
        }}
      />
      <ProfileView username={username} initialProfile={profile} />
    </>
  );
}
