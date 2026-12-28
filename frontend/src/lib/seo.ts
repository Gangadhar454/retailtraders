import type { Metadata } from "next";

const SITE = "https://retailtraders.in";
const OG_IMAGE = {
  url: `${SITE}/og-image.png`,
  width: 1200,
  height: 630,
  alt: "Retail traders (NetPnL) — Broker-Verified Daily P&L & India Retail Sentiment",
};

export function pageMetadata({
  title,
  description,
  path,
  keywords,
}: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
}): Metadata {
  const cleanPath = path === "/" ? "/" : path.replace(/\/+$/, "");
  const url = cleanPath === "/" ? SITE : `${SITE}${cleanPath}`;
  return {
    title,
    description,
    keywords,
    alternates: { canonical: url },
    openGraph: {
      title,
      description,
      url,
      siteName: "Retail traders (NetPnL)",
      type: "website",
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
