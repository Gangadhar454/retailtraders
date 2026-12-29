export type BrokerName = "Upstox" | "Zerodha" | "Angel One";

export interface PublicUser {
  user_id: string;
  display_name: string;
  username: string;
  bio: string | null;
  avatar_seed: string;
  avatar_url?: string | null;
  created_at: string;
  is_verified_publisher: boolean;
  trader_tag?: string | null;
}

export interface LinkedBroker {
  link_id: string;
  broker_name: string;
  broker_legal_name: string | null;
  is_active: boolean;
  last_synced_at: string | null;
  created_at: string;
}

export interface BrokerOption {
  key: string;
  name: string;
  status: "available" | "coming_soon";
  detail: string;
}

export interface CurrentUser extends PublicUser {
  email: string;
  verified_upi_id: string | null;
  upi_verification_status: "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";
  upi_verified_name: string | null;
  linked_brokers: LinkedBroker[];
  has_upi_id: boolean;
  has_password?: boolean;
  is_manual_blocked?: boolean;
}

export interface TokenPair {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
}

export type ReactionType = "clap" | "healing";

export interface ReactionSummary {
  record_id?: string | null;
  user_id?: string | null;
  reactions: Record<string, number>;
  user_reactions: string[];
}

export interface TradeDetailItem {
  symbol: string;
  qty: number;
  buy_price: number;
  sell_price: number;
  pnl: number;
}

export interface PnLRecord {
  record_id: string;
  user_id: string;
  date: string;
  net_pnl: number;
  total_pnl?: number;
  is_verified: boolean;
  broker_source: string | null;
  source: "MANUAL" | "UPSTOX" | "ZERODHA" | "ANGEL_ONE";
  trade_count: number;
  trade_details?: TradeDetailItem[] | null;
  win_rate: number | null;
  notes: string | null;
  manual_net_pnl?: number | null;
  manual_trade_count?: number;
  has_manual_entry?: boolean;
  created_at: string;
  reactions?: Record<string, number>;
  user_reactions?: string[];
  comments_count?: number;
}

export interface PublishItem {
  kind: "manual" | "broker" | "legacy";
  id: string;
  net_pnl: number;
  total_pnl?: number;
  notes: string | null;
  trade_count: number;
  win_rate: number | null;
  source: "MANUAL" | "UPSTOX" | "ZERODHA" | "ANGEL_ONE";
  broker_name: string | null;
  created_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface PublishDay {
  date: string;
  net_pnl: number;
  total_pnl?: number;
  is_verified: boolean;
  broker_source: string | null;
  trade_count: number;
  notes: string | null;
  items: PublishItem[];
}

export interface PublishHistoryResponse {
  days: PublishDay[];
  total: number;
  has_more: boolean;
}

export interface FeedEntry {
  record: PnLRecord;
  user: PublicUser;
  rank: number | null;
}

export interface FeedResponse {
  entries: FeedEntry[];
  total: number;
  has_more: boolean;
}

export interface Sentiment {
  date: string;
  net_pnl_total: number;
  since_launch_net_pnl: number;
  since_launch_verified_pnl?: number;
  since_launch_date: string;
  trader_count: number;
  verified_net_pnl: number;
  unverified_net_pnl: number;
  verified_count: number;
  unverified_count: number;
  profitable_count: number;
  losing_count: number;
  average_pnl: number;
  biggest_loss: number;
  biggest_gain: number;
  total_users_count?: number;
  joined_today_count?: number;
  pnl_delta_pct?: number | null;
  verified_delta_pct?: number | null;
  market_notice?: string | null;
  updated_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  user: PublicUser;
  net_pnl: number;
  total_pnl?: number;
  is_verified: boolean;
  broker_source: string | null;
  trade_count: number;
  trade_details?: TradeDetailItem[] | null;
  record_date: string;
  created_at?: string | null;
  note: string | null;
  record_id?: string | null;
  reactions?: Record<string, number>;
  user_reactions?: string[];
  comments_count?: number;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  total: number;
  scope: string;
}

export interface DashboardSummaryResponse {
  sentiment: Sentiment;
  all_time_top5: LeaderboardEntry[];
  today_top5: LeaderboardEntry[];
  feed: LeaderboardResponse;
}

export interface UpiStatus {
  status: "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";
  upi_id: string | null;
  resolved_name: string | null;
  can_tip: boolean;
}

export interface UpiVerifyResponse {
  status: string;
  upi_id: string;
  resolved_name: string | null;
  can_tip: boolean;
  message: string;
}

export interface UpiIntent {
  upi_id: string;
  payee_name: string;
  amount: number;
  note: string;
  intent_url: string;
}

export interface ProfileStats {
  total_records: number;
  total_pnl: number;
  verified_pnl: number;
  verified_records?: number;
  best_day: number;
  worst_day: number;
  win_rate: number;
  avg_trade_size: number;
  max_drawdown: number;
  volatility: number;
  best_streak: number;
  worst_streak: number;
  consistency_score: number;
  sharpe_like: number;
  win_days?: number;
  loss_days?: number;
}

export interface PerformancePoint {
  date: string;
  net_pnl: number;
  total_pnl?: number;
  is_verified: boolean;
  cumulative: number;
}

export interface BrokerSyncJob {
  job_id: string;
  broker_name: string;
  status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | string;
  from_date: string;
  to_date: string;
  total_chunks: number;
  completed_chunks: number;
  trades_fetched: number;
  days_synced: number;
  message: string | null;
  error_detail: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface UserProfile {
  user: PublicUser;
  stats: ProfileStats;
  timeline: PerformancePoint[];
  today: PnLRecord | null;
  upi: UpiStatus;
  linked_broker: LinkedBroker | null;
  can_tip: boolean;
  followers_count?: number;
  following_count?: number;
  is_following?: boolean;
}

export interface UserCard {
  user_id: string;
  username: string;
  display_name: string;
  avatar_seed: string;
  avatar_url?: string | null;
  bio: string | null;
  created_at: string;
  is_verified_publisher: boolean;
  trader_tag?: string | null;
  total_pnl: number;
  today_pnl?: number | null;
  trade_count: number;
  followers_count: number;
  following_count: number;
  is_following: boolean;
  is_self: boolean;
}

export interface FollowStatusResponse {
  is_following: boolean;
  followers_count: number;
  following_count: number;
}

export interface FollowUser {
  user_id: string;
  username: string;
  display_name: string;
  avatar_seed: string;
  avatar_url?: string | null;
  bio: string | null;
  created_at: string;
  is_verified_publisher: boolean;
  trader_tag?: string | null;
  total_pnl: number;
  is_following: boolean;
  is_self: boolean;
}

export interface FollowListResponse {
  users: FollowUser[];
  total: number;
  has_more: boolean;
}

export interface VerifyPnlResponse {
  status: string;
  message: string;
  record: PnLRecord | null;
  broker_fetched_pnl: number | null;
  broker_name: string | null;
}

export interface DonateEligibility {
  eligible: boolean;
  upi_id: string | null;
  resolved_name: string | null;
  reason: string | null;
}

export interface PnlMessageSnapshot {
  record_id: string;
  date: string;
  net_pnl: number;
  is_verified: boolean;
  broker_source?: string | null;
  trade_count: number;
  trade_details?: TradeDetailItem[] | null;
  notes?: string | null;
}

export interface TradeBookEntry {
  record_id: string;
  date: string;
  net_pnl: number;
  broker_source: string | null;
  trade_count: number;
  trade_details: TradeDetailItem[];
}

export interface TradeBookResponse {
  since_date: string;
  total: number;
  has_more: boolean;
  entries: TradeBookEntry[];
}

export interface PnlContributorStat {
  user_id: string;
  username: string;
  display_name: string;
  avatar_seed: string;
  avatar_url?: string | null;
  verified_pnl: number;
  total_pnl: number;
  shares_count: number;
}

export interface PnlAggregateStats {
  cumulative_verified_pnl: number;
  total_published_pnl: number;
  today_verified_pnl: number;
  verified_shares_count: number;
  total_shares_count: number;
  win_rate_pct: number;
  top_contributors: PnlContributorStat[];
}

export interface DirectMessage {
  message_id: string;
  client_msg_id?: string | null;
  conversation_id: string;
  sender_id: string;
  sender_name?: string | null;
  sender_username?: string | null;
  recipient_id?: string | null;
  body: string;
  message_type?: "text" | "image" | "video" | "pnl";
  media_url?: string | null;
  thumbnail_url?: string | null;
  duration_sec?: number | null;
  pnl_record_id?: string | null;
  pnl_data?: PnlMessageSnapshot | null;
  reply_to_id?: string | null;
  is_read: boolean;
  edited_at?: string | null;
  created_at: string;
  client_status?: "sending" | "failed";
}

export interface GroupMember {
  user: PublicUser;
  role: string;
  can_send?: boolean;
  is_online: boolean;
  last_seen_at?: string | null;
  joined_at?: string | null;
}

export interface ConversationPreview {
  conversation_id: string;
  type?: "dm" | "group";
  name?: string | null;
  description?: string | null;
  avatar_url?: string | null;
  is_announcement?: boolean;
  post_permission?: "everyone" | "admins" | "selected";
  member_count?: number;
  peer?: PublicUser | null;
  last_message: string | null;
  last_sender_name?: string | null;
  last_message_at: string;
  unread_count: number;
  is_online?: boolean;
  last_seen_at?: string | null;
  cumulative_verified_pnl?: number;
  verified_shares_count?: number;
}

export interface ConversationListResponse {
  conversations: ConversationPreview[];
  total_unread: number;
}

export interface ConversationThreadResponse {
  conversation_id: string;
  type?: "dm" | "group";
  name?: string | null;
  description?: string | null;
  avatar_url?: string | null;
  is_announcement?: boolean;
  post_permission?: "everyone" | "admins" | "selected";
  can_current_user_send?: boolean;
  is_current_user_admin?: boolean;
  community_id?: string | null;
  created_at?: string | null;
  peer?: PublicUser | null;
  members?: GroupMember[];
  is_online?: boolean;
  last_seen_at?: string | null;
  has_more?: boolean;
  pnl_stats?: PnlAggregateStats | null;
  messages: DirectMessage[];
}

export interface MediaPresignResponse {
  upload_url: string;
  media_url: string;
  key: string;
  message_type: "image" | "video";
}

export interface CommunityGroup {
  conversation_id: string;
  name: string;
  avatar_url?: string | null;
  member_count: number;
  is_announcement?: boolean;
  post_permission?: "everyone" | "admins" | "selected";
  cumulative_verified_pnl?: number;
  verified_shares_count?: number;
}

export interface CommunityMember {
  user: PublicUser;
  role: string;
  joined_at: string;
}

export interface CommunityItem {
  community_id: string;
  name: string;
  description: string | null;
  avatar_url?: string | null;
  member_count: number;
  is_member: boolean;
  is_admin: boolean;
  cumulative_verified_pnl?: number;
  verified_shares_count?: number;
  groups: CommunityGroup[];
  created_at: string;
}

export interface CommunityDetail extends CommunityItem {
  members: CommunityMember[];
  pnl_stats?: PnlAggregateStats | null;
}

export interface PostComment {
  comment_id: string;
  record_id: string;
  user: PublicUser;
  body: string;
  created_at: string;
}

export interface NotificationItem {
  notification_id: string;
  type: string;
  title: string;
  body: string;
  href: string | null;
  is_read: boolean;
  created_at: string;
}

export interface GlobalSearchResponse {
  traders: PublicUser[];
  posts: {
    record_id: string;
    username: string;
    display_name: string;
    net_pnl: number;
    notes: string | null;
    date: string;
  }[];
}
