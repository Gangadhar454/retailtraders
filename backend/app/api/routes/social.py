from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, user_by_username
from app.models import DeviceToken, Notification, PnLRecord, PostComment, User
from app.services.fcm import send_fcm_data
from app.services.presence import get_presence, mark_offline, mark_online
from app.services.trader_tags import resolve_stored_trader_tag
from app.schemas import (
    GlobalSearchResponse,
    NotificationListResponse,
    NotificationOut,
    PostCommentCreate,
    PostCommentOut,
    PublicUser,
    SearchPostResult,
)

router = APIRouter(tags=["social"])


def _public(user: User) -> PublicUser:
    has_verified = any(b.is_active for b in (user.linked_brokers or []))
    return PublicUser(
        user_id=user.user_id,
        display_name=user.display_name,
        username=user.username,
        bio=user.bio,
        avatar_seed=user.avatar_seed,
        avatar_url=user.avatar_url,
        created_at=user.created_at,
        is_verified_publisher=has_verified,
        trader_tag=resolve_stored_trader_tag(user),
    )


@router.get("/search", response_model=GlobalSearchResponse)
async def global_search(
    db: DbSession,
    q: str = Query(min_length=2, max_length=64),
    limit: int = Query(default=5, ge=1, le=20),
) -> GlobalSearchResponse:
    """Search active traders and published P&L strategy notes."""
    pattern = f"%{q.strip()}%"
    traders = (
        await db.scalars(
            select(User)
            .options(selectinload(User.linked_brokers))
            .where(
                User.is_active.is_(True),
                or_(
                    User.display_name.ilike(pattern),
                    User.username.ilike(pattern),
                    User.bio.ilike(pattern),
                ),
            )
            .limit(limit)
        )
    ).all()

    post_rows = (
        await db.execute(
            select(PnLRecord, User)
            .join(User, User.user_id == PnLRecord.user_id)
            .where(
                User.is_active.is_(True),
                PnLRecord.notes.is_not(None),
                PnLRecord.notes.ilike(pattern),
            )
            .order_by(PnLRecord.date.desc(), PnLRecord.created_at.desc())
            .limit(limit)
        )
    ).all()

    return GlobalSearchResponse(
        traders=[_public(t) for t in traders],
        posts=[
            SearchPostResult(
                record_id=rec.record_id,
                username=u.username,
                display_name=u.display_name,
                net_pnl=float(rec.net_pnl),
                notes=rec.notes,
                date=rec.date,
            )
            for rec, u in post_rows
        ],
    )


@router.get("/notifications", response_model=NotificationListResponse)
async def list_notifications(
    db: DbSession,
    current_user: CurrentUser,
    limit: int = Query(default=15, ge=1, le=50),
) -> NotificationListResponse:
    items = (
        await db.scalars(
            select(Notification)
            .where(Notification.user_id == current_user.user_id)
            .order_by(Notification.created_at.desc())
            .limit(limit)
        )
    ).all()
    unread = await db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(
            Notification.user_id == current_user.user_id,
            Notification.is_read.is_(False),
        )
    )
    return NotificationListResponse(
        items=[
            NotificationOut(
                notification_id=n.notification_id,
                type=n.type,
                title=n.title,
                body=n.body,
                href=n.href,
                is_read=n.is_read,
                created_at=n.created_at,
            )
            for n in items
        ],
        unread_count=int(unread or 0),
    )


@router.post("/notifications/read-all")
async def mark_all_notifications_read(
    db: DbSession, current_user: CurrentUser
) -> dict[str, bool]:
    await db.execute(
        update(Notification)
        .where(
            Notification.user_id == current_user.user_id,
            Notification.is_read.is_(False),
        )
        .values(is_read=True)
    )
    await db.commit()
    return {"ok": True}


@router.get("/pnl/{record_id}/comments", response_model=list[PostCommentOut])
async def list_post_comments(
    record_id: uuid.UUID,
    db: DbSession,
    limit: int = Query(default=30, ge=1, le=100),
) -> list[PostCommentOut]:
    rows = (
        await db.scalars(
            select(PostComment)
            .options(selectinload(PostComment.user).selectinload(User.linked_brokers))
            .where(PostComment.record_id == record_id)
            .order_by(PostComment.created_at.asc())
            .limit(limit)
        )
    ).all()
    return [
        PostCommentOut(
            comment_id=c.comment_id,
            record_id=c.record_id,
            user=_public(c.user),
            body=c.body,
            created_at=c.created_at,
        )
        for c in rows
    ]


@router.post("/pnl/{record_id}/comments", response_model=PostCommentOut)
async def create_post_comment(
    record_id: uuid.UUID,
    payload: PostCommentCreate,
    db: DbSession,
    current_user: CurrentUser,
) -> PostCommentOut:
    record = await db.get(PnLRecord, record_id)
    if record is None:
        raise HTTPException(status_code=404, detail="Post not found")

    body_text = payload.body.strip()
    if not body_text:
        raise HTTPException(status_code=422, detail="Comment cannot be empty")

    comment = PostComment(
        record_id=record_id,
        user_id=current_user.user_id,
        body=body_text,
    )
    db.add(comment)

    notif_obj: Notification | None = None
    if record.user_id != current_user.user_id:
        notif_obj = Notification(
            user_id=record.user_id,
            type="comment",
            title=f"{current_user.display_name} commented on your P&L",
            body=body_text[:140],
            href=f"/u/{current_user.username}",
        )
        db.add(notif_obj)

    await db.commit()
    await db.refresh(comment)
    if notif_obj is not None:
        await send_fcm_data(
            db,
            [record.user_id],
            {
                "type": "social",
                "notif_id": str(notif_obj.notification_id),
                "title": notif_obj.title,
                "body": notif_obj.body,
                "href": notif_obj.href or "",
            },
        )
        await db.commit()

    return PostCommentOut(
        comment_id=comment.comment_id,
        record_id=comment.record_id,
        user=_public(current_user),
        body=comment.body,
        created_at=comment.created_at,
    )


@router.post("/presence/heartbeat")
async def presence_heartbeat(current_user: CurrentUser) -> dict[str, object]:
    """Refresh the signed-in trader's online TTL in Redis."""
    await mark_online(current_user.user_id)
    return {"ok": True}


@router.post("/presence/offline")
async def presence_offline(current_user: CurrentUser) -> dict[str, object]:
    """Immediately mark the signed-in trader offline when tab/app goes inactive."""
    await mark_offline(current_user.user_id)
    return {"ok": True}


@router.get("/presence/{username}")
async def user_presence(username: str, db: DbSession) -> dict[str, object]:
    """Return online status and last_seen_at for `username`."""
    user = await user_by_username(db, username)
    is_on, last_seen = await get_presence(user.user_id)
    effective_last_seen = last_seen or user.last_login_at
    return {
        "username": user.username,
        "is_online": is_on,
        "last_seen_at": effective_last_seen.isoformat() if effective_last_seen else None,
    }


class DeviceTokenIn(BaseModel):
    fcm_token: str = Field(min_length=16, max_length=512)
    platform: str = Field(default="android", max_length=16)


@router.post("/social/device-tokens")
async def register_device_token(
    payload: DeviceTokenIn,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, bool]:
    """Register or reassign an FCM device token for the signed-in user."""
    existing = await db.scalar(
        select(DeviceToken).where(DeviceToken.fcm_token == payload.fcm_token)
    )
    if existing is not None:
        existing.user_id = current_user.user_id
        existing.platform = payload.platform or "android"
    else:
        db.add(
            DeviceToken(
                user_id=current_user.user_id,
                fcm_token=payload.fcm_token,
                platform=payload.platform or "android",
            )
        )
    await db.commit()
    return {"ok": True}


@router.delete("/social/device-tokens")
async def unregister_device_token(
    db: DbSession,
    current_user: CurrentUser,
    fcm_token: str = Query(..., min_length=16, max_length=512),
) -> dict[str, bool]:
    """Remove an FCM device token on sign-out."""
    await db.execute(
        delete(DeviceToken).where(
            DeviceToken.fcm_token == fcm_token,
            DeviceToken.user_id == current_user.user_id,
        )
    )
    await db.commit()
    return {"ok": True}
