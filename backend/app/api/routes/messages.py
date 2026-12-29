from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, user_by_username
from app.core.database import AsyncSessionLocal
from app.core.security import decode_token
from app.services.fcm import send_fcm_data
from app.models import (
    Conversation,
    ConversationMember,
    DirectMessage,
    Notification,
    PnLRecord,
    User,
)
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
    GroupMemberUpdateRequest,
    GroupUpdateRequest,
    PnlMessageSnapshot,
    PublicUser,
)
from app.services.chat_pubsub import publish_chat_event, register_ws, unregister_ws
from app.services.group_pnl import compute_pnl_stats_by_group
from app.services.presence import get_presence, get_presence_batch, mark_offline, mark_online
from app.services.trader_tags import resolve_stored_trader_tag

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
        trader_tag=resolve_stored_trader_tag(user),
    )


def _ordered_pair(a: uuid.UUID, b: uuid.UUID) -> tuple[uuid.UUID, uuid.UUID]:
    return (a, b) if str(a) < str(b) else (b, a)


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _user_deleted_cutoff(conv: Conversation, user_id: uuid.UUID) -> datetime | None:
    if conv.type == "group":
        m = next((mem for mem in conv.members if mem.user_id == user_id), None)
        return _as_utc(m.hidden_at) if m else None
    if conv.user1_id == user_id:
        return _as_utc(conv.user1_deleted_at)
    if conv.user2_id == user_id:
        return _as_utc(conv.user2_deleted_at)
    return None


def _can_user_send(conv: Conversation, user_id: uuid.UUID) -> tuple[bool, bool]:
    """Return (can_send, is_admin) for `user_id` in `conv`."""
    if conv.type != "group":
        return True, False
    member = next((m for m in conv.members if m.user_id == user_id), None)
    if member is None:
        return False, False
    is_admin = member.role == "admin"
    if is_admin:
        return True, True
    perm = conv.post_permission or "everyone"
    if perm == "admins":
        return False, False
    if perm == "selected":
        return bool(member.can_send), False
    return True, False


async def _fetch_messages_page(
    db: DbSession,
    conversation_id: uuid.UUID,
    limit: int,
    before: datetime | None = None,
    min_created_at: datetime | None = None,
) -> tuple[list[DirectMessage], bool]:
    """Fetch the newest `limit` messages (optionally before `before`) in chronological order."""
    stmt = (
        select(DirectMessage)
        .options(selectinload(DirectMessage.sender))
        .where(DirectMessage.conversation_id == conversation_id)
    )
    if before is not None:
        stmt = stmt.where(DirectMessage.created_at < before)
    if min_created_at is not None:
        stmt = stmt.where(DirectMessage.created_at > min_created_at)
    rows = (
        await db.scalars(
            stmt.order_by(DirectMessage.created_at.desc()).limit(limit + 1)
        )
    ).all()
    has_more = len(rows) > limit
    return list(reversed(rows[:limit])), has_more


def _msg_out(m: DirectMessage, sender: User | None = None) -> DirectMessageOut:
    s = sender or getattr(m, "sender", None)
    pnl_data: PnlMessageSnapshot | None = None
    if m.pnl_snapshot:
        try:
            pnl_data = PnlMessageSnapshot.model_validate_json(m.pnl_snapshot)
        except Exception:
            pnl_data = None
    return DirectMessageOut(
        message_id=m.message_id,
        client_msg_id=m.client_msg_id,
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
        pnl_record_id=m.pnl_record_id,
        pnl_data=pnl_data,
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
    if m.message_type == "pnl":
        return "📊 Shared P&L"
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
        # 1) SQL grouped unread count for DM conversations
        unread_rows = (
            await db.execute(
                select(DirectMessage.conversation_id, func.count())
                .where(
                    DirectMessage.conversation_id.in_(conv_ids),
                    DirectMessage.recipient_id == current_user.user_id,
                    DirectMessage.is_read.is_(False),
                )
                .group_by(DirectMessage.conversation_id)
            )
        ).all()
        for cid, cnt in unread_rows:
            dm_unread_map[cid] = int(cnt)

        # 2) Fetch only the latest message per conversation (never scan full history)
        latest_subq = (
            select(
                DirectMessage.conversation_id.label("cid"),
                func.max(DirectMessage.created_at).label("max_ts"),
            )
            .where(DirectMessage.conversation_id.in_(conv_ids))
            .group_by(DirectMessage.conversation_id)
            .subquery()
        )
        latest_msgs = (
            await db.scalars(
                select(DirectMessage)
                .options(selectinload(DirectMessage.sender))
                .join(
                    latest_subq,
                    (DirectMessage.conversation_id == latest_subq.c.cid)
                    & (DirectMessage.created_at == latest_subq.c.max_ts),
                )
                .order_by(DirectMessage.created_at.desc())
            )
        ).all()
        for m in latest_msgs:
            if m.conversation_id not in last_msg_map:
                last_msg_map[m.conversation_id] = m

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
    group_cids = [c.conversation_id for c in convs if c.type == "group"]
    group_pnl_map = await compute_pnl_stats_by_group(db, group_cids)

    previews: list[ConversationPreviewOut] = []
    total_unread = 0
    for c in convs:
        last_msg = last_msg_map.get(c.conversation_id)
        cutoff = _user_deleted_cutoff(c, current_user.user_id)
        last_activity = _as_utc(last_msg.created_at if last_msg else c.last_message_at)
        if cutoff is not None and last_activity is not None and last_activity <= cutoff:
            continue
        if last_msg is not None and cutoff is not None and _as_utc(last_msg.created_at) <= cutoff:  # type: ignore[operator]
            last_msg = None

        if c.type == "group":
            my_member = next(
                (m for m in c.members if m.user_id == current_user.user_id), None
            )
            # Count group unread messages since last_read_at (and after hidden_at)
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
                read_floor = _as_utc(my_member.last_read_at)
                if cutoff is not None and (read_floor is None or cutoff > read_floor):
                    read_floor = cutoff
                if read_floor:
                    q_unread = q_unread.where(DirectMessage.created_at > read_floor)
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
                    description=c.description,
                    avatar_url=c.avatar_url,
                    is_announcement=bool(c.is_announcement),
                    post_permission=c.post_permission or "everyone",
                    member_count=len(c.members),
                    peer=None,
                    last_message=_preview_text(last_msg),
                    last_sender_name=last_msg.sender.display_name if last_msg and last_msg.sender else None,
                    last_message_at=last_msg.created_at if last_msg else c.last_message_at,
                    unread_count=unread,
                    is_online=any_online,
                    last_seen_at=None,
                    cumulative_verified_pnl=(
                        group_pnl_map[c.conversation_id].cumulative_verified_pnl
                        if c.conversation_id in group_pnl_map
                        else 0.0
                    ),
                    verified_shares_count=(
                        group_pnl_map[c.conversation_id].verified_shares_count
                        if c.conversation_id in group_pnl_map
                        else 0
                    ),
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
                    last_seen_at=last_seen or peer.last_login_at,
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

    cutoff = _user_deleted_cutoff(conv, current_user.user_id)
    msgs, has_more = await _fetch_messages_page(
        db, conv.conversation_id, limit, before, min_created_at=cutoff
    )

    if conv.type == "group":
        member_ids = [m.user_id for m in conv.members]
        p_map = await get_presence_batch(member_ids)
        sorted_members = sorted(
            conv.members,
            key=lambda m: (0 if m.role == "admin" else 1, m.joined_at),
        )
        members_out = [
            GroupMemberOut(
                user=_public(m.user),
                role=m.role,
                can_send=bool(m.can_send),
                is_online=p_map.get(m.user_id, (False, None))[0],
                last_seen_at=p_map.get(m.user_id, (False, None))[1] or m.user.last_login_at,
                joined_at=m.joined_at,
            )
            for m in sorted_members
        ]
        any_online = any(
            m.is_online for m in members_out if m.user.user_id != current_user.user_id
        )
        can_send, is_admin = _can_user_send(conv, current_user.user_id)
        group_stats_map = await compute_pnl_stats_by_group(db, [conv.conversation_id])
        return ConversationThreadResponse(
            conversation_id=conv.conversation_id,
            type="group",
            name=conv.name,
            description=conv.description,
            avatar_url=conv.avatar_url,
            is_announcement=bool(conv.is_announcement),
            post_permission=conv.post_permission or "everyone",
            can_current_user_send=can_send,
            is_current_user_admin=is_admin,
            community_id=conv.community_id,
            created_at=conv.created_at,
            members=members_out,
            is_online=any_online,
            has_more=has_more,
            pnl_stats=group_pnl_map_val if (group_pnl_map_val := group_stats_map.get(conv.conversation_id)) else None,
            messages=[_msg_out(m) for m in msgs],
        )

    peer = conv.user2 if conv.user1_id == current_user.user_id else conv.user1
    is_on, last_seen = await get_presence(peer.user_id) if peer else (False, None)
    return ConversationThreadResponse(
        conversation_id=conv.conversation_id,
        type="dm",
        name=peer.display_name if peer else None,
        avatar_url=peer.avatar_url if peer else None,
        created_at=conv.created_at,
        peer=_public(peer) if peer else None,
        is_online=is_on,
        last_seen_at=(last_seen or peer.last_login_at) if peer else None,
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
    """Update a group chat's name, description, photo, or posting permission (admins only)."""
    conv = await db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.members))
        .where(Conversation.conversation_id == conversation_id, Conversation.type == "group")
    )
    if conv is None:
        raise HTTPException(status_code=404, detail="Group not found")
    me = next((m for m in conv.members if m.user_id == current_user.user_id), None)
    if me is None:
        raise HTTPException(status_code=403, detail="Not a member of this group")
    if me.role != "admin":
        raise HTTPException(status_code=403, detail="Only group admins can update group settings")

    if "name" in payload.model_fields_set and payload.name is not None:
        conv.name = payload.name.strip()
    if "description" in payload.model_fields_set:
        conv.description = payload.description.strip() if payload.description else None
    if "avatar_url" in payload.model_fields_set:
        conv.avatar_url = payload.avatar_url.strip() if payload.avatar_url else None
    if "post_permission" in payload.model_fields_set and payload.post_permission is not None:
        conv.post_permission = payload.post_permission
    await db.commit()
    await db.refresh(conv)

    targets = [m.user_id for m in conv.members]
    await publish_chat_event(
        targets,
        {"type": "group_updated", "conversation_id": str(conv.conversation_id)},
    )
    return ConversationPreviewOut(
        conversation_id=conv.conversation_id,
        type="group",
        name=conv.name,
        description=conv.description,
        avatar_url=conv.avatar_url,
        is_announcement=bool(conv.is_announcement),
        post_permission=conv.post_permission or "everyone",
        member_count=len(conv.members),
        last_message_at=conv.last_message_at,
    )


@router.patch("/messages/groups/{conversation_id}/members/{member_user_id}")
async def update_group_member(
    conversation_id: uuid.UUID,
    member_user_id: uuid.UUID,
    payload: GroupMemberUpdateRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, object]:
    """Admin-only: promote/demote a member or toggle their can_send permission."""
    conv, targets = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    if conv.type != "group":
        raise HTTPException(status_code=400, detail="Not a group chat")
    me = next((m for m in conv.members if m.user_id == current_user.user_id), None)
    if me is None or me.role != "admin":
        raise HTTPException(status_code=403, detail="Only group admins can manage members")

    target = next((m for m in conv.members if m.user_id == member_user_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found in this group")

    if payload.role is not None:
        if payload.role == "member" and target.role == "admin":
            admin_count = sum(1 for m in conv.members if m.role == "admin")
            if admin_count <= 1:
                raise HTTPException(status_code=400, detail="Group must have at least one admin")
        target.role = payload.role
    if payload.can_send is not None:
        target.can_send = payload.can_send

    await db.commit()
    await publish_chat_event(
        targets,
        {"type": "group_updated", "conversation_id": str(conv.conversation_id)},
    )
    return {"status": "ok", "role": target.role, "can_send": target.can_send}


@router.delete("/messages/groups/{conversation_id}/members/{member_user_id}")
async def remove_group_member(
    conversation_id: uuid.UUID,
    member_user_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    """Admin-only: remove a member from the group."""
    conv, targets = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    if conv.type != "group":
        raise HTTPException(status_code=400, detail="Not a group chat")
    me = next((m for m in conv.members if m.user_id == current_user.user_id), None)
    if me is None or me.role != "admin":
        raise HTTPException(status_code=403, detail="Only group admins can remove members")
    if member_user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="Use leave endpoint to exit the group")

    target = next((m for m in conv.members if m.user_id == member_user_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found")

    await db.delete(target)
    await db.commit()
    await publish_chat_event(
        targets,
        {"type": "group_updated", "conversation_id": str(conv.conversation_id)},
    )
    return {"status": "ok"}


@router.post("/messages/conversations/{conversation_id}/leave")
async def leave_group_conversation(
    conversation_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    """Leave a group chat (promotes oldest member if the last admin leaves)."""
    conv, targets = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    if conv.type != "group":
        raise HTTPException(status_code=400, detail="Only group chats can be left")

    me = next((m for m in conv.members if m.user_id == current_user.user_id), None)
    if me is None:
        raise HTTPException(status_code=400, detail="Not a member of this group")

    others = [m for m in conv.members if m.user_id != current_user.user_id]
    if me.role == "admin" and others and not any(m.role == "admin" for m in others):
        oldest = sorted(others, key=lambda m: m.joined_at)[0]
        oldest.role = "admin"

    await db.delete(me)
    await db.commit()
    await publish_chat_event(
        [t for t in targets if t != current_user.user_id],
        {"type": "group_updated", "conversation_id": str(conv.conversation_id)},
    )
    return {"status": "ok"}


@router.delete("/messages/conversations/{conversation_id}")
async def delete_conversation_from_list(
    conversation_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    """WhatsApp-style delete chat from your chat list (hides history up to now)."""
    conv, _ = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    now = datetime.now(timezone.utc)
    if conv.type == "group":
        me = next((m for m in conv.members if m.user_id == current_user.user_id), None)
        if me:
            me.hidden_at = now
            me.last_read_at = now
    else:
        if conv.user1_id == current_user.user_id:
            conv.user1_deleted_at = now
        elif conv.user2_id == current_user.user_id:
            conv.user2_deleted_at = now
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
    return {"status": "ok"}


@router.post("/messages/conversations/{conversation_id}", response_model=DirectMessageOut)
async def send_message_to_conversation(
    conversation_id: uuid.UUID,
    payload: DirectMessageCreate,
    db: DbSession,
    current_user: CurrentUser,
) -> DirectMessageOut:
    """Send text, image, or <=60s video to a DM or Group conversation."""
    conv, targets = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    if conv.type == "group":
        can_send, _ = _can_user_send(conv, current_user.user_id)
        if not can_send:
            detail = (
                "Only admins can send messages in this channel"
                if (conv.post_permission or "everyone") == "admins"
                else "Only selected members and admins can send messages in this group"
            )
            raise HTTPException(status_code=403, detail=detail)
    body_text = payload.body.strip()

    if payload.message_type == "text" and not body_text:
        raise HTTPException(status_code=422, detail="Message cannot be empty")
    if payload.message_type in ("image", "video") and not payload.media_url:
        raise HTTPException(status_code=422, detail="media_url is required for media messages")
    if payload.message_type == "video" and payload.duration_sec is not None and payload.duration_sec > 60:
        raise HTTPException(status_code=422, detail="Video duration cannot exceed 60 seconds")

    pnl_snapshot_json: str | None = None
    if payload.message_type == "pnl":
        if payload.pnl_record_id is None:
            raise HTTPException(status_code=422, detail="pnl_record_id is required for P&L messages")
        rec = await db.scalar(
            select(PnLRecord).where(
                PnLRecord.record_id == payload.pnl_record_id,
                PnLRecord.user_id == current_user.user_id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=404, detail="P&L record not found")
        snap = PnlMessageSnapshot(
            record_id=rec.record_id,
            date=rec.date,
            net_pnl=float(rec.net_pnl),
            is_verified=bool(rec.is_verified),
            broker_source=rec.broker_source,
            trade_count=int(rec.trade_count or 0),
            trade_details=rec.trade_details,
            notes=rec.notes,
        )
        pnl_snapshot_json = snap.model_dump_json()

    if payload.reply_to_id is not None:
        ref = await db.scalar(
            select(DirectMessage.message_id).where(
                DirectMessage.message_id == payload.reply_to_id,
                DirectMessage.conversation_id == conv.conversation_id,
            )
        )
        if ref is None:
            raise HTTPException(status_code=400, detail="Replied message does not belong to this conversation")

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

    client_msg_id = (payload.client_msg_id or "").strip() or None
    if client_msg_id:
        existing = await db.scalar(
            select(DirectMessage).where(
                DirectMessage.sender_id == current_user.user_id,
                DirectMessage.client_msg_id == client_msg_id,
            )
        )
        if existing is not None:
            return _msg_out(existing, current_user)

    msg = DirectMessage(
        client_msg_id=client_msg_id,
        conversation_id=conv.conversation_id,
        sender_id=current_user.user_id,
        recipient_id=recipient_id,
        body=body_text,
        message_type=payload.message_type,
        media_url=payload.media_url,
        thumbnail_url=payload.thumbnail_url,
        duration_sec=payload.duration_sec,
        pnl_record_id=payload.pnl_record_id if payload.message_type == "pnl" else None,
        pnl_snapshot=pnl_snapshot_json,
        reply_to_id=payload.reply_to_id,
        is_read=False,
        created_at=now,
    )
    db.add(msg)

    if conv.type == "group" and "@" in body_text:
        handles = {h.lower() for h in re.findall(r"@([a-zA-Z0-9_]{2,32})", body_text)}
        if handles:
            notified = 0
            for member in conv.members:
                if member.user_id == current_user.user_id:
                    continue
                if member.user and member.user.username.lower() in handles:
                    db.add(
                        Notification(
                            user_id=member.user_id,
                            type="mention",
                            title=f"{current_user.display_name} mentioned you",
                            body=f"in {conv.name or 'Group'}: {body_text[:100]}",
                            href="/community",
                            created_at=now,
                        )
                    )
                    notified += 1
                    if notified >= 10:
                        break

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        if client_msg_id:
            existing = await db.scalar(
                select(DirectMessage).where(
                    DirectMessage.sender_id == current_user.user_id,
                    DirectMessage.client_msg_id == client_msg_id,
                )
            )
            if existing is not None:
                return _msg_out(existing, current_user)
        raise
    await db.refresh(msg)

    out = _msg_out(msg, current_user)
    await publish_chat_event(
        targets,
        {"type": "new_message", "conversation_id": str(conv.conversation_id), "message": out.model_dump(mode="json")},
    )
    fcm_recipients = [t for t in targets if t != current_user.user_id]
    if fcm_recipients:
        preview = (
            f"📷 {msg.body}".strip()
            if msg.message_type == "image"
            else f"🎥 {msg.body}".strip()
            if msg.message_type == "video"
            else "📊 Shared Verified P&L"
            if msg.message_type == "pnl"
            else (msg.body or "New message")
        )
        sender_label = (
            f"{current_user.display_name or current_user.username} in {conv.name}"
            if conv.type == "group" and conv.name
            else (current_user.display_name or current_user.username)
        )
        await send_fcm_data(
            db,
            fcm_recipients,
            {
                "type": "chat",
                "sender_name": sender_label,
                "body": preview[:140],
                "conversation_id": str(conv.conversation_id),
                "message_id": str(msg.message_id),
            },
        )
        await db.commit()
    return out


@router.post("/messages/groups/{conversation_id}/members")
async def add_group_member(
    conversation_id: uuid.UUID,
    payload: GroupAddMemberRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    conv, targets = await _get_conv_and_authorize(db, conversation_id, current_user.user_id)
    if conv.type != "group":
        raise HTTPException(status_code=400, detail="Not a group chat")
    me = next((m for m in conv.members if m.user_id == current_user.user_id), None)
    if me is None or me.role != "admin":
        raise HTTPException(status_code=403, detail="Only group admins can add members")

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
                can_send=(conv.post_permission != "selected"),
            )
        )
        await db.commit()
        await publish_chat_event(
            [*targets, target.user_id],
            {"type": "group_updated", "conversation_id": str(conv.conversation_id)},
        )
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

    cutoff = _user_deleted_cutoff(conv, current_user.user_id)
    msgs, has_more = await _fetch_messages_page(
        db, conv.conversation_id, limit, before, min_created_at=cutoff
    )

    is_on, last_seen = await get_presence(peer.user_id)

    return ConversationThreadResponse(
        conversation_id=conv.conversation_id,
        type="dm",
        name=peer.display_name,
        avatar_url=peer.avatar_url,
        created_at=conv.created_at,
        peer=_public(peer),
        is_online=is_on,
        last_seen_at=last_seen or peer.last_login_at,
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

    pnl_snapshot_json: str | None = None
    if payload.message_type == "pnl":
        if payload.pnl_record_id is None:
            raise HTTPException(status_code=422, detail="pnl_record_id is required for P&L messages")
        rec = await db.scalar(
            select(PnLRecord).where(
                PnLRecord.record_id == payload.pnl_record_id,
                PnLRecord.user_id == current_user.user_id,
            )
        )
        if rec is None:
            raise HTTPException(status_code=404, detail="P&L record not found")
        pnl_snapshot_json = PnlMessageSnapshot(
            record_id=rec.record_id,
            date=rec.date,
            net_pnl=float(rec.net_pnl),
            is_verified=bool(rec.is_verified),
            broker_source=rec.broker_source,
            trade_count=int(rec.trade_count or 0),
            trade_details=rec.trade_details,
            notes=rec.notes,
        ).model_dump_json()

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

    client_msg_id = (payload.client_msg_id or "").strip() or None
    if client_msg_id:
        existing = await db.scalar(
            select(DirectMessage).where(
                DirectMessage.sender_id == current_user.user_id,
                DirectMessage.client_msg_id == client_msg_id,
            )
        )
        if existing is not None:
            return _msg_out(existing, current_user)

    msg = DirectMessage(
        client_msg_id=client_msg_id,
        conversation_id=conv.conversation_id,
        sender_id=current_user.user_id,
        recipient_id=peer.user_id,
        body=body_text,
        message_type=payload.message_type,
        media_url=payload.media_url,
        thumbnail_url=payload.thumbnail_url,
        duration_sec=payload.duration_sec,
        pnl_record_id=payload.pnl_record_id if payload.message_type == "pnl" else None,
        pnl_snapshot=pnl_snapshot_json,
        reply_to_id=payload.reply_to_id,
        is_read=False,
        created_at=now,
    )
    db.add(msg)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        if client_msg_id:
            existing = await db.scalar(
                select(DirectMessage).where(
                    DirectMessage.sender_id == current_user.user_id,
                    DirectMessage.client_msg_id == client_msg_id,
                )
            )
            if existing is not None:
                return _msg_out(existing, current_user)
        raise
    await db.refresh(msg)

    out = _msg_out(msg, current_user)
    await publish_chat_event(
        [current_user.user_id, peer.user_id],
        {"type": "new_message", "conversation_id": str(conv.conversation_id), "message": out.model_dump(mode="json")},
    )
    if peer.user_id != current_user.user_id:
        preview = (
            f"📷 {msg.body}".strip()
            if msg.message_type == "image"
            else f"🎥 {msg.body}".strip()
            if msg.message_type == "video"
            else "📊 Shared Verified P&L"
            if msg.message_type == "pnl"
            else (msg.body or "New message")
        )
        await send_fcm_data(
            db,
            [peer.user_id],
            {
                "type": "chat",
                "sender_name": current_user.display_name or current_user.username,
                "body": preview[:140],
                "conversation_id": str(conv.conversation_id),
                "message_id": str(msg.message_id),
            },
        )
        await db.commit()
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


@router.delete("/messages/{message_id}")
async def delete_message(
    message_id: uuid.UUID,
    current_user: CurrentUser,
    db: DbSession,
) -> dict[str, str]:
    """Delete a message (allowed for sender, or for group admins in group chats)."""
    msg = await db.get(DirectMessage, message_id)
    if msg is None:
        raise HTTPException(status_code=404, detail="Message not found")

    conv = await db.scalar(
        select(Conversation)
        .options(selectinload(Conversation.members))
        .where(Conversation.conversation_id == msg.conversation_id)
    )
    is_group_admin = bool(
        conv
        and conv.type == "group"
        and any(m.user_id == current_user.user_id and m.role == "admin" for m in conv.members)
    )
    if msg.sender_id != current_user.user_id and not is_group_admin:
        raise HTTPException(status_code=403, detail="Not authorized to delete this message")

    conv_id = msg.conversation_id
    recipient_ids: list[uuid.UUID] = [current_user.user_id]
    if conv is not None:
        if conv.type == "group":
            recipient_ids = [m.user_id for m in conv.members] or recipient_ids
        else:
            recipient_ids = [uid for uid in (conv.user1_id, conv.user2_id) if uid is not None]

    await db.execute(delete(DirectMessage).where(DirectMessage.message_id == message_id))
    await db.commit()

    await publish_chat_event(
        recipient_ids,
        {
            "type": "message_deleted",
            "conversation_id": str(conv_id),
            "message_id": str(message_id),
        },
    )
    return {"status": "ok"}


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
        if unregister_ws(user_id, websocket):
            await mark_offline(user_id)
    except Exception:
        if unregister_ws(user_id, websocket):
            await mark_offline(user_id)
