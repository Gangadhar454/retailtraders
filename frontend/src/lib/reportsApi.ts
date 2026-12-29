const API_BASE =
  process.env.INTERNAL_API_URL?.replace(/\/$/, "") ||
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ||
  "https://retailtraders.in";

export interface ReportStats {
  net_pnl_total: number;
  sessions_count: number;
  unique_traders: number;
  profitable_count: number;
  losing_count: number;
  win_pct: number;
  average_pnl: number;
  biggest_gain: number;
  biggest_loss: number;
  total_trades?: number;
  est_brokerage?: number;
  est_stt_taxes?: number;
}

export interface ReportTraderRow {
  username: string;
  display_name: string;
  trader_tag?: string | null;
  net_pnl: number;
  sessions: number;
  broker_source: string | null;
}

export interface ReportDaySummary {
  date: string;
  net_pnl_total: number;
  trader_count: number;
  win_pct: number;
}

export interface ReportsIndex {
  dates: string[];
  months: string[];
  years: string[];
  usernames: string[];
}

export interface ReportsOverview {
  latest_day: string | null;
  daily: ReportStats | null;
  monthly: ReportStats | null;
  yearly: ReportStats | null;
  all_time: ReportStats | null;
  recent_days: ReportDaySummary[];
  months: string[];
  years: string[];
}

export interface DailyReport {
  date: string;
  month: string;
  year: string;
  prev_day: string | null;
  next_day: string | null;
  stats: ReportStats;
  top_traders: ReportTraderRow[];
}

export interface MonthlyReport {
  month: string;
  year: string;
  green_days: number;
  red_days: number;
  stats: ReportStats;
  days: ReportDaySummary[];
  top_traders: ReportTraderRow[];
}

export interface YearlyReport {
  year: string;
  stats: ReportStats;
  months: Array<ReportStats & { month: string }>;
  top_traders: ReportTraderRow[];
}

async function fetchJson<T>(path: string, revalidateSeconds = 60): Promise<T | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1${path}`, {
      next: { revalidate: revalidateSeconds },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export function fetchReportsIndex(): Promise<ReportsIndex | null> {
  return fetchJson<ReportsIndex>("/reports/index", 300);
}

export function fetchReportsOverview(): Promise<ReportsOverview | null> {
  return fetchJson<ReportsOverview>("/reports/overview", 60);
}

export function fetchDailyReport(day: string): Promise<DailyReport | null> {
  return fetchJson<DailyReport>(`/reports/daily/${encodeURIComponent(day)}`, 60);
}

export function fetchMonthlyReport(year: string, month: string): Promise<MonthlyReport | null> {
  return fetchJson<MonthlyReport>(`/reports/monthly/${year}/${month}`, 120);
}

export function fetchYearlyReport(year: string): Promise<YearlyReport | null> {
  return fetchJson<YearlyReport>(`/reports/yearly/${year}`, 300);
}

export async function fetchLeaderboardSnapshot(params: {
  scope?: "today" | "cumulative";
  sort?: "recent" | "worst" | "best";
  limit?: number;
} = {}): Promise<{
  entries: import("@/lib/types").LeaderboardEntry[];
  total: number;
  scope: string;
} | null> {
  const query = new URLSearchParams();
  query.set("scope", params.scope ?? "today");
  query.set("sort", params.sort ?? "best");
  query.set("limit", String(params.limit ?? 50));
  return fetchJson(`/leaderboard/?${query.toString()}`, 30);
}

export async function fetchPublicProfile(
  username: string,
): Promise<import("@/lib/types").UserProfile | null> {
  return fetchJson<import("@/lib/types").UserProfile>(
    `/users/${encodeURIComponent(username)}`,
    300,
  );
}
