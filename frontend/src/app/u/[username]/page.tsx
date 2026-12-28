import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ProfileView } from "@/components/ProfileView";
import { fetchPublicProfile } from "@/lib/reportsApi";
import { formatPercent, formatSignedINR } from "@/lib/format";

function isProfileIndexable(profile: Awaited<ReturnType<typeof fetchPublicProfile>>): boolean {
  if (!profile) return false;
  const hasTrades = (profile.stats?.total_records ?? 0) > 0;
  const isVerified =
    Boolean(profile.user.is_verified_publisher) ||
    (profile.stats?.verified_records ?? 0) > 0;
  return hasTrades && isVerified;
}

export async function generateMetadata({
  params,
}: PageProps<"/u/[username]">): Promise<Metadata> {
  const { username } = await params;
  if (!username || username.toLowerCase().includes("search_term_string")) {
    return { title: "Trader Not Found", robots: { index: false, follow: false } };
  }

  const profile = await fetchPublicProfile(username);
  if (!profile) {
    return { title: "Trader Not Found", robots: { index: false, follow: false } };
  }

  const indexable = isProfileIndexable(profile);
  const displayName = profile.user.display_name || `@${username}`;
  const verifiedNote = profile.user.is_verified_publisher
    ? "Broker-Verified Trader"
    : "Trader";
  const pnlNote =
    profile.stats && typeof profile.stats.total_pnl === "number"
      ? ` Cumulative verified P&L ${formatSignedINR(profile.stats.total_pnl)} across ${profile.stats.total_records} sessions (${formatPercent(profile.stats.win_rate)} win rate).`
      : "";
  const description =
    profile.user.bio?.trim() ||
    `View ${displayName} (@${username}) — ${verifiedNote} on Retail traders (NetPnL). Verified daily P&L, 3D equity curve & community stats.${pnlNote}`;

  return {
    title: `${displayName} (@${username}) — Verified Trader Profile`,
    description,
    robots: indexable ? { index: true, follow: true } : { index: false, follow: true },
    alternates: {
      canonical: `https://retailtraders.in/u/${encodeURIComponent(username)}`,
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
  if (!username || username.toLowerCase().includes("search_term_string")) {
    notFound();
  }

  const profile = await fetchPublicProfile(username);
  if (!profile) {
    notFound();
  }

  const displayName = profile.user.display_name || `@${username}`;
  const brokerName = profile.linked_broker?.broker_name ?? "Indian Broker";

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
              description:
                profile.user.bio ||
                `${displayName} (@${username}) — ${
                  profile.user.is_verified_publisher ? "Broker-verified" : "Active"
                } retail trader on RetailTraders.in with ${profile.stats.total_records} recorded sessions.`,
            },
          }),
        }}
      />
      <ProfileView username={username} initialProfile={profile} />
      {/* Semantic SSR summary ensures crawlers always see rich verified profile metrics */}
      <section className="sr-only" aria-label="Trader verification summary">
        <h2>{displayName} (@{username}) Verified Trading Summary</h2>
        <p>
          {displayName} is a {profile.user.is_verified_publisher ? `${brokerName}-verified` : "registered"} retail trader on RetailTraders.in
          with {profile.stats.total_records} recorded sessions ({profile.stats.verified_records ?? 0} broker-verified),
          a {formatPercent(profile.stats.win_rate)} win rate, and cumulative P&amp;L of {formatSignedINR(profile.stats.total_pnl)}.
        </p>
      </section>
    </>
  );
}
