import type { MetadataRoute } from "next";
import { fetchReportsIndex } from "@/lib/reportsApi";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = "https://retailtraders.in";
  const now = new Date();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "hourly", priority: 1.0 },
    { url: `${base}/indian-retail-traders`, lastModified: now, changeFrequency: "hourly", priority: 0.95 },
    { url: `${base}/indian-retail-traders/today`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/indian-retail-traders/stt-brokerage-tax-impact`, lastModified: now, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/leaderboard`, lastModified: now, changeFrequency: "hourly", priority: 0.9 },
    { url: `${base}/community`, lastModified: now, changeFrequency: "daily", priority: 0.85 },
    { url: `${base}/verify/upstox`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/verify/angel-one`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/verify/dhan`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/dhan-verified-pnl`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/upstox-verified-pnl`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${base}/angel-one-verified-pnl`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    {
      url: `${base}/sensibull-verified-pnl-alternative`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.8,
    },
    {
      url: `${base}/compare/sensibull-verified-pnl-alternative`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.85,
    },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${base}/disclaimer`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  const idx = await fetchReportsIndex();
  if (!idx) return staticRoutes;

  const yearEntries: MetadataRoute.Sitemap = idx.years.map((y) => ({
    url: `${base}/indian-retail-traders/yearly/${y}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.85,
  }));

  const monthEntries: MetadataRoute.Sitemap = idx.months.map((m) => ({
    url: `${base}/indian-retail-traders/monthly/${m}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.8,
  }));

  const dayEntries: MetadataRoute.Sitemap = idx.dates.map((d) => ({
    url: `${base}/indian-retail-traders/daily/${d}`,
    lastModified: new Date(`${d}T15:30:00+05:30`),
    changeFrequency: "daily",
    priority: 0.75,
  }));

  const traderEntries: MetadataRoute.Sitemap = idx.usernames.map((u) => ({
    url: `${base}/u/${encodeURIComponent(u)}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.7,
  }));

  return [
    ...staticRoutes,
    ...yearEntries,
    ...monthEntries,
    ...dayEntries,
    ...traderEntries,
  ];
}
