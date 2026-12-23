import type { FeedEntry, Sentiment } from "@/lib/types";

const API_BASE =
  process.env.INTERNAL_API_URL?.replace(/\/$/, "") ||
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://retailtraders.in";

export interface SeoLiveData {
  entries: FeedEntry[];
  sentiment: Sentiment | null;
}

export async function fetchSeoFeedAndSentiment(): Promise<SeoLiveData> {
  try {
    const [feedRes, sentRes] = await Promise.all([
      fetch(`${API_BASE}/api/v1/pnl/feed?limit=100&verified_only=true&sort=recent`, {
        next: { revalidate: 60 },
      }),
      fetch(`${API_BASE}/api/v1/leaderboard/sentiment`, {
        next: { revalidate: 60 },
      }),
    ]);

    const feedJson = feedRes.ok ? await feedRes.json() : null;
    const sentJson = sentRes.ok ? await sentRes.json() : null;

    return {
      entries: Array.isArray(feedJson?.entries) ? (feedJson.entries as FeedEntry[]) : [],
      sentiment: sentJson && typeof sentJson.trader_count === "number" ? (sentJson as Sentiment) : null,
    };
  } catch {
    return { entries: [], sentiment: null };
  }
}
