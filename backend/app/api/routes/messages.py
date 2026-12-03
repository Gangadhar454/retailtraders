from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, user_by_username
from app.core.database import AsyncSessionLocal
from app.core.security import decode_token
from app.models import Conversation, ConversationMember, DirectMessage, User
from app.schemas import (
    ConversationListResponse,
    ConversationPreviewOut,
    ConversationThreadResponse,
    DirectMessageCreate,
    DirectMessageOut,
    DirectMessageUpdate,
    GroupAddMemberRequest,
    GroupCreateRequest,
    GroupMemberOut,
    GroupUpdateRequest,
    PublicUser,
)
from app.services.chat_pubsub import publish_chat_event, register_ws, unregister_ws
from app.services.presence import get_presence, get_presence_batch, mark_online

router = APIRouter(tags=["messages"])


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
    )


def _ordered_pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (a, b) if str(a) < str(b) else (b, a)


async def _fetch_messages_page(
    db: DbSession,
    conversation_id: uuid.UUID,
    limit: int,
    before: datetime | None = None,
) -> tuple[list[DirectMessage], bool]:
    """Fetch the newest `limit` messages (optionally before `before`) in chronological order."""
    stmt = (
        select(DirectMessage)
        .options(selectinload(DirectMessage.sender))
        .where(DirectMessage.conversation_id == conversation_id)
    )
    if before is not None:
        stmt = stmt.where(DirectMessage.created_at < before)
    rows = (
        await db.scalars(
            stmt.order_by(DirectMessage.created_at.desc()).limit(limit + 1)
        )
    ).all()
    has_more = len(rows) > limit
    return list(reversed(rows[:limit])), has_more


def _msg_out(m: DirectMessage, sender: User | None = None) -> DirectMessageOut:
    s = sender or getattr(m, "sender", None)
    return DirectMessageOut(
        message_id=m.message_id,
        conversation_id=m.conversation_id,
        sender_id=m.sender_id,
        sender_name=s.display_name if s else None,
        sender_username=s.username if s else None,
        recipient_id=m.recipient_id,
        body=m.body or "",
        message_type=m.message_type or "text",
        media_url=m.media_url,
        thumbnail_url=m.thumbnail_url,
        duration_sec=m.duration_sec,
        reply_to_id=m.reply_to_id,
        is_read=m.is_read,
        edited_at=m.edited_at,
        created_at=m.created_at,
    )


def _preview_text(m: DirectMessage | None) -> str | None:
    if m is None:
        return None
    if m.message_type == "image":
        return m.body or "📷 Photo"
    if m.message_type == "video":
        return m.body or "🎬 Video"
    return m.body


async def _get_conv_and_authorize(
    db: DbSession,
    conversation_id: uuid.UUID,
    user_id: uuid.UUID,
) -> tuple[Conversation, list[uuid.UUID]]:
    conv = await db.scalar(
        select(Conversation)
        .options(
            selectinload(Conversation.user1).selectinload(User.linked_brokers),
            selectinload(Conversation.user2).selectinload(User.linked_brokers),
            selectinload(Conversation.members)
            .selectinload(ConversationMember.user)
            .selectinload(User.linked_brokers),
        )
        .where(Conversation.conversation_id == conversation_id)
    )
    if conv is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if conv.type == "group":
        member_ids = [m.user_id for m in conv.members]
        if user_id not in member_ids:
            raise HTTPException(status_code=403, detail="Not a member of this group")
        return conv, member_ids

    if user_id not in (conv.user1_id, conv.user2_id):
        raise HTTPException(status_code=403, detail="Not part of this conversation")
    targets = [uid for uid in (conv.user1_id, conv.user2_id) if uid is not None]
    return conv, targets


async def _mark_conversation_read(
    db: DbSession,
    conv: Conversation,
    reader_id: uuid.UUID,
) -> None:
    """Mark a DM or group conversation read for `reader_id` and notify the DM peer."""
    now = datetime.now(timezone.utc)
    if conv.type == "group":
        await db.execute(
            update(ConversationMember)
            .where(
                ConversationMember.conversation_id == conv.conversation_id,
                ConversationMember.user_id == reader_id,
            )
            .values(last_read_at=now)
        )
        await db.commit()
        return

    res_upd = await db.execute(
        update(DirectMessage)
        .where(
            DirectMessage.conversation_id == conv.conversation_id,
            DirectMessage.recipient_id == reader_id,
            DirectMessage.is_read.is_(False),
        )
        .values(is_read=True)
    )
    await db.commit()
    if res_upd.rowcount:
        peer_id = conv.user2_id if conv.user1_id == reader_id else conv.user1_id
        if peer_id:
            await publish_chat_event(
                [peer_id],
                {
                    "type": "messages_read",
                    "conversation_id": str(conv.conversation_id),
                    "reader_id": str(reader_id),
                },
            )


@router.get("/messages/conversations", response_model=ConversationListResponse)
async def list_conversations(
    db: DbSession,
    current_user: CurrentUser,
    limit: int = Query(default=40, ge=1, le=100),
) -> ConversationListResponse:
    """List DM and group-chat conversations for the signed-in trader."""
    group_conv_ids = list(
        (
            await db.scalars(
                select(ConversationMember.conversation_id).where(
                    ConversationMember.user_id == current_user.user_id
                )
            )
        ).all()
    )

    conds = [
        Conversation.user1_id == current_user.user_id,
        Conversation.user2_id == current_user.user_id,
    ]
    if group_conv_ids:
        conds.append(Conversation.conversation_id.in_(group_conv_ids))

    convs = (
        await db.scalars(
            select(Conversation)
            .options(
                selectinload(Conversation.user1).selectinload(User.linked_brokers),
                selectinload(Conversation.user2).selectinload(User.linked_brokers),
                selectinload(Conversation.members),
            )
            .where(or_(*conds))
            .order_by(Conversation.last_message_at.desc())
            .limit(limit)
        )
    ).all()

    conv_ids = [c.conversation_id for c in convs]
    last_msg_map: dict[uuid.UUID, DirectMessage] = {}
    dm_unread_map: dict[uuid.UUID, int] = {}

    if conv_ids:
        recent_msgs = (
            await db.scalars(
                select(DirectMessage)
                .options(selectinload(DirectMessage.sender))
                .where(DirectMessage.conversation_id.in_(conv_ids))
                .order_by(DirectMessage.created_at.desc())
            )
        ).all()
        for m in recent_msgs:
            if m.conversation_id not in last_msg_map:
                last_msg_map[m.conversation_id] = m
            if m.recipient_id == current_user.user_id and not m.is_read:
                dm_unread_map[m.conversation_id] = dm_unread_map.get(m.conversation_id, 0) + 1

    # Gather all peer/member IDs for batch presence lookup
    presence_user_ids: list[uuid.UUID] = []
    for c in convs:
        if c.type == "group":
            for mem in c.members:
                if mem.user_id != current_user.user_id:
                    presence_user_ids.append(mem.user_id)
        else:
            pid = c.user2_id if c.user1_id == current_user.user_id else c.user1_id
            if pid:
                presence_user_ids.append(pid)

    presence_map = await get_presence_batch(presence_user_ids)

    previews: list[ConversationPreviewOut] = []
    total_unread = 0
    for c in convs:
        last_msg = last_msg_map.get(c.conversation_id)
        if c.type == "group":
            my_member = next(
                (m for m in c.members if m.user_id == current_user.user_id), None
            )
            # Count group unread messages since last_read_at
            unread = 0
            if my_member:
                q_unread = (
                    select(func.count())
                    .select_from(DirectMessage)
                    .where(
                        DirectMessage.conversation_id == c.conversation_id,
                        DirectMessage.sender_id != current_user.user_id,
                    )
                )
                if my_member.last_read_at:
                    q_unread = q_unread.where(
                        DirectMessage.created_at > my_member.last_read_at
                    )
                unread = int(await db.scalar(q_unread) or 0)
            total_unread += unread
            any_online = any(
                presence_map.get(m.user_id, (False, None))[0]
                for m in c.members
                if m.user_id != current_user.user_id
            )
            previews.append(
                ConversationPreviewOut(
                    conversation_id=c.conversation_id,
                    type="group",
                    name=c.name or "Group Chat",
                    avatar_url=c.avatar_url,
                    member_count=len(c.members),
                    peer=None,
                    last_message=_preview_text(last_msg),
                    last_sender_name=last_msg.sender.display_name if last_msg and last_msg.sender else None,
                    last_message_at=last_msg.created_at if last_msg else c.last_message_at,
                    unread_count=unread,
                    is_online=any_online,
                    last_seen_at=None,
                )
            )
        else:
            peer = c.user2 if c.user1_id == current_user.user_id else c.user1
            if peer is None:
                continue
            unread = dm_unread_map.get(c.conversation_id, 0)
            total_unread += unread
            is_on, last_seen = presence_map.get(peer.user_id, (False, None))
            previews.append(
                ConversationPreviewOut(
                    conversation_id=c.conversation_id,
                    type="dm",
                    name=peer.display_name,
                    avatar_url=peer.avatar_url,
                    member_count=2,
                    peer=_public(peer),
                    last_message=_preview_text(last_msg),
                    last_sender_name=last_msg.sender.display_name if last_msg and last_msg.sender else None,
                    last_message_at=last_msg.created_at if last_msg else c.last_message_at,
                    unread_count=unread,
                    is_online=is_on,
                    last_seen_at=last_seen,
                )
            )

    return ConversationListResponse(conversations=previews, total_unread=total_unread)


@router.get("/messages/unread-count")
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


@router.post("/messages/groups", response_model=ConversationPreviewOut)
async def create_group(
    payload: GroupCreateRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> ConversationPreviewOut:
    """Create a WhatsApp-style group chat."""
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Group name must be at least 2 characters")

    now = datetime.now(timezone.utc)
    conv = Conversation(
        type="group",
        name=name,
        avatar_url=payload.avatar_url.strip() if payload.avatar_url else None,
        created_by=current_user.user_id,
        last_message_at=now,
        created_at=now,
    )
    db.add(conv)
    await db.flush()

    db.add(
        ConversationMember(
            conversation_id=conv.conversation_id,
            user_id=current_user.user_id,
            role="admin",
            last_read_at=now,
        )
    )
    added_ids = {current_user.user_id}

    if payload.member_usernames:
        usernames = [u.strip().lower() for u in payload.member_usernames if u.strip()]
        users = (
            await db.scalars(
                select(User).where(User.username.in_(usernames), User.is_active.is_(True))
            )
        ).all()
        for u in users:
            if u.user_id not in added_ids:
                db.add(
                    ConversationMember(
                        conversation_id=conv.conversation_id,
                        user_id=u.user_id,
                        role="member",
                    )
                )
                added_ids.add(u.user_id)

    await db.commit()
    return ConversationPreviewOut(
        conversation_id=conv.conversation_id,
        type="group",
        name=conv.name,
        member_count=len(added_ids),
        last_message=None,
        last_message_at=now,
        unread_count=0,
        is_online=True,
    )


@router.get("/messages/conversations/{conversation_id}", response_model=ConversationThreadResponse)
async def get_conversation_thread(
    conversation_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
    limit: int = Query(default=40, ge=1, le=200),
    before: datetime | None = Query(default=None),
) -> ConversationThreadResponse:
    """Fetch messages and members for either a DM or a Group conversation."""
    conv, _ = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    await _mark_conversation_read(db, conv, current_user.user_id)

    msgs, has_more = await _fetch_messages_page(db, conv.conversation_id, limit, before)

    if conv.type == "group":
        member_ids = [m.user_id for m in conv.members]
        p_map = await get_presence_batch(member_ids)
        members_out = [
            GroupMemberOut(
                user=_public(m.user),
                role=m.role,
                is_online=p_map.get(m.user_id, (False, None))[0],
                last_seen_at=p_map.get(m.user_id, (False, None))[1],
            )
            for m in conv.members
        ]
        any_online = any(
            m.is_online for m in members_out if m.user.user_id != current_user.user_id
        )
        return ConversationThreadResponse(
            conversation_id=conv.conversation_id,
            type="group",
            name=conv.name,
            avatar_url=conv.avatar_url,
            members=members_out,
            is_online=any_online,
            has_more=has_more,
            messages=[_msg_out(m) for m in msgs],
        )

    peer = conv.user2 if conv.user1_id == current_user.user_id else conv.user1
    is_on, last_seen = await get_presence(peer.user_id) if peer else (False, None)
    return ConversationThreadResponse(
        conversation_id=conv.conversation_id,
        type="dm",
        name=peer.display_name if peer else None,
        avatar_url=peer.avatar_url if peer else None,
        peer=_public(peer) if peer else None,
        is_online=is_on,
        last_seen_at=last_seen,
        has_more=has_more,
        messages=[_msg_out(m) for m in msgs],
    )


@router.post("/messages/conversations/{conversation_id}/read")
async def mark_conversation_read_endpoint(
    conversation_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    """Acknowledge incoming messages as read and notify the sender immediately."""
    conv, _ = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    await _mark_conversation_read(db, conv, current_user.user_id)
    return {"status": "ok"}


@router.patch("/messages/groups/{conversation_id}", response_model=ConversationPreviewOut)
async def update_group(
    conversation_id: uuid.UUID,
    payload: GroupUpdateRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> ConversationPreviewOut:
    """Update a group chat's name or profile photo."""
    conv = await db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.members))
        .where(Conversation.conversation_id == conversation_id, Conversation.type == "group")
    )
    if conv is None:
        raise HTTPException(status_code=404, detail="Group not found")
    if not any(m.user_id == current_user.user_id for m in conv.members):
        raise HTTPException(status_code=403, detail="Not a member of this group")

    if "name" in payload.model_fields_set and payload.name is not None:
        conv.name = payload.name.strip()
    if "avatar_url" in payload.model_fields_set:
        conv.avatar_url = payload.avatar_url.strip() if payload.avatar_url else None
    await db.commit()
    await db.refresh(conv)
    return ConversationPreviewOut(
        conversation_id=conv.conversation_id,
        type="group",
        name=conv.name,
        avatar_url=conv.avatar_url,
        member_count=len(conv.members),
        last_message_at=conv.last_message_at,
    )


@router.post("/messages/conversations/{conversation_id}", response_model=DirectMessageOut)
async def send_message_to_conversation(
    conversation_id: uuid.UUID,
    payload: DirectMessageCreate,
    db: DbSession,
    current_user: CurrentUser,
) -> DirectMessageOut:
    """Send text, image, or <=60s video to a DM or Group conversation."""
    conv, targets = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    body_text = payload.body.strip()

    if payload.message_type == "text" and not body_text:
        raise HTTPException(status_code=422, detail="Message cannot be empty")
    if payload.message_type in ("image", "video") and not payload.media_url:
        raise HTTPException(status_code=422, detail="media_url is required for media messages")
    if payload.message_type == "video" and payload.duration_sec is not None and payload.duration_sec > 60:
        raise HTTPException(status_code=422, detail="Video duration cannot exceed 60 seconds")

    now = datetime.now(timezone.utc)
    conv.last_message_at = now

    recipient_id = None
    if conv.type == "dm":
        recipient_id = conv.user2_id if conv.user1_id == current_user.user_id else conv.user1_id
    else:
        await db.execute(
            update(ConversationMember)
            .where(
                ConversationMember.conversation_id == conv.conversation_id,
                ConversationMember.user_id == current_user.user_id,
            )
            .values(last_read_at=now)
        )

    msg = DirectMessage(
        conversation_id=conv.conversation_id,
        sender_id=current_user.user_id,
        recipient_id=recipient_id,
        body=body_text,
        message_type=payload.message_type,
        media_url=payload.media_url,
        thumbnail_url=payload.thumbnail_url,
        duration_sec=payload.duration_sec,
        reply_to_id=payload.reply_to_id,
        is_read=False,
        created_at=now,
    )
    db.add(msg)

    await db.commit()
    await db.refresh(msg)

    out = _msg_out(msg, current_user)
    await publish_chat_event(
        targets,
        {"type": "new_message", "conversation_id": str(conv.conversation_id), "message": out.model_dump(mode="json")},
    )
    return out


@router.post("/messages/groups/{conversation_id}/members")
async def add_group_member(
    conversation_id: uuid.UUID,
    payload: GroupAddMemberRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    conv, _ = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    if conv.type != "group":
        raise HTTPException(status_code=400, detail="Not a group chat")

    target = await user_by_username(db, payload.username)
    existing = await db.scalar(
        select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == target.user_id,
        )
    )
    if existing is None:
        db.add(
            ConversationMember(
                conversation_id=conversation_id,
                user_id=target.user_id,
                role="member",
            )
        )
        await db.commit()
    return {"status": "added", "username": target.username}


@router.get("/messages/with/{username}", response_model=ConversationThreadResponse)
async def get_thread_with_user(
    username: str,
    db: DbSession,
    current_user: CurrentUser,
    limit: int = Query(default=40, ge=1, le=200),
    before: datetime | None = Query(default=None),
) -> ConversationThreadResponse:
    """Fetch or create a DM conversation with `username` and mark incoming messages read."""
    peer = await user_by_username(db, username)
    if peer.user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="Cannot message yourself")

    u1, u2 = _ordered_pair(current_user.user_id, peer.user_id)
    conv = await db.scalar(
        select(Conversation).where(
            Conversation.type == "dm",
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    if conv is None:
        conv = Conversation(type="dm", user1_id=u1, user2_id=u2)
        db.add(conv)
        await db.flush()

    await _mark_conversation_read(db, conv, current_user.user_id)

    msgs, has_more = await _fetch_messages_page(db, conv.conversation_id, limit, before)

    is_on, last_seen = await get_presence(peer.user_id)

    return ConversationThreadResponse(
        conversation_id=conv.conversation_id,
        type="dm",
        name=peer.display_name,
        avatar_url=peer.avatar_url,
        peer=_public(peer),
        is_online=is_on,
        last_seen_at=last_seen,
        has_more=has_more,
        messages=[_msg_out(m) for m in msgs],
    )


@router.post("/messages/with/{username}", response_model=DirectMessageOut)
async def send_message_to_user(
    username: str,
    payload: DirectMessageCreate,
    db: DbSession,
    current_user: CurrentUser,
) -> DirectMessageOut:
    """Send a DM (text, image, or <=60s video) to `username`."""
    peer = await user_by_username(db, username)
    if peer.user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="Cannot message yourself")

    body_text = payload.body.strip()
    if payload.message_type == "text" and not body_text:
        raise HTTPException(status_code=422, detail="Message cannot be empty")
    if payload.message_type in ("image", "video") and not payload.media_url:
        raise HTTPException(status_code=422, detail="media_url is required for media messages")

    u1, u2 = _ordered_pair(current_user.user_id, peer.user_id)
    conv = await db.scalar(
        select(Conversation).where(
            Conversation.type == "dm",
            Conversation.user1_id == u1,
            Conversation.user2_id == u2,
        )
    )
    now = datetime.now(timezone.utc)
    if conv is None:
        conv = Conversation(type="dm", user1_id=u1, user2_id=u2, last_message_at=now)
        db.add(conv)
        await db.flush()
    else:
        conv.last_message_at = now

    msg = DirectMessage(
        conversation_id=conv.conversation_id,
        sender_id=current_user.user_id,
        recipient_id=peer.user_id,
        body=body_text,
        message_type=payload.message_type,
        media_url=payload.media_url,
        thumbnail_url=payload.thumbnail_url,
        duration_sec=payload.duration_sec,
        reply_to_id=payload.reply_to_id,
        is_read=False,
        created_at=now,
    )
    db.add(msg)
    await db.commit()
    await db.refresh(msg)

    out = _msg_out(msg, current_user)
    await publish_chat_event(
        [current_user.user_id, peer.user_id],
        {"type": "new_message", "conversation_id": str(conv.conversation_id), "message": out.model_dump(mode="json")},
    )
    return out


@router.patch("/messages/{message_id}", response_model=DirectMessageOut)
async def edit_message(
    message_id: uuid.UUID,
    payload: DirectMessageUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> DirectMessageOut:
    """Edit the text/caption of a message sent by the current user."""
    msg = await db.get(DirectMessage, message_id)
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found")
    if msg.sender_id != current_user.user_id:
        raise HTTPException(status_code=403, detail="You can only edit your own messages")

    new_body = payload.body.strip()
    if not new_body:
        raise HTTPException(status_code=400, detail="Message body cannot be empty")

    msg.body = new_body
    msg.edited_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(msg)

    conv = await db.get(Conversation, msg.conversation_id)
    recipient_ids: list[uuid.UUID] = [current_user.user_id]
    if conv is not None:
        if conv.type == "group":
            member_rows = (
                await db.scalars(
                    select(ConversationMember.user_id).where(
                        ConversationMember.conversation_id == conv.conversation_id
                    )
                )
            ).all()
            recipient_ids = list(member_rows) or recipient_ids
        else:
            recipient_ids = [uid for uid in (conv.user1_id, conv.user2_id) if uid is not None]

    out = _msg_out(msg, current_user)
    await publish_chat_event(
        recipient_ids,
        {
            "type": "message_edited",
            "conversation_id": str(msg.conversation_id),
            "message": out.model_dump(mode="json"),
        },
    )
    return out


@router.websocket("/ws/chat")
async def chat_websocket(websocket: WebSocket, token: str = Query(default="")) -> None:
    """Real-time WebSocket for DMs, group chats, and typing indicators."""
    payload = decode_token(token, "access") if token else None
    sub = payload.get("sub") if payload else None
    if not sub:
        await websocket.close(code=4401)
        return
    try:
        user_id = uuid.UUID(sub)
    except ValueError:
        await websocket.close(code=4401)
        return

    await register_ws(user_id, websocket)
    await mark_online(user_id)

    try:
        while True:
            raw = await websocket.receive_text()
            await mark_online(user_id)
            try:
                evt = json.loads(raw)
            except ValueError:
                continue
            evt_type = evt.get("type")
            if evt_type == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
                continue
            if evt_type == "mark_read" and evt.get("conversation_id"):
                try:
                    cid = uuid.UUID(str(evt["conversation_id"]))
                    async with AsyncSessionLocal() as db:
                        conv, _ = await _get_conv_and_authorize(db, cid, user_id)
                        await _mark_conversation_read(db, conv, user_id)
                except Exception:
                    pass
                continue
            if evt_type == "typing" and evt.get("conversation_id"):
                try:
                    cid = uuid.UUID(str(evt["conversation_id"]))
                    async with AsyncSessionLocal() as db:
                        _, targets = await _get_conv_and_authorize(db, cid, user_id)
                    other_targets = [t for t in targets if t != user_id]
                    await publish_chat_event(
                        other_targets,
                        {
                            "type": "typing",
                            "conversation_id": str(cid),
                            "user_id": str(user_id),
                        },
                    )
                except Exception:
                    pass
    except WebSocketDisconnect:
        unregister_ws(user_id, websocket)
    except Exception:
        unregister_ws(user_id, websocket)
