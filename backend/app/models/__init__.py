from __future__ import annotations

import enum
import uuid
from datetime import datetime, date, timezone

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Double,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from sqlalchemy.types import TypeDecorator

from app.core.database import Base
from app.core.security import decrypt_token, encrypt_token


class EncryptedText(TypeDecorator):
    """Stores text encrypted at rest with Fernet symmetric encryption (AES-128-CBC + HMAC-SHA256).

    Decodes transparently on read. Backwards compatible with unencrypted legacy rows.
    """

    impl = Text
    cache_ok = True

    def process_bind_param(self, value: str | None, dialect: Any) -> str | None:
        if value is None:
            return None
        return encrypt_token(value)

    def process_result_value(self, value: str | None, dialect: Any) -> str | None:
        if value is None:
            return None
        return decrypt_token(value)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class BrokerName(str, enum.Enum):
    UPSTOX = "Upstox"
    ZERODHA = "Zerodha"
    ANGEL_ONE = "Angel One"
    DHAN = "Dhan"


class PnLSource(str, enum.Enum):
    MANUAL = "MANUAL"
    UPSTOX = "UPSTOX"
    ZERODHA = "ZERODHA"
    ANGEL_ONE = "ANGEL_ONE"
    DHAN = "DHAN"


class User(Base):
    __tablename__ = "users"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True)
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    display_name: Mapped[str] = mapped_column(String(64), index=True)
    username: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    google_id: Mapped[str | None] = mapped_column(
        String(128), unique=True, index=True, nullable=True
    )
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)

    verified_upi_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    upi_verified_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    upi_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    upi_verification_status: Mapped[str] = mapped_column(
        String(24), default="UNVERIFIED"
    )  # UNVERIFIED | PENDING | VERIFIED | REJECTED

    avatar_seed: Mapped[str] = mapped_column(String(16), default="")
    bio: Mapped[str | None] = mapped_column(String(280), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )
    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    is_manual_blocked: Mapped[bool] = mapped_column(Boolean, default=False)
    trader_tag: Mapped[str | None] = mapped_column(String(32), nullable=True)
    trader_tag_updated_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    trader_tag_pending: Mapped[str | None] = mapped_column(String(32), nullable=True)
    trader_tag_session_count: Mapped[int] = mapped_column(Integer, default=0)

    linked_brokers: Mapped[list[LinkedBroker]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )
    pnl_records: Mapped[list[PnLRecord]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )
    broker_pnl_daily: Mapped[list[BrokerPnLDaily]] = relationship(
        back_populates="user", cascade="all, delete-orphan", lazy="selectin"
    )
    following_links: Mapped[list[UserFollow]] = relationship(
        "UserFollow", foreign_keys="UserFollow.follower_id", back_populates="follower", cascade="all, delete-orphan"
    )
    follower_links: Mapped[list[UserFollow]] = relationship(
        "UserFollow", foreign_keys="UserFollow.following_id", back_populates="following", cascade="all, delete-orphan"
    )


class LinkedBroker(Base):
    __tablename__ = "linked_brokers"
    __table_args__ = (
        UniqueConstraint(
            "broker_name",
            "broker_user_id",
            name="uq_linked_brokers_broker_uid",
        ),
    )

    link_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    broker_name: Mapped[str] = mapped_column(
        Enum(BrokerName, name="broker_name_enum"), default=BrokerName.UPSTOX
    )
    broker_legal_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    broker_user_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    auth_token: Mapped[str | None] = mapped_column(EncryptedText, nullable=True)
    refresh_token: Mapped[str | None] = mapped_column(EncryptedText, nullable=True)
    token_expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    scopes: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    user: Mapped[User] = relationship(back_populates="linked_brokers")

    __table_args__ = (
        UniqueConstraint("user_id", "broker_name", name="uq_user_broker"),
    )


class PnLRecord(Base):
    __tablename__ = "pnl_records"

    record_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date] = mapped_column(Date, index=True)
    net_pnl: Mapped[float] = mapped_column(Double)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    broker_source: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source: Mapped[str] = mapped_column(
        Enum(PnLSource, name="pnl_source_enum"), default=PnLSource.MANUAL
    )
    trade_count: Mapped[int] = mapped_column(Integer, default=0)
    trade_details: Mapped[list[dict[str, object]] | None] = mapped_column(JSON, nullable=True)
    win_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    notes: Mapped[str | None] = mapped_column(String(280), nullable=True)
    shareable_image_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Manually entered P&L for the day (overrides previous manual entry).
    manual_net_pnl: Mapped[float | None] = mapped_column(Double, nullable=True)
    # Trade count of the manual entry, kept separate from broker-fetched trades.
    manual_trade_count: Mapped[int] = mapped_column(Integer, default=0)
    # True when the user has made a manual entry for this day. Makes the
    # record unverified even if broker-fetched P&L also exists.
    has_manual_entry: Mapped[bool] = mapped_column(Boolean, default=False)
    is_simulated: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    user: Mapped[User] = relationship(back_populates="pnl_records")
    reaction_rows: Mapped[list[PostReaction]] = relationship(
        "PostReaction", back_populates="pnl_record", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("user_id", "date", name="uq_user_pnl_date"),
        Index("ix_pnl_date_verified", "date", "is_verified"),
    )


class BrokerPnLDaily(Base):
    """One row per user per date per broker — each broker's fetched P&L stored
    separately so the daily post can be recomputed as the sum of all sources."""

    __tablename__ = "broker_pnl_daily"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    date: Mapped[date] = mapped_column(Date, index=True)
    broker_name: Mapped[str] = mapped_column(
        Enum(BrokerName, name="broker_name_enum"), nullable=False
    )
    net_pnl: Mapped[float] = mapped_column(Double, default=0.0)
    trade_count: Mapped[int] = mapped_column(Integer, default=0)
    trade_details: Mapped[list[dict[str, object]] | None] = mapped_column(JSON, nullable=True)
    win_rate: Mapped[float | None] = mapped_column(Float, nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    user: Mapped[User] = relationship(back_populates="broker_pnl_daily")

    __table_args__ = (
        UniqueConstraint("user_id", "date", "broker_name", name="uq_broker_pnl_daily"),
    )


class BrokerTradeLeg(Base):
    """Immutable, deduplicated raw trade leg (or pre-matched closed leg) fetched
    from a broker's historical tradebook / P&L API."""

    __tablename__ = "broker_trade_legs"

    leg_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    broker_name: Mapped[str] = mapped_column(
        Enum(BrokerName, name="broker_name_enum"), nullable=False
    )
    broker_account_id: Mapped[str] = mapped_column(String(64), default="")
    dedup_key: Mapped[str] = mapped_column(String(64), nullable=False)
    exchange_trade_id: Mapped[str | None] = mapped_column(String(128), nullable=True)

    security_id: Mapped[str] = mapped_column(String(64), nullable=False)
    symbol: Mapped[str] = mapped_column(String(64), nullable=False)
    exchange_segment: Mapped[str] = mapped_column(String(32), default="NSE_EQ")
    product_type: Mapped[str] = mapped_column(String(32), default="CNC")
    side: Mapped[str] = mapped_column(String(8), nullable=False)  # BUY | SELL | CLOSED
    quantity: Mapped[int] = mapped_column(Integer, default=0)
    price: Mapped[float] = mapped_column(Double, default=0.0)
    sell_price: Mapped[float | None] = mapped_column(Double, nullable=True)

    traded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    trade_date: Mapped[date] = mapped_column(Date, index=True)
    entry_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    realized_pnl: Mapped[float | None] = mapped_column(Double, nullable=True)
    raw_payload: Mapped[dict[str, object] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    __table_args__ = (
        UniqueConstraint(
            "user_id",
            "broker_name",
            "broker_account_id",
            "dedup_key",
            name="uq_broker_trade_leg_dedup",
        ),
        Index("ix_trade_legs_user_broker_date", "user_id", "broker_name", "trade_date"),
    )


class BrokerSyncJob(Base):
    """Tracks async 1-year historical tradebook sync jobs so API requests
    return immediately (202 Accepted) and never hit HTTP timeouts."""

    __tablename__ = "broker_sync_jobs"

    job_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    broker_name: Mapped[str] = mapped_column(
        Enum(BrokerName, name="broker_name_enum"), nullable=False
    )
    status: Mapped[str] = mapped_column(String(24), default="QUEUED", index=True)
    from_date: Mapped[date] = mapped_column(Date, nullable=False)
    to_date: Mapped[date] = mapped_column(Date, nullable=False)
    total_chunks: Mapped[int] = mapped_column(Integer, default=12)
    completed_chunks: Mapped[int] = mapped_column(Integer, default=0)
    trades_fetched: Mapped[int] = mapped_column(Integer, default=0)
    days_synced: Mapped[int] = mapped_column(Integer, default=0)
    message: Mapped[str | None] = mapped_column(String(280), nullable=True)
    error_detail: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class OAuthState(Base):
    """Short-lived CSRF nonces for the broker OAuth dance."""

    __tablename__ = "oauth_states"

    state: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    redirect_to: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )


class UpiVerification(Base):
    """Audit trail of penny-drop attempts against a UPI ID."""

    __tablename__ = "upi_verifications"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    upi_id: Mapped[str] = mapped_column(String(128))
    provider: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(24))
    resolved_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    reference_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )

class PasswordResetOTP(Base):
    """Stores short-lived 6-digit OTPs for password reset."""

    __tablename__ = "password_reset_otps"

    otp_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    otp_hash: Mapped[str] = mapped_column(String(128))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    is_used: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )

    user: Mapped[User] = relationship()


class PostReaction(Base):
    """Emoji reactions on posts (thumbsup, heart, wow, sad, care).
    Anonymous visitors can react without logging in using a persistent client_id.
    """

    __tablename__ = "post_reactions"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    record_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("pnl_records.record_id", ondelete="CASCADE"), index=True
    )
    reaction_type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    client_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    pnl_record: Mapped[PnLRecord] = relationship("PnLRecord", back_populates="reaction_rows")

    __table_args__ = (
        UniqueConstraint("record_id", "client_id", "reaction_type", name="uq_post_reaction_client"),
        Index("ix_post_reactions_record_type", "record_id", "reaction_type"),
    )


class UserFollow(Base):
    """Trader follow relationship (follower follows following)."""

    __tablename__ = "user_follows"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    follower_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    following_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    follower: Mapped[User] = relationship(
        "User", foreign_keys=[follower_id], back_populates="following_links"
    )
    following: Mapped[User] = relationship(
        "User", foreign_keys=[following_id], back_populates="follower_links"
    )

    __table_args__ = (
        UniqueConstraint("follower_id", "following_id", name="uq_user_follows"),
        Index("ix_user_follows_follower_created", "follower_id", "created_at"),
        Index("ix_user_follows_following_created", "following_id", "created_at"),
    )


class LeaderboardReaction(Base):
    """Emoji reactions on a trader's cumulative standing in the Hall of Pain / Leaderboard.
    Anonymous visitors can react without logging in using a persistent client_id.
    """

    __tablename__ = "leaderboard_reactions"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    reaction_type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    client_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    user: Mapped[User] = relationship("User")

    __table_args__ = (
        UniqueConstraint("user_id", "client_id", "reaction_type", name="uq_leaderboard_reaction_client"),
        Index("ix_leaderboard_reactions_user_type", "user_id", "reaction_type"),
    )


class Conversation(Base):
    """Direct-message or group-chat conversation."""

    __tablename__ = "conversations"

    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    type: Mapped[str] = mapped_column(String(16), default="dm", index=True)  # dm | group
    name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    description: Mapped[str | None] = mapped_column(String(280), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_announcement: Mapped[bool] = mapped_column(Boolean, default=False)
    post_permission: Mapped[str] = mapped_column(String(24), default="everyone")  # everyone | admins | selected
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="SET NULL"), nullable=True
    )
    community_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("communities.community_id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    user1_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True, nullable=True
    )
    user2_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True, nullable=True
    )
    user1_deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    user2_deleted_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_message_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    user1: Mapped[User | None] = relationship("User", foreign_keys=[user1_id])
    user2: Mapped[User | None] = relationship("User", foreign_keys=[user2_id])
    members: Mapped[list[ConversationMember]] = relationship(
        "ConversationMember", back_populates="conversation", cascade="all, delete-orphan"
    )
    messages: Mapped[list[DirectMessage]] = relationship(
        "DirectMessage", back_populates="conversation", cascade="all, delete-orphan"
    )

    __table_args__ = (
        UniqueConstraint("user1_id", "user2_id", name="uq_conversation_pair"),
    )


class ConversationMember(Base):
    """Participant in a group (or DM) conversation."""

    __tablename__ = "conversation_members"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("conversations.conversation_id", ondelete="CASCADE"),
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(16), default="member")  # admin | member
    can_send: Mapped[bool] = mapped_column(Boolean, default=True)
    hidden_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_read_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    conversation: Mapped[Conversation] = relationship("Conversation", back_populates="members")
    user: Mapped[User] = relationship("User")

    __table_args__ = (
        UniqueConstraint("conversation_id", "user_id", name="uq_conv_member"),
    )


class DirectMessage(Base):
    """Individual text, image, or 1-minute video message inside a conversation."""

    __tablename__ = "direct_messages"
    __table_args__ = (
        UniqueConstraint("sender_id", "client_msg_id", name="uq_dm_sender_client_msg_id"),
    )

    message_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    client_msg_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("conversations.conversation_id", ondelete="CASCADE"),
        index=True,
    )
    sender_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    recipient_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True, nullable=True
    )
    body: Mapped[str] = mapped_column(String(1000), default="")
    message_type: Mapped[str] = mapped_column(String(16), default="text")  # text | image | video | pnl
    media_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    thumbnail_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    duration_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)
    pnl_record_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("pnl_records.record_id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    pnl_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    reply_to_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )

    conversation: Mapped[Conversation] = relationship("Conversation", back_populates="messages")
    sender: Mapped[User] = relationship("User", foreign_keys=[sender_id])
    recipient: Mapped[User | None] = relationship("User", foreign_keys=[recipient_id])


class Community(Base):
    """WhatsApp-style Community hub grouping multiple topic chats & announcements."""

    __tablename__ = "communities"

    community_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(80), index=True)
    description: Mapped[str | None] = mapped_column(String(280), nullable=True)
    avatar_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )

    members: Mapped[list[CommunityMember]] = relationship(
        "CommunityMember", back_populates="community", cascade="all, delete-orphan"
    )
    groups: Mapped[list[Conversation]] = relationship("Conversation")


class CommunityMember(Base):
    """Membership in a WhatsApp-style Community."""

    __tablename__ = "community_members"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    community_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("communities.community_id", ondelete="CASCADE"),
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    role: Mapped[str] = mapped_column(String(16), default="member")  # admin | member
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow
    )

    community: Mapped[Community] = relationship("Community", back_populates="members")
    user: Mapped[User] = relationship("User")

    __table_args__ = (
        UniqueConstraint("community_id", "user_id", name="uq_community_member"),
    )


class PostComment(Base):
    """User comments on a published PnLRecord in the community feed."""

    __tablename__ = "post_comments"

    comment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    record_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("pnl_records.record_id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    body: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )

    pnl_record: Mapped[PnLRecord] = relationship("PnLRecord")
    user: Mapped[User] = relationship("User")


class Notification(Base):
    """In-app notifications for messages, comments, and follows."""

    __tablename__ = "notifications"

    notification_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    type: Mapped[str] = mapped_column(String(32), default="info")
    title: Mapped[str] = mapped_column(String(120))
    body: Mapped[str] = mapped_column(String(280))
    href: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_read: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, index=True
    )

    user: Mapped[User] = relationship("User")


class DeviceToken(Base):
    """FCM device tokens for native mobile push notifications."""

    __tablename__ = "device_tokens"

    token_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), index=True
    )
    fcm_token: Mapped[str] = mapped_column(String(512), unique=True, index=True)
    platform: Mapped[str] = mapped_column(String(16), default="android")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )

    user: Mapped[User] = relationship("User")
