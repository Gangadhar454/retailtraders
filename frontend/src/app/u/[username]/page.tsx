import type { Metadata } from "next";

import { ProfileView } from "@/components/ProfileView";

const API_BASE =
  process.env.INTERNAL_API_URL?.replace(/\/$/, "") ||
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://retailtraders.in";

interface PublicProfileMeta {
  display_name?: string;
  username?: string;
  bio?: string | null;
  is_verified_publisher?: boolean;
}

async function fetchProfileMeta(username: string): Promise<PublicProfileMeta | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/users/${encodeURIComponent(username)}`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    return (await res.json()) as PublicProfileMeta;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: PageProps<"/u/[username]">): Promise<Metadata> {
  const { username } = await params;
  const profile = await fetchProfileMeta(username);
  const displayName = profile?.display_name || `@${username}`;
  const verifiedNote = profile?.is_verified_publisher ? "Broker-Verified Trader" : "Trader";
  const description =
    profile?.bio?.trim() ||
    `View ${displayName} (@${username}) — ${verifiedNote} on Retail traders (NetPnL). Verified daily P&L, 3D equity curve & community stats.`;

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
  const profile = await fetchProfileMeta(username);
  const displayName = profile?.display_name || `@${username}`;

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
              description: profile?.bio || undefined,
            },
          }),
        }}
      />
      <ProfileView username={username} />
    </>
  );
}
