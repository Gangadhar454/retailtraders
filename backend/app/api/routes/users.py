from __future__ import annotations

import uuid
from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Header, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.models import LinkedBroker, Notification, PnLRecord, User
from app.services.fcm import send_fcm_data
from app.schemas import (
    DonateEligibility,
    FollowListResponse,
    FollowStatusResponse,
    LinkedBrokerOut,
    PerformancePoint,
    PnLRecordOut,
    ProfileStats,
    PublicUser,
    ReactionSummary,
    ReactionToggleRequest,
    UpiIntentResponse,
    UpiStatus,
    UserCardResponse,
    UserProfileResponse,
)
from app.services.follows import (
    follow_user,
    get_follow_counts,
    get_followers,
    get_following,
    get_user_card,
    is_following,
    unfollow_user,
)
from app.services.performance import PnLPoint, compute_stats
from app.services.trader_tags import resolve_stored_trader_tag
from app.services.reactions import (
    VALID_REACTIONS,
    get_cumulative_reaction_summary,
    get_reaction_summary,
    toggle_cumulative_reaction,
)

router = APIRouter(prefix="/users", tags=["users"])


def _public(user: User) -> PublicUser:
    has_verified_publish = any(b.is_active for b in user.linked_brokers)
    return PublicUser(
        user_id=user.user_id,
        display_name=user.display_name,
        username=user.username,
        bio=user.bio,
        avatar_seed=user.avatar_seed,
        avatar_url=user.avatar_url,
        created_at=user.created_at,
        is_verified_publisher=has_verified_publish,
        trader_tag=resolve_stored_trader_tag(user),
    )


def _broker_out(link: LinkedBroker | None) -> LinkedBrokerOut | None:
    if link is None:
        return None
    return LinkedBrokerOut(
        link_id=link.link_id,
        broker_name=str(link.broker_name.value),
        broker_legal_name=link.broker_legal_name,
        is_active=link.is_active,
        last_synced_at=link.last_synced_at,
        created_at=link.created_at,
    )


@router.get("/{username}", response_model=UserProfileResponse)
async def get_profile(
    username: str,
    db: DbSession,
    current_user: OptionalUser = None,
    limit: int = Query(default=180, ge=1, le=1000),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
) -> UserProfileResponse:
    user = await db.scalar(
        select(User)
        .options(selectinload(User.linked_brokers))
        .where(User.username == username.lower())
    )
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")

    records = (
        await db.scalars(
            select(PnLRecord)
            .where(PnLRecord.user_id == user.user_id, PnLRecord.net_pnl != 0)
            .order_by(PnLRecord.date.asc())
            .limit(limit)
        )
    ).all()

    points = [
        PnLPoint(day=r.date, pnl=r.net_pnl, is_verified=r.is_verified) for r in records
    ]
    stats = compute_stats(points)

    running = 0.0
    timeline: list[PerformancePoint] = []
    for record in records:
        running += record.net_pnl
        timeline.append(
            PerformancePoint(
                date=record.date,
                net_pnl=record.net_pnl,
                is_verified=record.is_verified,
                cumulative=round(running, 2),
            )
        )

    today = next((r for r in reversed(records) if r.date == records[-1].date), None) if records else None
    today_out: PnLRecordOut | None = None
    if today is not None:
        today_out = PnLRecordOut.model_validate(today)
        rx, ux = await get_reaction_summary(db, today.record_id, x_client_id)
        today_out.reactions = rx
        today_out.user_reactions = ux

    link = next(
        (b for b in user.linked_brokers if b.is_active),
        None,
    )

    can_tip = user.upi_verification_status == "VERIFIED" and bool(user.verified_upi_id)
    followers_cnt, following_cnt = await get_follow_counts(db, user.user_id)
    viewer_id = current_user.user_id if current_user else None
    is_following_user = await is_following(db, viewer_id, user.user_id)

    return UserProfileResponse(
        user=_public(user),
        stats=ProfileStats(
            total_records=stats.total_records,
            total_pnl=stats.total_pnl,
            verified_pnl=stats.verified_pnl,
            verified_records=stats.verified_records,
            best_day=stats.best_day,
            worst_day=stats.worst_day,
            win_rate=stats.win_rate,
            avg_trade_size=stats.avg_trade_size,
            max_drawdown=stats.max_drawdown,
            volatility=stats.volatility,
            best_streak=stats.best_streak,
            worst_streak=stats.worst_streak,
            consistency_score=stats.consistency_score,
            sharpe_like=stats.sharpe_like,
            win_days=stats.win_days,
            loss_days=stats.loss_days,
        ),
        timeline=timeline,
        today=today_out,
        upi=UpiStatus(
            status=user.upi_verification_status,
            upi_id=user.verified_upi_id,
            resolved_name=user.upi_verified_name,
            can_tip=can_tip,
        ),
        linked_broker=_broker_out(link),
        can_tip=can_tip,
        followers_count=followers_cnt,
        following_count=following_cnt,
        is_following=is_following_user,
    )


@router.get("/{username}/card", response_model=UserCardResponse)
async def get_user_card_route(
    username: str,
    db: DbSession,
    current_user: OptionalUser = None,
) -> UserCardResponse:
    viewer_id = current_user.user_id if current_user else None
    return await get_user_card(db, username, viewer_id)


@router.post("/{username}/follow", response_model=FollowStatusResponse)
async def follow_user_route(
    username: str,
    db: DbSession,
    current_user: CurrentUser,
) -> FollowStatusResponse:
    target = await db.scalar(select(User).where(User.username == username.lower()))
    if target is None or not target.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")
    if target.user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="You cannot follow yourself")

    is_following_val, followers_cnt, following_cnt = await follow_user(
        db, follower_id=current_user.user_id, following_id=target.user_id
    )
    if is_following_val:
        notif = Notification(
            user_id=target.user_id,
            type="follow",
            title="New Follower",
            body=f"{current_user.display_name} started following you",
            href=f"/u/{current_user.username}",
        )
        db.add(notif)
        await db.commit()
        await send_fcm_data(
            db,
            [target.user_id],
            {
                "type": "social",
                "notif_id": str(notif.notification_id),
                "title": notif.title,
                "body": notif.body,
                "href": notif.href or "",
            },
        )
        await db.commit()
    return FollowStatusResponse(
        is_following=is_following_val,
        followers_count=followers_cnt,
        following_count=following_cnt,
    )


@router.delete("/{username}/follow", response_model=FollowStatusResponse)
async def unfollow_user_route(
    username: str,
    db: DbSession,
    current_user: CurrentUser,
) -> FollowStatusResponse:
    target = await db.scalar(select(User).where(User.username == username.lower()))
    if target is None or not target.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")

    is_following_val, followers_cnt, following_cnt = await unfollow_user(
        db, follower_id=current_user.user_id, following_id=target.user_id
    )
    return FollowStatusResponse(
        is_following=is_following_val,
        followers_count=followers_cnt,
        following_count=following_cnt,
    )


@router.post("/{username}/unfollow", response_model=FollowStatusResponse)
async def unfollow_user_post_route(
    username: str,
    db: DbSession,
    current_user: CurrentUser,
) -> FollowStatusResponse:
    """Convenience POST endpoint for unfollowing."""
    return await unfollow_user_route(username, db, current_user)


@router.get("/{username}/followers", response_model=FollowListResponse)
async def get_followers_route(
    username: str,
    db: DbSession,
    current_user: OptionalUser = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> FollowListResponse:
    target = await db.scalar(select(User).where(User.username == username.lower()))
    if target is None or not target.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")
    viewer_id = current_user.user_id if current_user else None
    users, total = await get_followers(db, target.user_id, viewer_id, limit=limit, offset=offset)
    return FollowListResponse(
        users=users,
        total=total,
        has_more=(offset + len(users)) < total,
    )


@router.get("/{username}/following", response_model=FollowListResponse)
async def get_following_route(
    username: str,
    db: DbSession,
    current_user: OptionalUser = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> FollowListResponse:
    target = await db.scalar(select(User).where(User.username == username.lower()))
    if target is None or not target.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")
    viewer_id = current_user.user_id if current_user else None
    users, total = await get_following(db, target.user_id, viewer_id, limit=limit, offset=offset)
    return FollowListResponse(
        users=users,
        total=total,
        has_more=(offset + len(users)) < total,
    )


@router.get("/{username}/qr", response_model=UpiStatus)
async def profile_upi(username: str, db: DbSession) -> UpiStatus:
    """Public UPI details for the profile QR code."""
    user = await db.scalar(select(User).where(User.username == username.lower()))
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")

    verified = user.upi_verification_status == "VERIFIED" and bool(user.verified_upi_id)
    return UpiStatus(
        status=user.upi_verification_status,
        upi_id=user.verified_upi_id,
        resolved_name=user.upi_verified_name,
        can_tip=verified,
    )


@router.get("/{username}/intent", response_model=UpiIntentResponse)
async def profile_tip_intent(
    username: str,
    db: DbSession,
    amount: float = Query(default=0, ge=0, le=100_000),
) -> UpiIntentResponse:
    """Build the peer-to-peer UPI intent a supporter should open.

    The intent is handed to the supporter's own UPI app. No money is routed
    through this platform.
    """
    user = await db.scalar(select(User).where(User.username == username.lower()))
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")
    if user.upi_verification_status != "VERIFIED" or not user.verified_upi_id:
        raise HTTPException(
            status_code=403, detail="This trader has not completed UPI verification"
        )

    payee = user.upi_verified_name or user.display_name
    note = f"Tip for {user.display_name} on NetPnL"

    params = [
        f"pa={quote(user.verified_upi_id, safe='')}",
        f"pn={quote(payee[:48], safe='')}",
        f"tn={quote(note, safe='')}",
        "cu=INR",
    ]
    if amount > 0:
        params.append(f"am={amount:.2f}")

    return UpiIntentResponse(
        upi_id=user.verified_upi_id,
        payee_name=payee,
        amount=amount,
        note=note,
        intent_url=f"upi://pay?{'&'.join(params)}",
    )


@router.get("/{username}/donate-eligible", response_model=DonateEligibility)
async def donate_eligible(username: str, db: DbSession) -> DonateEligibility:
    """Whether this trader can receive a donation and where to send it.

    Eligible when:
      * the trader has a verified UPI ID.
    """
    user = await db.scalar(select(User).where(User.username == username.lower()))
    if user is None or not user.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")

    upi_verified = (
        user.upi_verification_status == "VERIFIED" and bool(user.verified_upi_id)
    )
    if not upi_verified and not bool(user.verified_upi_id):
        return DonateEligibility(
            eligible=False,
            reason="UPI verification is required before receiving donations",
        )

    return DonateEligibility(
        eligible=True,
        upi_id=user.verified_upi_id,
        resolved_name=user.upi_verified_name or user.display_name,
    )


async def _resolve_user(db: DbSession, user_id_or_username: str) -> User:
    try:
        uid = uuid.UUID(user_id_or_username)
        user = await db.scalar(select(User).where(User.user_id == uid))
        if user and user.is_active:
            return user
    except ValueError:
        pass
    user = await db.scalar(
        select(User).where(User.username == user_id_or_username.lower())
    )
    if user and user.is_active:
        return user
    raise HTTPException(status_code=404, detail="Trader not found")


@router.post("/{user_id_or_username}/reactions", response_model=ReactionSummary)
async def toggle_user_cumulative_reaction(
    user_id_or_username: str,
    payload: ReactionToggleRequest,
    db: DbSession,
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
) -> ReactionSummary:
    """Toggle a reaction on a trader's cumulative leaderboard standing."""
    target_user = await _resolve_user(db, user_id_or_username)

    cid = payload.client_id or x_client_id
    if not cid:
        raise HTTPException(
            status_code=400,
            detail="client_id is required (pass in body or X-Client-Id header)",
        )

    if payload.reaction_type not in VALID_REACTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid reaction_type. Allowed: {sorted(VALID_REACTIONS)}",
        )

    reactions, user_reactions = await toggle_cumulative_reaction(
        db, target_user.user_id, payload.reaction_type, cid
    )

    return ReactionSummary(
        user_id=target_user.user_id,
        reactions=reactions,
        user_reactions=user_reactions,
    )


@router.get("/{user_id_or_username}/reactions", response_model=ReactionSummary)
async def get_user_cumulative_reactions(
    user_id_or_username: str,
    db: DbSession,
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
    client_id: str | None = Query(default=None),
) -> ReactionSummary:
    """Get reaction counts and visitor's reactions for a trader's cumulative leaderboard standing."""
    target_user = await _resolve_user(db, user_id_or_username)
    cid = client_id or x_client_id
    reactions, user_reactions = await get_cumulative_reaction_summary(
        db, target_user.user_id, cid
    )
    return ReactionSummary(
        user_id=target_user.user_id,
        reactions=reactions,
        user_reactions=user_reactions,
    )


@router.get("/me/campaign-eligibility")
async def get_campaign_eligibility(
    current_user: CurrentUser,
    db: DbSession,
) -> dict[str, object]:
    """Check whether the signed-in user qualifies for the first verified P&L reward.

    Enforces:
    - An active linked broker with a non-empty unique broker_user_id
    - That (broker_name, broker_user_id) has never been linked to another account
    - At least one verified PnLRecord with real trade activity (trade_count > 0 and net_pnl != 0)
    - If a verified UPI ID is present, it is not shared by another account
    """
    active_links = [
        b
        for b in current_user.linked_brokers
        if b.is_active and (b.broker_user_id or "").strip()
    ]
    if not active_links:
        return {
            "eligible": False,
            "reason": "Connect a verified broker account first.",
            "has_verified_broker": False,
            "has_real_verified_post": False,
            "has_unique_broker_account": False,
            "has_verified_upi": bool(
                current_user.upi_verification_status == "VERIFIED"
                and current_user.verified_upi_id
            ),
        }

    # Ensure none of this user's linked broker accounts are claimed by another user
    primary_link = active_links[0]
    norm_uid = (primary_link.broker_user_id or "").strip().upper()
    duplicate_owner = await db.scalar(
        select(LinkedBroker).where(
            LinkedBroker.broker_name == primary_link.broker_name,
            func.upper(func.trim(LinkedBroker.broker_user_id)) == norm_uid,
            LinkedBroker.user_id != current_user.user_id,
        )
    )
    if duplicate_owner is not None:
        return {
            "eligible": False,
            "reason": "This broker account is already associated with another user.",
            "has_verified_broker": True,
            "has_real_verified_post": False,
            "has_unique_broker_account": False,
            "has_verified_upi": bool(
                current_user.upi_verification_status == "VERIFIED"
                and current_user.verified_upi_id
            ),
        }

    # Must have a real verified P&L post (at least 1 executed trade and non-zero P&L)
    first_post = await db.scalar(
        select(PnLRecord)
        .where(
            PnLRecord.user_id == current_user.user_id,
            PnLRecord.is_verified.is_(True),
            PnLRecord.net_pnl != 0,
            PnLRecord.trade_count > 0,
        )
        .order_by(PnLRecord.created_at.asc())
    )
    if first_post is None:
        return {
            "eligible": False,
            "reason": "Publish at least one broker-verified P&L with real trades (trade_count > 0 and non-zero P&L).",
            "has_verified_broker": True,
            "has_real_verified_post": False,
            "has_unique_broker_account": True,
            "has_verified_upi": bool(
                current_user.upi_verification_status == "VERIFIED"
                and current_user.verified_upi_id
            ),
        }

    has_verified_upi = bool(
        current_user.upi_verification_status == "VERIFIED"
        and current_user.verified_upi_id
    )
    has_unique_upi = True
    if has_verified_upi and current_user.verified_upi_id:
        norm_upi = current_user.verified_upi_id.strip().lower()
        upi_dup = await db.scalar(
            select(User).where(
                func.lower(func.trim(User.verified_upi_id)) == norm_upi,
                User.user_id != current_user.user_id,
            )
        )
        if upi_dup is not None:
            has_unique_upi = False

    if not has_unique_upi:
        return {
            "eligible": False,
            "reason": "This UPI ID is already registered to another account.",
            "has_verified_broker": True,
            "has_real_verified_post": True,
            "has_unique_broker_account": True,
            "has_verified_upi": True,
            "has_unique_upi": False,
        }

    return {
        "eligible": True,
        "reason": None,
        "has_verified_broker": True,
        "has_real_verified_post": True,
        "has_unique_broker_account": True,
        "has_verified_upi": has_verified_upi,
        "has_unique_upi": has_unique_upi,
        "first_verified_record_id": str(first_post.record_id),
        "broker_name": (
            primary_link.broker_name.value
            if hasattr(primary_link.broker_name, "value")
            else str(primary_link.broker_name)
        ),
        "net_pnl": float(first_post.net_pnl),
        "trade_count": int(first_post.trade_count),
    }


TRADE_BOOK_START_DATE = date(2026, 12, 26)


@router.get("/{username}/trade-book")
async def get_user_trade_book(
    username: str,
    db: DbSession,
    limit: int = Query(default=10, ge=1, le=30),
    offset: int = Query(default=0, ge=0),
) -> dict[str, object]:
    """Lazy-load a trader's daily scrip-level trade book (available from 26 Dec 2026 onward)."""
    user = await db.scalar(select(User).where(User.username == username))
    if not user or not user.is_active:
        raise HTTPException(status_code=404, detail="Trader not found")

    base_filter = (
        PnLRecord.user_id == user.user_id,
        or_(
            PnLRecord.date >= TRADE_BOOK_START_DATE,
            PnLRecord.trade_details.isnot(None),
        ),
        PnLRecord.net_pnl != 0,
    )

    total = await db.scalar(select(func.count(PnLRecord.record_id)).where(*base_filter)) or 0

    records = (
        await db.scalars(
            select(PnLRecord)
            .where(*base_filter)
            .order_by(PnLRecord.date.desc(), PnLRecord.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()

    return {
        "since_date": TRADE_BOOK_START_DATE.isoformat(),
        "total": int(total),
        "has_more": offset + len(records) < int(total),
        "entries": [
            {
                "record_id": str(r.record_id),
                "date": r.date.isoformat(),
                "net_pnl": float(r.net_pnl),
                "broker_source": r.broker_source,
                "trade_count": int(r.trade_count or 0),
                "trade_details": r.trade_details or [],
            }
            for r in records
        ],
    }

