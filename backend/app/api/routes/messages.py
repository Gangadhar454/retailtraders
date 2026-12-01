from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, user_by_username
from app.models import Conversation, DirectMessage, Notification, User
from app.services.presence import get_presence, get_presence_batch
from app.schemas import (
    ConversationListResponse,
    ConversationPreviewOut,
    ConversationThreadResponse,
    DirectMessageCreate,
    DirectMessageOut,
    PublicUser,
)

router = APIRouter(prefix="/messages", tags=["messages"])


def _public(user: User) -> PublicUser:
    has_verified = any(b.is_active for b in (user.linked_brokers or []))
    return PublicUser(
        user_id=user.user_id,
        display_name=user.display_name,
        username=user.username,
        bio=user.bio,
        avatar_seed=user.avatar_seed,
        created_at=user.created_at,
        is_verified_publisher=has_verified,
    )


def _ordered_pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (a, b) if str(a) < str(b) else (b, a)


@router.get("/conversations", response_model=ConversationListResponse)
async def list_conversations(
    db: DbSession,
    current_user: CurrentUser,
    limit: int = Query(default=30, ge=1, le=100),
) -> ConversationListResponse:
    """List direct-message conversations for the signed-in trader."""
    convs = (
        await db.scalars(
            select(Conversation)
            .options(
                selectinload(Conversation.user1).selectinload(User.linked_brokers),
                selectinload(Conversation.user2).selectinload(User.linked_brokers),
            )
            .where(
                or_(
                    Conversation.user1_id == current_user.user_id,
                    Conversation.user2_id == current_user.user_id,
                )
            )
            .order_by(Conversation.last_message_at.desc())
            .limit(limit)
        )
    ).all()

    conv_ids = [c.conversation_id for c in convs]
    last_msg_map: dict[uuid.UUID, DirectMessage] = {}
    unread_map: dict[uuid.UUID, int] = {}

    if conv_ids:
        recent_msgs = (
            await db.scalars(
                select(DirectMessage)
                .where(DirectMessage.conversation_id.in_(conv_ids))
                .order_by(DirectMessage.created_at.desc())
            )
        ).all()
        for m in recent_msgs:
            if m.conversation_id not in last_msg_map:
                last_msg_map[m.conversation_id] = m
            if m.recipient_id == current_user.user_id and not m.is_read:
                unread_map[m.conversation_id] = unread_map.get(m.conversation_id, 0) + 1

    peer_ids = [
        c.user2_id if c.user1_id == current_user.user_id else c.user1_id
        for c in convs
    ]
    presence_map = await get_presence_batch(peer_ids)

    previews: list[ConversationPreviewOut] = []
    total_unread = 0
    for c in convs:
        peer = c.user2 if c.user1_id == current_user.user_id else c.user1
        unread = unread_map.get(c.conversation_id, 0)
        total_unread += unread
        last_msg = last_msg_map.get(c.conversation_id)
        is_on, last_seen = presence_map.get(peer.user_id, (False, None))
        previews.append(
            ConversationPreviewOut(
                conversation_id=c.conversation_id,
                peer=_public(peer),
                last_message=last_msg.body if last_msg else None,
                last_message_at=last_msg.created_at if last_msg else c.last_message_at,
                unread_count=unread,
                is_online=is_on,
                last_seen_at=last_seen,
            )
        )

    return ConversationListResponse(conversations=previews, total_unread=total_unread)


@router.get("/unread-count")
async def unread_count(db: DbSession, current_user: CurrentUser) -> dict[str, int]:
    count = await db.scalar(
        select(func.count())
        .select_from(DirectMessage)
        .where(
            DirectMessage.recipient_id == current_user.user_id,
            DirectMessage.is_read.is_(False),
        )
    )
    return {"unread_count": int(count or 0)}


@router.get("/with/{username}", response_model=ConversationThreadResponse)
async def get_thread_with_user(
    username: str,
    db: DbSession,
    current_user: CurrentUser,
    limit: int = Query(default=60, ge=1, le=200),
) -> ConversationThreadResponse:
    """Fetch or create a DM conversation with `username` and mark incoming messages read."""
    peer = await user_by_username(db, username)
    if peer.user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="Cannot message yourself")

    u1, u2 = _ordered_pair(current_user.user_id, peer.user_id)
    conv = await db.scalar(
        select(Conversation).where(
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    if conv is None:
        conv = Conversation(user1_id=u1, user2_id=u2)
        db.add(conv)
        await db.flush()

    # Mark incoming messages as read
    await db.execute(
        update(DirectMessage)
        .where(
            DirectMessage.conversation_id == conv.conversation_id,
            DirectMessage.recipient_id == current_user.user_id,
            DirectMessage.is_read.is_(False),
        )
        .values(is_read=True)
    )
    await db.commit()

    msgs = (
        await db.scalars(
            select(DirectMessage)
            .where(DirectMessage.conversation_id == conv.conversation_id)
            .order_by(DirectMessage.created_at.asc())
            .limit(limit)
        )
    ).all()

    is_on, last_seen = await get_presence(peer.user_id)

    return ConversationThreadResponse(
        conversation_id=conv.conversation_id,
        peer=_public(peer),
        is_online=is_on,
        last_seen_at=last_seen,
        messages=[
            DirectMessageOut(
                message_id=m.message_id,
                conversation_id=m.conversation_id,
                sender_id=m.sender_id,
                recipient_id=m.recipient_id,
                body=m.body,
                is_read=m.is_read,
                created_at=m.created_at,
            )
            for m in msgs
        ],
    )


@router.post("/with/{username}", response_model=DirectMessageOut)
async def send_message_to_user(
    username: str,
    payload: DirectMessageCreate,
    db: DbSession,
    current_user: CurrentUser,
) -> DirectMessageOut:
    """Send a direct message to `username`."""
    peer = await user_by_username(db, username)
    if peer.user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="Cannot message yourself")

    body_text = payload.body.strip()
    if not body_text:
        raise HTTPException(status_code=422, detail="Message cannot be empty")

    u1, u2 = _ordered_pair(current_user.user_id, peer.user_id)
    conv = await db.scalar(
        select(Conversation).where(
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    now = datetime.now(timezone.utc)
    if conv is None:
        conv = Conversation(user1_id=u1, user2_id=u2, last_message_at=now)
        db.add(conv)
        await db.flush()
    else:
        conv.last_message_at = now

    msg = DirectMessage(
        conversation_id=conv.conversation_id,
        sender_id=current_user.user_id,
        recipient_id=peer.user_id,
        body=body_text,
        is_read=False,
        created_at=now,
    )
    db.add(msg)

    db.add(
        Notification(
            user_id=peer.user_id,
            type="message",
            title=f"New message from {current_user.display_name}",
            body=body_text[:140],
            href=f"/community?chat={current_user.username}",
        )
    )
    await db.commit()
    await db.refresh(msg)

    return DirectMessageOut(
        message_id=msg.message_id,
        conversation_id=msg.conversation_id,
        sender_id=msg.sender_id,
        recipient_id=msg.recipient_id,
        body=msg.body,
        is_read=msg.is_read,
        created_at=msg.created_at,
    )
