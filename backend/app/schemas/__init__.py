from __future__ import annotations

import uuid
from datetime import date as date_type
from datetime import datetime, timezone
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field, field_validator

from app.models import PnLSource


def _to_utc(value: datetime | None) -> datetime | None:
    """Timestamps are stored in UTC; SQLite drops the marker, so restore it.

    Without the offset a browser reads them as local time and shows a
    "last synced" that is hours off.
    """
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _validate_avatar_url(value: str | None) -> str | None:
    if value is None:
        return None
    clean = value.strip()
    if not clean:
        return None
    if not (clean.startswith("https://") or clean.startswith("http://")):
        raise ValueError("Avatar URL must start with http:// or https://")
    return clean


UtcDateTime = Annotated[datetime, BeforeValidator(_to_utc)]
SafeAvatarUrl = Annotated[str | None, BeforeValidator(_validate_avatar_url)]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --------------------------------------------------------------------------
# Auth
# --------------------------------------------------------------------------
class UserRegisterRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=2, max_length=64)

    @field_validator("password")
    @classmethod
    def _password_strength(cls, value: str) -> str:
        if not any(c.isalpha() for c in value):
            raise ValueError("Password must contain at least one letter")
        if not any(c.isdigit() for c in value):
            raise ValueError("Password must contain at least one number")
        return value


class UpdateProfileRequest(BaseModel):
    display_name: str | None = Field(default=None, min_length=2, max_length=64)
    bio: str | None = Field(default=None, max_length=280)
    avatar_url: SafeAvatarUrl = Field(default=None, max_length=1024)

    @field_validator("display_name")
    @classmethod
    def _clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        clean = value.strip()
        if len(clean) < 2:
            raise ValueError("Display name must be at least 2 characters")
        return clean


class ChangePasswordRequest(BaseModel):
    current_password: str | None = None
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _password_strength(cls, value: str) -> str:
        if not any(c.isalpha() for c in value):
            raise ValueError("Password must contain at least one letter")
        if not any(c.isdigit() for c in value):
            raise ValueError("Password must contain at least one number")
        return value


class UserLoginRequest(BaseModel):
    email: EmailStr
    password: str


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class VerifyOTPRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)


class ResetPasswordWithOTPRequest(BaseModel):
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6)
    new_password: str = Field(min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def _password_strength(cls, value: str) -> str:
        if not any(c.isalpha() for c in value):
            raise ValueError("Password must contain at least one letter")
        if not any(c.isdigit() for c in value):
            raise ValueError("Password must contain at least one number")
        return value


class RefreshRequest(BaseModel):
    """The refresh token travels in the body, never the query string."""

    refresh_token: str = Field(min_length=10, max_length=512)


class GoogleAuthRequest(BaseModel):
    credential: str = Field(description="Google ID Token JWT from Google Identity Services")


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    expires_in: int


class PublicUser(ORMModel):
    user_id: uuid.UUID
    display_name: str
    username: str
    bio: str | None = None
    avatar_seed: str = ""
    avatar_url: str | None = None
    created_at: UtcDateTime
    is_verified_publisher: bool = False
    trader_tag: str | None = None


class LinkedBrokerOut(ORMModel):
    link_id: uuid.UUID
    broker_name: str
    broker_legal_name: str | None = None
    is_active: bool
    last_synced_at: UtcDateTime | None = None
    created_at: UtcDateTime


class CurrentUser(PublicUser):
    email: EmailStr
    verified_upi_id: str | None = None
    upi_verification_status: str = "UNVERIFIED"
    upi_verified_name: str | None = None
    linked_brokers: list[LinkedBrokerOut] = Field(default_factory=list)
    has_upi_id: bool = False
    has_password: bool = True
    is_manual_blocked: bool = False


# --------------------------------------------------------------------------
# Brokers
# --------------------------------------------------------------------------
class BrokerLinkResponse(BaseModel):
    authorization_url: str
    state: str
    broker_name: str | None = None


class BrokerOptionOut(BaseModel):
    """A broker the user can pick when publishing P&L."""

    key: str
    name: str
    status: Literal["available", "coming_soon"]
    detail: str


class BrokerCallbackRequest(BaseModel):
    # Each broker sends a different one-time credential; the route validates
    # the one that belongs to the broker.
    code: str | None = None
    request_token: str | None = None
    auth_token: str | None = None
    state: str


class BrokerSyncJobOut(BaseModel):
    job_id: uuid.UUID
    broker_name: str
    status: str
    from_date: date_type
    to_date: date_type
    total_chunks: int
    completed_chunks: int
    trades_fetched: int
    days_synced: int
    message: str | None = None
    error_detail: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


# --------------------------------------------------------------------------
# P&L
# --------------------------------------------------------------------------
class PnLCreateRequest(BaseModel):
    # Manual posting is strictly restricted to +/- 99,99,999 INR (max 99.99 Lakhs)
    net_pnl: float = Field(ge=-9_999_999, le=9_999_999, description="Manual P&L restricted to +/- 99,99,999 INR")
    date: date_type | None = None
    notes: str | None = Field(default=None, max_length=280)
    trade_count: int = Field(default=0, ge=0, le=1_000)
    win_rate: float | None = Field(default=None, ge=0, le=100)

    @field_validator("net_pnl")
    @classmethod
    def _validate_net_pnl(cls, value: float) -> float:
        if value == 0:
            raise ValueError("P&L cannot be exactly zero")
        if value < -9_999_999 or value > 9_999_999:
            raise ValueError("Manual P&L must be between -₹99,99,999 and +₹99,99,999")
        return value


class TradeDetailItem(BaseModel):
    symbol: str
    qty: int
    buy_price: float
    sell_price: float
    pnl: float


class PnLRecordOut(ORMModel):
    record_id: uuid.UUID
    user_id: uuid.UUID
    date: date_type
    net_pnl: float
    is_verified: bool
    broker_source: str | None = None
    source: PnLSource
    trade_count: int = 0
    trade_details: list[TradeDetailItem] | None = None
    win_rate: float | None = None
    notes: str | None = None
    manual_net_pnl: float | None = None
    manual_trade_count: int = 0
    has_manual_entry: bool = False
    created_at: UtcDateTime
    reactions: dict[str, int] = Field(default_factory=dict)
    user_reactions: list[str] = Field(default_factory=list)
    comments_count: int = 0


class PublishItemOut(BaseModel):
    """One individual publish contributing to a day's total.

    Manual entries can be edited and deleted; broker fetches can only be
    deleted (the broker owns the figure). ``legacy`` covers an aggregate
    created before per-source rows existed; it is deletable.
    """

    kind: Literal["manual", "broker", "legacy"]
    id: uuid.UUID
    net_pnl: float
    notes: str | None = None
    trade_count: int = 0
    win_rate: float | None = None
    source: PnLSource
    broker_name: str | None = None
    created_at: UtcDateTime
    can_edit: bool
    can_delete: bool


class PublishDayOut(BaseModel):
    date: date_type
    net_pnl: float
    is_verified: bool
    broker_source: str | None = None
    trade_count: int = 0
    notes: str | None = None
    items: list[PublishItemOut] = Field(default_factory=list)


class PublishHistoryResponse(BaseModel):
    days: list[PublishDayOut]
    total: int
    has_more: bool


class PnLFeedEntry(BaseModel):
    record: PnLRecordOut
    user: PublicUser
    rank: int | None = None


class PnLFeedResponse(BaseModel):
    entries: list[PnLFeedEntry]
    total: int
    has_more: bool


class VerifyPnlResponse(BaseModel):
    status: str
    message: str
    record: PnLRecordOut | None = None
    broker_fetched_pnl: float | None = None
    broker_name: str | None = None


# --------------------------------------------------------------------------
# UPI
# --------------------------------------------------------------------------
class UpiVerifyRequest(BaseModel):
    upi_id: str = Field(min_length=3, max_length=128)
    broker_link_id: uuid.UUID | None = None

    @field_validator("upi_id")
    @classmethod
    def _normalize(cls, value: str) -> str:
        cleaned = value.strip().lower().replace(" ", "")
        if "@" not in cleaned:
            raise ValueError("UPI ID must look like name@bank")
        local, _, handle = cleaned.partition("@")
        if not local or not handle:
            raise ValueError("UPI ID must look like name@bank")
        return cleaned


class UpiVerifyResponse(BaseModel):
    status: str
    upi_id: str
    resolved_name: str | None = None
    can_tip: bool = False
    message: str


class UpiStatus(BaseModel):
    status: str
    upi_id: str | None = None
    resolved_name: str | None = None
    can_tip: bool = False


# --------------------------------------------------------------------------
# Leaderboard / sentiment
# --------------------------------------------------------------------------
class SentimentResponse(BaseModel):
    date: date_type
    net_pnl_total: float
    since_launch_net_pnl: float
    since_launch_verified_pnl: float = 0.0
    since_launch_date: date_type
    trader_count: int
    verified_net_pnl: float
    unverified_net_pnl: float
    verified_count: int
    unverified_count: int
    profitable_count: int
    losing_count: int
    average_pnl: float
    biggest_loss: float
    biggest_gain: float
    total_users_count: int = 0
    joined_today_count: int = 0
    pnl_delta_pct: float | None = None
    verified_delta_pct: float | None = None
    market_notice: str | None = None
    updated_at: UtcDateTime


class LeaderboardEntry(BaseModel):
    rank: int
    user: PublicUser
    net_pnl: float
    total_pnl: float = 0.0
    is_verified: bool
    broker_source: str | None = None
    trade_count: int = 0
    trade_details: list[TradeDetailItem] | None = None
    record_date: date_type
    created_at: UtcDateTime | None = None
    note: str | None = None
    record_id: uuid.UUID | None = None
    reactions: dict[str, int] = Field(default_factory=dict)
    user_reactions: list[str] = Field(default_factory=list)
    comments_count: int = 0


class ReactionToggleRequest(BaseModel):
    reaction_type: str
    client_id: str | None = None


class ReactionSummary(BaseModel):
    record_id: uuid.UUID | None = None
    user_id: uuid.UUID | None = None
    reactions: dict[str, int]
    user_reactions: list[str] = Field(default_factory=list)


class BatchReactionsRequest(BaseModel):
    record_ids: list[uuid.UUID]
    client_id: str | None = None


class BatchReactionsResponse(BaseModel):
    reactions_by_record: dict[str, ReactionSummary]


class LeaderboardResponse(BaseModel):
    entries: list[LeaderboardEntry]
    total: int
    scope: str


class DashboardSummaryResponse(BaseModel):
    sentiment: SentimentResponse
    all_time_top5: list[LeaderboardEntry]
    today_top5: list[LeaderboardEntry]
    feed: LeaderboardResponse


# --------------------------------------------------------------------------
# Profiles
# --------------------------------------------------------------------------
class PerformancePoint(BaseModel):
    date: date_type
    net_pnl: float
    is_verified: bool
    cumulative: float


class ProfileStats(BaseModel):
    total_records: int
    total_pnl: float
    verified_pnl: float = 0.0
    verified_records: int = 0
    best_day: float
    worst_day: float
    win_rate: float
    avg_trade_size: float
    max_drawdown: float
    volatility: float
    best_streak: int
    worst_streak: int
    consistency_score: float
    sharpe_like: float
    win_days: int = 0
    loss_days: int = 0


class UserProfileResponse(BaseModel):
    user: PublicUser
    stats: ProfileStats
    timeline: list[PerformancePoint]
    today: PnLRecordOut | None = None
    upi: UpiStatus
    linked_broker: LinkedBrokerOut | None = None
    can_tip: bool = False
    followers_count: int = 0
    following_count: int = 0
    is_following: bool = False


class FollowStatusResponse(BaseModel):
    is_following: bool
    followers_count: int
    following_count: int


class FollowUserOut(BaseModel):
    user_id: uuid.UUID
    username: str
    display_name: str
    avatar_seed: str = ""
    avatar_url: str | None = None
    bio: str | None = None
    created_at: UtcDateTime
    is_verified_publisher: bool = False
    trader_tag: str | None = None
    total_pnl: float = 0.0
    is_following: bool = False
    is_self: bool = False


class FollowListResponse(BaseModel):
    users: list[FollowUserOut]
    total: int
    has_more: bool = False


class UserCardResponse(BaseModel):
    user_id: uuid.UUID
    username: str
    display_name: str
    avatar_seed: str = ""
    avatar_url: str | None = None
    bio: str | None = None
    created_at: UtcDateTime
    is_verified_publisher: bool = False
    trader_tag: str | None = None
    total_pnl: float = 0.0
    today_pnl: float | None = None
    trade_count: int = 0
    followers_count: int = 0
    following_count: int = 0
    is_following: bool = False
    is_self: bool = False


class UpiIntentResponse(BaseModel):
    """A pure peer-to-peer UPI intent. We never touch the funds."""
    upi_id: str
    payee_name: str
    amount: float
    note: str
    intent_url: str


class DonateEligibility(BaseModel):
    """Whether a trader can receive a donation and where to send it."""

    eligible: bool
    upi_id: str | None = None
    resolved_name: str | None = None
    reason: str | None = None


class AdminUserPostingOut(BaseModel):
    record_id: uuid.UUID
    user_id: uuid.UUID
    username: str
    display_name: str
    email: str
    net_pnl: float
    is_verified: bool
    source: PnLSource
    broker_source: str | None = None
    has_manual_entry: bool = False
    manual_net_pnl: float | None = None
    trade_count: int = 0
    win_rate: float | None = None
    notes: str | None = None
    date: date_type
    created_at: UtcDateTime
    updated_at: UtcDateTime | None = None
    is_manual_blocked: bool = False


class AdminUserOut(BaseModel):
    user_id: uuid.UUID
    username: str
    display_name: str
    email: str
    created_at: UtcDateTime
    is_active: bool
    is_manual_blocked: bool
    is_verified_publisher: bool
    total_posts: int = 0
    manual_posts: int = 0
    verified_posts: int = 0
    last_post_date: date_type | None = None


class UserBlockManualRequest(BaseModel):
    blocked: bool


# --------------------------------------------------------------------------
# Direct Messaging, Group Chat, Media, Comments, Notifications & Search
# --------------------------------------------------------------------------
class MediaPresignRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=180)
    content_type: str = Field(min_length=3, max_length=80)
    size_bytes: int = Field(gt=0)
    duration_sec: int | None = Field(default=None, ge=0, le=60)


class MediaPresignResponse(BaseModel):
    upload_url: str
    media_url: str
    key: str
    message_type: str


class PnlMessageSnapshot(BaseModel):
    record_id: uuid.UUID
    date: date_type
    net_pnl: float
    is_verified: bool = False
    broker_source: str | None = None
    trade_count: int = 0
    trade_details: list[TradeDetailItem] | None = None
    notes: str | None = None


class PnlContributorStat(BaseModel):
    user_id: uuid.UUID
    username: str
    display_name: str
    avatar_seed: str
    avatar_url: str | None = None
    verified_pnl: float = 0.0
    total_pnl: float = 0.0
    shares_count: int = 0


class PnlAggregateStats(BaseModel):
    cumulative_verified_pnl: float = 0.0
    total_published_pnl: float = 0.0
    today_verified_pnl: float = 0.0
    verified_shares_count: int = 0
    total_shares_count: int = 0
    win_rate_pct: int = 0
    top_contributors: list[PnlContributorStat] = Field(default_factory=list)


class DirectMessageOut(BaseModel):
    message_id: uuid.UUID
    client_msg_id: str | None = None
    conversation_id: uuid.UUID
    sender_id: uuid.UUID
    sender_name: str | None = None
    sender_username: str | None = None
    recipient_id: uuid.UUID | None = None
    body: str = ""
    message_type: str = "text"
    media_url: str | None = None
    thumbnail_url: str | None = None
    duration_sec: int | None = None
    pnl_record_id: uuid.UUID | None = None
    pnl_data: PnlMessageSnapshot | None = None
    reply_to_id: uuid.UUID | None = None
    client_msg_id: str | None = Field(default=None, max_length=64)
    is_read: bool
    edited_at: UtcDateTime | None = None
    created_at: UtcDateTime


class DirectMessageUpdate(BaseModel):
    body: str = Field(min_length=1, max_length=1000)


class DirectMessageCreate(BaseModel):
    body: str = Field(default="", max_length=1000)
    message_type: str = Field(default="text", pattern="^(text|image|video|pnl)$")
    media_url: str | None = None
    thumbnail_url: str | None = None
    duration_sec: int | None = Field(default=None, ge=0, le=60)
    pnl_record_id: uuid.UUID | None = None
    reply_to_id: uuid.UUID | None = None
    client_msg_id: str | None = Field(default=None, max_length=64)


class GroupMemberOut(BaseModel):
    user: PublicUser
    role: str = "member"
    can_send: bool = True
    is_online: bool = False
    last_seen_at: UtcDateTime | None = None
    joined_at: UtcDateTime | None = None


class GroupCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    avatar_url: SafeAvatarUrl = Field(default=None, max_length=1024)
    member_usernames: list[str] = Field(default_factory=list, max_length=50)


class GroupUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=280)
    avatar_url: SafeAvatarUrl = Field(default=None, max_length=1024)
    post_permission: Literal["everyone", "admins", "selected"] | None = None


class GroupMemberUpdateRequest(BaseModel):
    role: Literal["admin", "member"] | None = None
    can_send: bool | None = None


class GroupAddMemberRequest(BaseModel):
    username: str = Field(min_length=1, max_length=64)


class ConversationPreviewOut(BaseModel):
    conversation_id: uuid.UUID
    type: str = "dm"
    name: str | None = None
    description: str | None = None
    avatar_url: str | None = None
    is_announcement: bool = False
    post_permission: str = "everyone"
    member_count: int = 2
    peer: PublicUser | None = None
    last_message: str | None = None
    last_sender_name: str | None = None
    last_message_at: UtcDateTime
    unread_count: int = 0
    is_online: bool = False
    last_seen_at: UtcDateTime | None = None
    cumulative_verified_pnl: float = 0.0
    verified_shares_count: int = 0


class ConversationListResponse(BaseModel):
    conversations: list[ConversationPreviewOut]
    total_unread: int = 0


class ConversationThreadResponse(BaseModel):
    conversation_id: uuid.UUID
    type: str = "dm"
    name: str | None = None
    description: str | None = None
    avatar_url: str | None = None
    is_announcement: bool = False
    post_permission: str = "everyone"
    can_current_user_send: bool = True
    is_current_user_admin: bool = False
    community_id: uuid.UUID | None = None
    created_at: UtcDateTime | None = None
    peer: PublicUser | None = None
    members: list[GroupMemberOut] = Field(default_factory=list)
    is_online: bool = False
    last_seen_at: UtcDateTime | None = None
    has_more: bool = False
    pnl_stats: PnlAggregateStats | None = None
    messages: list[DirectMessageOut]


class PostCommentOut(BaseModel):
    comment_id: uuid.UUID
    record_id: uuid.UUID
    user: PublicUser
    body: str
    created_at: UtcDateTime


class PostCommentCreate(BaseModel):
    body: str = Field(min_length=1, max_length=500)


class NotificationOut(BaseModel):
    notification_id: uuid.UUID
    type: str
    title: str
    body: str
    href: str | None = None
    is_read: bool
    created_at: UtcDateTime


class NotificationListResponse(BaseModel):
    items: list[NotificationOut]
    unread_count: int = 0


class SearchPostResult(BaseModel):
    record_id: uuid.UUID
    username: str
    display_name: str
    net_pnl: float
    notes: str | None = None
    date: date_type


class GlobalSearchResponse(BaseModel):
    traders: list[PublicUser]
    posts: list[SearchPostResult]


class CommunityGroupOut(BaseModel):
    conversation_id: uuid.UUID
    name: str
    avatar_url: str | None = None
    member_count: int = 1
    is_announcement: bool = False
    post_permission: str = "everyone"
    cumulative_verified_pnl: float = 0.0
    verified_shares_count: int = 0


class CommunityMemberOut(BaseModel):
    user: PublicUser
    role: str = "member"
    joined_at: UtcDateTime


class CommunityOut(BaseModel):
    community_id: uuid.UUID
    name: str
    description: str | None = None
    avatar_url: str | None = None
    member_count: int = 1
    is_member: bool = False
    is_admin: bool = False
    cumulative_verified_pnl: float = 0.0
    verified_shares_count: int = 0
    groups: list[CommunityGroupOut] = Field(default_factory=list)
    created_at: UtcDateTime


class CommunityDetailOut(CommunityOut):
    members: list[CommunityMemberOut] = Field(default_factory=list)
    pnl_stats: PnlAggregateStats | None = None


class CommunityCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=280)
    avatar_url: SafeAvatarUrl = Field(default=None, max_length=1024)


class CommunityUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    description: str | None = Field(default=None, max_length=280)
    avatar_url: SafeAvatarUrl = Field(default=None, max_length=1024)


class CommunityGroupCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    avatar_url: SafeAvatarUrl = Field(default=None, max_length=1024)
    post_permission: Literal["everyone", "admins", "selected"] = "everyone"


class CommunityMemberRoleRequest(BaseModel):
    role: Literal["admin", "member"]

