import type {
  BrokerOption,
  BrokerSyncJob,
  CommunityDetail,
  CommunityGroup,
  CommunityItem,
  ConversationListResponse,
  ConversationPreview,
  ConversationThreadResponse,
  CurrentUser,
  DashboardSummaryResponse,
  DirectMessage,
  DonateEligibility,
  FeedResponse,
  FollowListResponse,
  FollowStatusResponse,
  FollowUser,
  GlobalSearchResponse,
  LeaderboardResponse,
  LinkedBroker,
  MediaPresignResponse,
  NotificationItem,
  PnLRecord,
  PostComment,
  PublishHistoryResponse,
  ReactionSummary,
  Sentiment,
  TokenPair,
  UpiIntent,
  UpiStatus,
  UpiVerifyResponse,
  UserCard,
  UserProfile,
  VerifyPnlResponse,
} from "./types";
import { getClientId } from "./clientId";
import { sendTimeoutSignal } from "./chatStorage";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://127.0.0.1:8000";

const TOKEN_KEY = "netpnl.access_token";
const REFRESH_KEY = "netpnl.refresh_token";
export const ADMIN_TOKEN_KEY = "netpnl.admin_token";

export class ApiError extends Error {
  status: number;
  detail: unknown;

  constructor(message: string, status: number, detail?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(REFRESH_KEY);
}

export function getAdminToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(ADMIN_TOKEN_KEY);
}

export function setAdminToken(token: string): void {
  if (typeof window === "undefined") return;
  // Mutual exclusivity: logging in as admin immediately purges normal user tokens
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  window.localStorage.setItem(ADMIN_TOKEN_KEY, token);
  window.dispatchEvent(new Event("netpnl:auth_change"));
}

export function clearAdminToken(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ADMIN_TOKEN_KEY);
  window.dispatchEvent(new Event("netpnl:auth_change"));
}

export function setTokens(tokens: TokenPair): void {
  if (typeof window === "undefined") return;
  // Mutual exclusivity: logging in as normal user immediately purges admin session
  window.localStorage.removeItem(ADMIN_TOKEN_KEY);
  window.localStorage.setItem(TOKEN_KEY, tokens.access_token);
  window.localStorage.setItem(REFRESH_KEY, tokens.refresh_token);
  window.dispatchEvent(new Event("netpnl:auth_change"));
}

export function clearTokens(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  window.dispatchEvent(new Event("netpnl:auth_change"));
}

function cleanErrorMsg(msg: string): string {
  if (!msg) return "Invalid request";
  return msg.replace(/^Value error,\s*/i, "").trim();
}

function extractDetail(payload: unknown): string {
  if (!payload) return "Something went wrong";
  if (typeof payload === "string") return cleanErrorMsg(payload);
  if (Array.isArray(payload)) {
    if (payload.length === 0) return "Invalid request";
    const first = payload[0];
    if (typeof first === "string") return cleanErrorMsg(first);
    if (typeof first === "object" && first !== null) {
      const item = first as { msg?: string; detail?: string; message?: string };
      return cleanErrorMsg(item.msg ?? item.detail ?? item.message ?? "Invalid request");
    }
    return cleanErrorMsg(String(first));
  }
  if (typeof payload === "object" && payload !== null) {
    const record = payload as Record<string, unknown>;
    if (typeof record.detail === "string") return cleanErrorMsg(record.detail);
    if (typeof record.message === "string") return cleanErrorMsg(record.message);
    if (Array.isArray(record.detail)) {
      return extractDetail(record.detail);
    }
    if (typeof record.detail === "object" && record.detail !== null) {
      return extractDetail(record.detail);
    }
  }
  return "Something went wrong";
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  auth?: boolean;
  raw?: boolean;
}

/**
 * Renews the access token. Concurrent callers share one in-flight refresh so
 * a burst of 401s does not trigger a burst of token exchanges.
 */
let refreshInFlight: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) return false;

    try {
      const response = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
        cache: "no-store",
      });
      if (!response.ok) {
        clearTokens();
        return false;
      }
      const tokens = (await response.json()) as TokenPair;
      setTokens(tokens);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiFetch<T>(
  path: string,
  options: RequestOptions = {},
  isRetry = false,
): Promise<T> {
  const { body, auth = false, raw = false, headers, ...rest } = options;

  const requestHeaders: Record<string, string> = {
    Accept: "application/json",
    ...((headers as Record<string, string>) ?? {}),
  };

  const clientId = getClientId();
  if (clientId && !requestHeaders["X-Client-Id"]) {
    requestHeaders["X-Client-Id"] = clientId;
  }

  if (body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
  }

  if (auth) {
    const token = getAccessToken();
    if (token) requestHeaders.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers: requestHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  // The access token expired mid-session: renew it once and replay the call.
  if (response.status === 401 && auth && !isRetry) {
    if (await refreshAccessToken()) {
      return apiFetch<T>(path, options, true);
    }
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    throw new ApiError(extractDetail(payload), response.status, payload);
  }

  return (raw ? payload : payload) as T;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
export const authApi = {
  async register(input: {
    email: string;
    password: string;
    display_name: string;
  }): Promise<TokenPair> {
    const tokens = await apiFetch<TokenPair>("/api/v1/auth/register", {
      method: "POST",
      body: input,
    });
    setTokens(tokens);
    return tokens;
  },

  async loginWithGoogle(credential: string): Promise<TokenPair> {
    const tokens = await apiFetch<TokenPair>("/api/v1/auth/google", {
      method: "POST",
      body: { credential },
    });
    setTokens(tokens);
    return tokens;
  },

  async login(input: { email: string; password: string }): Promise<TokenPair> {
    const tokens = await apiFetch<TokenPair>("/api/v1/auth/login", {
      method: "POST",
      body: input,
    });
    setTokens(tokens);
    return tokens;
  },

  async updateProfile(input: {
    display_name?: string;
    bio?: string | null;
    avatar_url?: string | null;
  }): Promise<CurrentUser> {
    return apiFetch<CurrentUser>("/api/v1/auth/me", {
      method: "PATCH",
      body: input,
      auth: true,
    });
  },

  async me(): Promise<CurrentUser> {
    return apiFetch<CurrentUser>("/api/v1/auth/me", { auth: true });
  },

  /** Renews the access token ahead of expiry. Returns false if the session is over. */
  async refresh(): Promise<boolean> {
    return refreshAccessToken();
  },

  async changePassword(input: {
    current_password?: string | null;
    new_password: string;
  }): Promise<{ message: string }> {
    return apiFetch<{ message: string }>("/api/v1/auth/change-password", {
      method: "POST",
      body: input,
      auth: true,
    });
  },

  async forgotPasswordRequest(email: string): Promise<{ message: string }> {
    return apiFetch<{ message: string }>("/api/v1/auth/forgot-password/request", {
      method: "POST",
      body: { email },
    });
  },

  async verifyOtp(input: {
    email: string;
    otp: string;
  }): Promise<{ valid: boolean; message: string }> {
    return apiFetch<{ valid: boolean; message: string }>(
      "/api/v1/auth/forgot-password/verify-otp",
      {
        method: "POST",
        body: input,
      },
    );
  },

  async resetPasswordWithOtp(input: {
    email: string;
    otp: string;
    new_password: string;
  }): Promise<{ message: string }> {
    return apiFetch<{ message: string }>(
      "/api/v1/auth/forgot-password/reset",
      {
        method: "POST",
        body: input,
      },
    );
  },

  async logout(): Promise<void> {
    clearTokens();
  },
};

// ---------------------------------------------------------------------------
// Public data
// ---------------------------------------------------------------------------
export const publicApi = {
  sentiment: (day?: string): Promise<Sentiment> =>
    apiFetch<Sentiment>(
      `/api/v1/leaderboard/sentiment${day ? `?day=${day}` : ""}`,
    ),

  dashboardSummary: (params: {
    verifiedOnly?: boolean;
    followingOnly?: boolean;
    sort?: "recent" | "worst" | "best";
    feedLimit?: number;
  } = {}): Promise<DashboardSummaryResponse> => {
    const query = new URLSearchParams();
    if (params.verifiedOnly !== undefined) {
      query.set("verified_only", String(params.verifiedOnly));
    }
    if (params.followingOnly) {
      query.set("following_only", "true");
    }
    if (params.sort) query.set("sort", params.sort);
    if (params.feedLimit) query.set("feed_limit", String(params.feedLimit));
    const suffix = query.toString();
    return apiFetch<DashboardSummaryResponse>(
      `/api/v1/leaderboard/dashboard-summary${suffix ? `?${suffix}` : ""}`,
      { auth: Boolean(params.followingOnly && getAccessToken()) },
    );
  },

  leaderboard: (params: {
    day?: string;
    scope?: "today" | "cumulative" | "all_time";
    verifiedOnly?: boolean;
    followingOnly?: boolean;
    sort?: "recent" | "worst" | "best";
    limit?: number;
    offset?: number;
  } = {}): Promise<LeaderboardResponse> => {
    const query = new URLSearchParams();
    if (params.day) query.set("day", params.day);
    if (params.scope) query.set("scope", params.scope);
    if (params.verifiedOnly !== undefined) {
      query.set("verified_only", String(params.verifiedOnly));
    }
    if (params.followingOnly) {
      query.set("following_only", "true");
    }
    if (params.sort) query.set("sort", params.sort);
    if (params.limit) query.set("limit", String(params.limit));
    if (params.offset !== undefined) query.set("offset", String(params.offset));
    const suffix = query.toString();
    return apiFetch<LeaderboardResponse>(
      `/api/v1/leaderboard/${suffix ? `?${suffix}` : ""}`,
      { auth: Boolean(params.followingOnly && getAccessToken()) },
    );
  },

  feed: (params: {
    day?: string;
    verifiedOnly?: boolean;
    sort?: "worst" | "best" | "recent";
    limit?: number;
    offset?: number;
  } = {}): Promise<FeedResponse> => {
    const query = new URLSearchParams();
    if (params.day) query.set("day", params.day);
    if (params.verifiedOnly) query.set("verified_only", "true");
    if (params.sort) query.set("sort", params.sort);
    if (params.limit) query.set("limit", String(params.limit));
    if (params.offset) query.set("offset", String(params.offset));
    const suffix = query.toString();
    return apiFetch<FeedResponse>(`/api/v1/pnl/feed${suffix ? `?${suffix}` : ""}`);
  },

  profile: (username: string): Promise<UserProfile> =>
    apiFetch<UserProfile>(`/api/v1/users/${encodeURIComponent(username)}`, {
      auth: Boolean(getAccessToken()),
    }),

  userCard: (username: string): Promise<UserCard> =>
    apiFetch<UserCard>(`/api/v1/users/${encodeURIComponent(username)}/card`, {
      auth: Boolean(getAccessToken()),
    }),

  userTradeBook: (
    username: string,
    params: { limit?: number; offset?: number } = {},
  ): Promise<import("@/lib/types").TradeBookResponse> => {
    const q = new URLSearchParams();
    if (params.limit) q.set("limit", String(params.limit));
    if (params.offset) q.set("offset", String(params.offset));
    const qs = q.toString();
    return apiFetch(`/api/v1/users/${encodeURIComponent(username)}/trade-book${qs ? `?${qs}` : ""}`);
  },

  followers: (
    username: string,
    limit = 50,
    offset = 0,
  ): Promise<FollowListResponse> =>
    apiFetch<FollowListResponse>(
      `/api/v1/users/${encodeURIComponent(username)}/followers?limit=${limit}&offset=${offset}`,
      { auth: Boolean(getAccessToken()) },
    ),

  following: (
    username: string,
    limit = 50,
    offset = 0,
  ): Promise<FollowListResponse> =>
    apiFetch<FollowListResponse>(
      `/api/v1/users/${encodeURIComponent(username)}/following?limit=${limit}&offset=${offset}`,
      { auth: Boolean(getAccessToken()) },
    ),

  follow: (username: string): Promise<FollowStatusResponse> =>
    apiFetch<FollowStatusResponse>(
      `/api/v1/users/${encodeURIComponent(username)}/follow`,
      { method: "POST", auth: true },
    ),

  unfollow: (username: string): Promise<FollowStatusResponse> =>
    apiFetch<FollowStatusResponse>(
      `/api/v1/users/${encodeURIComponent(username)}/follow`,
      { method: "DELETE", auth: true },
    ),

  /** Brokers the user can pick when publishing P&L. */
  supportedBrokers: (): Promise<BrokerOption[]> =>
    apiFetch<BrokerOption[]>("/api/v1/brokers/supported"),

  upiForUser: (username: string): Promise<UpiStatus> =>
    apiFetch<UpiStatus>(`/api/v1/users/${encodeURIComponent(username)}/qr`),

  tipIntent: (username: string, amount = 0): Promise<UpiIntent> =>
    apiFetch<UpiIntent>(
      `/api/v1/users/${encodeURIComponent(username)}/intent?amount=${amount}`,
    ),

  donateEligibility: (username: string): Promise<DonateEligibility> =>
    apiFetch<DonateEligibility>(
      `/api/v1/users/${encodeURIComponent(username)}/donate-eligible`,
    ),

  toggleReaction: (
    recordId: string,
    reactionType: string,
  ): Promise<ReactionSummary> =>
    apiFetch<ReactionSummary>(
      `/api/v1/pnl/records/${encodeURIComponent(recordId)}/reactions`,
      {
        method: "POST",
        body: { reaction_type: reactionType, client_id: getClientId() },
      },
    ),

  postReactions: (recordId: string): Promise<ReactionSummary> =>
    apiFetch<ReactionSummary>(
      `/api/v1/pnl/records/${encodeURIComponent(recordId)}/reactions`,
    ),

  toggleCumulativeReaction: (
    userId: string,
    reactionType: string,
  ): Promise<ReactionSummary> =>
    apiFetch<ReactionSummary>(
      `/api/v1/users/${encodeURIComponent(userId)}/reactions`,
      {
        method: "POST",
        body: { reaction_type: reactionType, client_id: getClientId() },
      },
    ),

  cumulativeReactions: (userId: string): Promise<ReactionSummary> =>
    apiFetch<ReactionSummary>(
      `/api/v1/users/${encodeURIComponent(userId)}/reactions`,
    ),

  batchReactions: async (
    recordIds: string[],
  ): Promise<Record<string, ReactionSummary>> => {
    if (!recordIds.length) return {};
    const res = await apiFetch<{
      reactions_by_record: Record<string, ReactionSummary>;
    }>("/api/v1/pnl/reactions/batch", {
      method: "POST",
      body: { record_ids: recordIds, client_id: getClientId() },
    });
    return res.reactions_by_record ?? {};
  },
};

// ---------------------------------------------------------------------------
// Authenticated data
// ---------------------------------------------------------------------------
export const userApi = {
  publishPnl: (input: {
    net_pnl: number;
    date?: string;
    notes?: string | null;
    trade_count?: number;
    win_rate?: number | null;
  }): Promise<PnLRecord> => apiFetch<PnLRecord>("/api/v1/pnl/", { method: "POST", body: input, auth: true }),

  publishHistory: (params: { limit?: number; offset?: number } = {}) => {
    const query = new URLSearchParams();
    if (params.limit) query.set("limit", String(params.limit));
    if (params.offset) query.set("offset", String(params.offset));
    const suffix = query.toString();
    return apiFetch<PublishHistoryResponse>(
      `/api/v1/pnl/history${suffix ? `?${suffix}` : ""}`,
      { auth: true },
    );
  },

  syncPnl: (broker?: string): Promise<VerifyPnlResponse> =>
    apiFetch<VerifyPnlResponse>(
      `/api/v1/pnl/sync${broker ? `?broker=${encodeURIComponent(broker)}` : ""}`,
      { method: "POST", auth: true },
    ),

  myRecords: (): Promise<PnLRecord[]> =>
    apiFetch<PnLRecord[]>("/api/v1/pnl/mine", { auth: true }),

  deleteRecord: (id: string) =>
    apiFetch<void>(`/api/v1/pnl/${id}`, { method: "DELETE", auth: true }),

  deleteBrokerFetch: (id: string) =>
    apiFetch<void>(`/api/v1/pnl/broker/${id}`, { method: "DELETE", auth: true }),

  brokerAuthorizeUrl: (
    broker: string,
  ): Promise<{ authorization_url: string; state: string; broker_name?: string }> =>
    apiFetch(
      `/api/v1/brokers/${encodeURIComponent(
        broker.toLowerCase(),
      )}/authorize?origin=${encodeURIComponent(
        typeof window === "undefined" ? "" : window.location.origin,
      )}`,
      { auth: true },
    ),

  brokerCallback: (
    broker: string,
    payload: { state: string; code?: string; request_token?: string },
  ) =>
    apiFetch(`/api/v1/brokers/${encodeURIComponent(broker.toLowerCase())}/callback`, {
      method: "POST",
      body: payload,
      auth: true,
    }),

  brokers: (): Promise<LinkedBroker[]> =>
    apiFetch<LinkedBroker[]>("/api/v1/brokers/", { auth: true }),

  unlinkBroker: (linkId: string) =>
    apiFetch<void>(`/api/v1/brokers/${linkId}`, { method: "DELETE", auth: true }),

  startHistoricalSync: (broker: string, days = 365): Promise<BrokerSyncJob> =>
    apiFetch<BrokerSyncJob>(
      `/api/v1/brokers/${encodeURIComponent(broker.toLowerCase())}/sync-history?days=${days}`,
      { method: "POST", auth: true },
    ),

  listSyncJobs: (): Promise<BrokerSyncJob[]> =>
    apiFetch<BrokerSyncJob[]>("/api/v1/brokers/sync-jobs", { auth: true }),

  getSyncJob: (jobId: string): Promise<BrokerSyncJob> =>
    apiFetch<BrokerSyncJob>(`/api/v1/brokers/sync-jobs/${jobId}`, { auth: true }),

  verifyUpi: (upiId: string): Promise<UpiVerifyResponse> =>
    apiFetch<UpiVerifyResponse>("/api/v1/upi/verify", {
      method: "POST",
      body: { upi_id: upiId },
      auth: true,
    }),

  upiStatus: (): Promise<UpiStatus> =>
    apiFetch<UpiStatus>("/api/v1/upi/status", { auth: true }),

  upiIntent: (amount = 0): Promise<UpiIntent> =>
    apiFetch<UpiIntent>(`/api/v1/upi/intent?amount=${amount}`, { auth: true }),
};

export interface AdminMetrics {
  date: string;
  is_market_open: boolean;
  simulation_enabled: boolean;
  daily: {
    total_users: number;
    new_real_users: number;
    total_posts: number;
    real_posts: number;
    real_manual_posts: number;
    real_verified_posts: number;
    simulated_posts: number;
  };
  cumulative: {
    total_users: number;
    total_real_users: number;
    total_simulated_users: number;
    total_posts: number;
    real_posts: number;
    real_manual_posts: number;
    real_verified_posts: number;
    simulated_posts: number;
  };
}

export interface AdminPosting {
  record_id: string;
  user_id: string;
  username: string;
  display_name: string;
  email: string;
  net_pnl: number;
  is_verified: boolean;
  source: string;
  broker_source?: string | null;
  has_manual_entry: boolean;
  manual_net_pnl?: number | null;
  trade_count: number;
  win_rate?: number | null;
  notes?: string | null;
  date: string;
  created_at: string;
  updated_at?: string | null;
  is_manual_blocked?: boolean;
}

export interface AdminUser {
  user_id: string;
  username: string;
  display_name: string;
  email: string;
  created_at: string;
  is_active: boolean;
  is_manual_blocked: boolean;
  is_verified_publisher: boolean;
  total_posts: number;
  manual_posts: number;
  verified_posts: number;
  last_post_date?: string | null;
}

export interface AdminSimulatedTrader {
  user_id: string;
  username: string;
  display_name: string;
  today_pnl: number | null;
  today_broker: string | null;
}

export interface AdminSimulatedPostResponse {
  success: boolean;
  is_update: boolean;
  record_id: string;
  user_id: string;
  username: string;
  display_name: string;
  net_pnl: number;
  broker_source: string;
  date: string;
}

export interface AdminSimulatedChatParticipant {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
}

export interface AdminSimulatedChatThread {
  conversation_id: string;
  real_user: AdminSimulatedChatParticipant;
  sim_user: AdminSimulatedChatParticipant;
  last_message_body: string;
  last_message_type: string;
  last_sender_is_sim: boolean;
  last_message_at: string;
  message_count: number;
}

export interface AdminSimulatedChatMessage {
  message_id: string;
  conversation_id: string;
  sender_id: string;
  sender_username: string;
  sender_display_name: string;
  sender_is_sim: boolean;
  body: string;
  message_type: string;
  media_url?: string | null;
  created_at: string;
}

export interface BurstTrade {
  record_id: string;
  username: string;
  display_name: string;
  net_pnl: number;
  trade_count: number;
  is_verified?: boolean;
  broker_source?: string | null;
  notes?: string | null;
  is_update?: boolean;
  date: string;
  created_at: string;
}

export interface BurstResponse {
  success: boolean;
  burst_count: number;
  trades: BurstTrade[];
  metrics: AdminMetrics;
}

export const adminApi = {
  login: (
    username: string,
    password: string,
  ): Promise<{ access_token: string; token_type: string; username: string }> =>
    apiFetch("/api/v1/admin/login", {
      method: "POST",
      body: { username, password },
    }),

  me: (token: string): Promise<{ username: string; role: string }> =>
    apiFetch("/api/v1/admin/me", {
      headers: { Authorization: `Bearer ${token}` },
    }),

  metrics: (token: string): Promise<AdminMetrics> =>
    apiFetch<AdminMetrics>("/api/v1/admin/metrics", {
      headers: { Authorization: `Bearer ${token}` },
    }),

  burst: (token: string, count: number): Promise<BurstResponse> =>
    apiFetch<BurstResponse>("/api/v1/admin/burst", {
      method: "POST",
      body: { count },
      headers: { Authorization: `Bearer ${token}` },
    }),

  createRandomUsers: (
    token: string,
    count: number,
  ): Promise<{ success: boolean; status: string; requested: number; message: string }> =>
    apiFetch("/api/v1/admin/create-random-users", {
      method: "POST",
      body: { count },
      headers: { Authorization: `Bearer ${token}` },
    }),

  toggleSimulation: (
    token: string,
    enabled: boolean,
  ): Promise<{ success: boolean; simulation_enabled: boolean }> =>
    apiFetch("/api/v1/admin/toggle-simulation", {
      method: "POST",
      body: { enabled },
      headers: { Authorization: `Bearer ${token}` },
    }),

  realPostings: (
    token: string,
    targetDate?: string,
    allTime = false,
  ): Promise<AdminPosting[]> => {
    const params = new URLSearchParams();
    if (targetDate) params.set("target_date", targetDate);
    if (allTime) params.set("all_time", "true");
    const qs = params.toString();
    return apiFetch<AdminPosting[]>(`/api/v1/admin/real-postings${qs ? `?${qs}` : ""}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  },

  deletePosting: (
    token: string,
    recordId: string,
  ): Promise<{
    success: boolean;
    deleted_record_id: string;
    metrics: AdminMetrics;
  }> =>
    apiFetch(`/api/v1/admin/postings/${recordId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }),

  realUsers: (token: string): Promise<AdminUser[]> =>
    apiFetch<AdminUser[]>("/api/v1/admin/real-users", {
      headers: { Authorization: `Bearer ${token}` },
    }),

  simulatedTraders: (token: string): Promise<AdminSimulatedTrader[]> =>
    apiFetch<AdminSimulatedTrader[]>("/api/v1/admin/simulated-traders", {
      headers: { Authorization: `Bearer ${token}` },
    }),

  createSimulatedPost: (
    token: string,
    payload: {
      user_id: string;
      net_pnl: number;
      broker: "upstox" | "angel_one" | "dhan";
    },
  ): Promise<AdminSimulatedPostResponse> =>
    apiFetch<AdminSimulatedPostResponse>("/api/v1/admin/simulated-post", {
      method: "POST",
      body: payload,
      headers: { Authorization: `Bearer ${token}` },
    }),

  simulatedChats: (token: string): Promise<AdminSimulatedChatThread[]> =>
    apiFetch<AdminSimulatedChatThread[]>("/api/v1/admin/simulated-chats", {
      headers: { Authorization: `Bearer ${token}` },
    }),

  simulatedChatMessages: (
    token: string,
    conversationId: string,
  ): Promise<AdminSimulatedChatMessage[]> =>
    apiFetch<AdminSimulatedChatMessage[]>(
      `/api/v1/admin/simulated-chats/${conversationId}/messages`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    ),

  replySimulatedChat: (
    token: string,
    conversationId: string,
    body: string,
  ): Promise<AdminSimulatedChatMessage> =>
    apiFetch<AdminSimulatedChatMessage>(
      `/api/v1/admin/simulated-chats/${conversationId}/reply`,
      {
        method: "POST",
        body: { body },
        headers: { Authorization: `Bearer ${token}` },
      },
    ),

  toggleUserManualBlock: (
    token: string,
    userId: string,
    blocked: boolean,
  ): Promise<{
    success: boolean;
    user_id: string;
    username: string;
    is_manual_blocked: boolean;
  }> =>
    apiFetch(`/api/v1/admin/users/${userId}/block-manual`, {
      method: "POST",
      body: { blocked },
      headers: { Authorization: `Bearer ${token}` },
    }),

  purgeSimulation: (
    token: string,
    confirm: boolean,
  ): Promise<{
    success: boolean;
    result: { deleted_records: number; deleted_users: number };
    metrics: AdminMetrics;
  }> =>
    apiFetch("/api/v1/admin/purge-simulation", {
      method: "POST",
      body: { confirm },
      headers: { Authorization: `Bearer ${token}` },
    }),
};

// ---------------------------------------------------------------------------
// Direct Messages & Social
// ---------------------------------------------------------------------------
export const messagesApi = {
  conversations: (limit = 40): Promise<ConversationListResponse> =>
    apiFetch<ConversationListResponse>(
      `/api/v1/messages/conversations?limit=${limit}`,
      { auth: true },
    ),

  unreadCount: (): Promise<{ unread_count: number }> =>
    apiFetch<{ unread_count: number }>("/api/v1/messages/unread-count", {
      auth: true,
    }),

  createGroup: (
    name: string,
    memberUsernames: string[],
  ): Promise<ConversationListResponse["conversations"][number]> =>
    apiFetch("/api/v1/messages/groups", {
      method: "POST",
      body: { name, member_usernames: memberUsernames },
      auth: true,
    }),

  conversationThread: (
    conversationId: string,
    limit = 40,
    before?: string,
  ): Promise<ConversationThreadResponse> => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (before) qs.set("before", before);
    return apiFetch<ConversationThreadResponse>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}?${qs.toString()}`,
      { auth: true },
    );
  },

  sendToConversation: (
    conversationId: string,
    input: {
      body?: string;
      message_type?: "text" | "image" | "video" | "pnl";
      media_url?: string;
      duration_sec?: number;
      pnl_record_id?: string;
      reply_to_id?: string;
      client_msg_id?: string;
    },
  ): Promise<DirectMessage> => {
    const { signal, cleanup } = sendTimeoutSignal(12_000);
    return apiFetch<DirectMessage>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}`,
      { method: "POST", body: input, auth: true, signal },
    ).finally(cleanup);
  },

  editMessage: (messageId: string, body: string): Promise<DirectMessage> =>
    apiFetch<DirectMessage>(`/api/v1/messages/${encodeURIComponent(messageId)}`, {
      method: "PATCH",
      body: { body },
      auth: true,
    }),

  deleteMessage: (messageId: string): Promise<{ status: string }> =>
    apiFetch<{ status: string }>(
      `/api/v1/messages/${encodeURIComponent(messageId)}`,
      { method: "DELETE", auth: true },
    ),

  markRead: (conversationId: string): Promise<{ status: string }> =>
    apiFetch<{ status: string }>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/read`,
      { method: "POST", auth: true },
    ),

  deleteConversation: (conversationId: string): Promise<{ status: string }> =>
    apiFetch<{ status: string }>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}`,
      { method: "DELETE", auth: true },
    ),

  leaveGroup: (conversationId: string): Promise<{ status: string }> =>
    apiFetch<{ status: string }>(
      `/api/v1/messages/conversations/${encodeURIComponent(conversationId)}/leave`,
      { method: "POST", auth: true },
    ),

  updateGroup: (
    conversationId: string,
    input: {
      name?: string;
      description?: string | null;
      avatar_url?: string | null;
      post_permission?: "everyone" | "admins" | "selected";
    },
  ): Promise<ConversationPreview> =>
    apiFetch<ConversationPreview>(
      `/api/v1/messages/groups/${encodeURIComponent(conversationId)}`,
      { method: "PATCH", body: input, auth: true },
    ),

  updateGroupMember: (
    conversationId: string,
    memberUserId: string,
    input: { role?: "admin" | "member"; can_send?: boolean },
  ): Promise<{ status: string; role: string; can_send: boolean }> =>
    apiFetch(
      `/api/v1/messages/groups/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: "PATCH", body: input, auth: true },
    ),

  removeGroupMember: (
    conversationId: string,
    memberUserId: string,
  ): Promise<{ status: string }> =>
    apiFetch(
      `/api/v1/messages/groups/${encodeURIComponent(conversationId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: "DELETE", auth: true },
    ),

  addGroupMember: (
    conversationId: string,
    username: string,
  ): Promise<{ status: string; username: string }> =>
    apiFetch(`/api/v1/messages/groups/${encodeURIComponent(conversationId)}/members`, {
      method: "POST",
      body: { username },
      auth: true,
    }),

  threadWith: (
    username: string,
    limit = 40,
    before?: string,
  ): Promise<ConversationThreadResponse> => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (before) qs.set("before", before);
    return apiFetch<ConversationThreadResponse>(
      `/api/v1/messages/with/${encodeURIComponent(username)}?${qs.toString()}`,
      { auth: true },
    );
  },

  sendTo: (
    username: string,
    bodyOrInput:
      | string
      | {
          body?: string;
          message_type?: "text" | "image" | "video";
          media_url?: string;
          duration_sec?: number;
          reply_to_id?: string;
          client_msg_id?: string;
        },
  ): Promise<DirectMessage> => {
    const payload =
      typeof bodyOrInput === "string" ? { body: bodyOrInput } : bodyOrInput;
    const { signal, cleanup } = sendTimeoutSignal(12_000);
    return apiFetch<DirectMessage>(
      `/api/v1/messages/with/${encodeURIComponent(username)}`,
      { method: "POST", body: payload, auth: true, signal },
    ).finally(cleanup);
  },
};

export const mediaApi = {
  async presignAndUpload(
    file: File,
    durationSec?: number,
  ): Promise<{ media_url: string; message_type: "image" | "video" }> {
    const presign = await apiFetch<MediaPresignResponse>("/api/v1/media/presign", {
      method: "POST",
      body: {
        filename: file.name,
        content_type: file.type,
        size_bytes: file.size,
        duration_sec: durationSec ?? null,
      },
      auth: true,
    });

    const uploadRes = await fetch(presign.upload_url, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!uploadRes.ok) {
      throw new Error("Failed to upload media to S3");
    }
    return { media_url: presign.media_url, message_type: presign.message_type };
  },
};

export function getChatWebSocketUrl(): string | null {
  const token = getAccessToken();
  if (!token) return null;
  const wsBase = API_BASE.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
  return `${wsBase}/api/v1/ws/chat?token=${encodeURIComponent(token)}`;
}

export const communitiesApi = {
  list: (): Promise<CommunityItem[]> =>
    apiFetch<CommunityItem[]>("/api/v1/communities", {
      auth: Boolean(getAccessToken()),
    }),

  detail: (communityId: string): Promise<CommunityDetail> =>
    apiFetch<CommunityDetail>(
      `/api/v1/communities/${encodeURIComponent(communityId)}`,
      { auth: Boolean(getAccessToken()) },
    ),

  create: (
    name: string,
    description?: string,
    avatarUrl?: string | null,
  ): Promise<CommunityItem> =>
    apiFetch<CommunityItem>("/api/v1/communities", {
      method: "POST",
      body: {
        name,
        description: description || null,
        avatar_url: avatarUrl || null,
      },
      auth: true,
    }),

  update: (
    communityId: string,
    input: { name?: string; description?: string | null; avatar_url?: string | null },
  ): Promise<CommunityItem> =>
    apiFetch<CommunityItem>(
      `/api/v1/communities/${encodeURIComponent(communityId)}`,
      { method: "PATCH", body: input, auth: true },
    ),

  join: (communityId: string): Promise<CommunityItem> =>
    apiFetch<CommunityItem>(
      `/api/v1/communities/${encodeURIComponent(communityId)}/join`,
      { method: "POST", auth: true },
    ),

  leave: (communityId: string): Promise<{ status: string }> =>
    apiFetch<{ status: string }>(
      `/api/v1/communities/${encodeURIComponent(communityId)}/leave`,
      { method: "POST", auth: true },
    ),

  updateMemberRole: (
    communityId: string,
    memberUserId: string,
    role: "admin" | "member",
  ): Promise<{ status: string; role: string }> =>
    apiFetch<{ status: string; role: string }>(
      `/api/v1/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: "PATCH", body: { role }, auth: true },
    ),

  removeMember: (
    communityId: string,
    memberUserId: string,
  ): Promise<{ status: string }> =>
    apiFetch<{ status: string }>(
      `/api/v1/communities/${encodeURIComponent(communityId)}/members/${encodeURIComponent(memberUserId)}`,
      { method: "DELETE", auth: true },
    ),

  createGroup: (
    communityId: string,
    name: string,
    postPermission: "everyone" | "admins" | "selected" = "everyone",
  ): Promise<CommunityGroup> =>
    apiFetch<CommunityGroup>(
      `/api/v1/communities/${encodeURIComponent(communityId)}/groups`,
      {
        method: "POST",
        body: { name, post_permission: postPermission },
        auth: true,
      },
    ),
};

export const socialApi = {
  search: (q: string, limit = 5): Promise<GlobalSearchResponse> =>
    apiFetch<GlobalSearchResponse>(
      `/api/v1/search?q=${encodeURIComponent(q)}&limit=${limit}`,
    ),

  notifications: (
    limit = 15,
  ): Promise<{ items: NotificationItem[]; unread_count: number }> =>
    apiFetch<{ items: NotificationItem[]; unread_count: number }>(
      `/api/v1/notifications?limit=${limit}`,
      { auth: true },
    ),

  markAllNotificationsRead: (): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>("/api/v1/notifications/read-all", {
      method: "POST",
      auth: true,
    }),

  comments: (recordId: string): Promise<PostComment[]> =>
    apiFetch<PostComment[]>(
      `/api/v1/pnl/${encodeURIComponent(recordId)}/comments`,
    ),

  addComment: (recordId: string, body: string): Promise<PostComment> =>
    apiFetch<PostComment>(
      `/api/v1/pnl/${encodeURIComponent(recordId)}/comments`,
      { method: "POST", body: { body }, auth: true },
    ),

  heartbeat: (): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>("/api/v1/presence/heartbeat", {
      method: "POST",
      auth: true,
    }),

  markOffline: (): void => {
    const token = getAccessToken();
    if (!token || typeof fetch === "undefined") return;
    void fetch(`${API_BASE}/api/v1/presence/offline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
      },
      keepalive: true,
    }).catch(() => {});
  },

  registerDeviceToken: (
    fcm_token: string,
    platform: "android" | "web" = "web",
  ): Promise<{ ok: boolean }> =>
    apiFetch<{ ok: boolean }>("/api/v1/social/device-tokens", {
      method: "POST",
      body: { fcm_token, platform },
      auth: true,
    }),

  presence: (
    username: string,
  ): Promise<{
    username: string;
    is_online: boolean;
    last_seen_at: string | null;
  }> =>
    apiFetch(`/api/v1/presence/${encodeURIComponent(username)}`),
};

