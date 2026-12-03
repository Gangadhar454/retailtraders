from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.models import Community, CommunityMember, Conversation, ConversationMember
from app.schemas import (
    CommunityCreateRequest,
    CommunityGroupCreateRequest,
    CommunityGroupOut,
    CommunityOut,
    CommunityUpdateRequest,
)

router = APIRouter(prefix="/communities", tags=["communities"])


def _to_out(c: Community, current_user_id: uuid.UUID | None) -> CommunityOut:
    member_ids = {m.user_id for m in c.members}
    is_member = bool(current_user_id and current_user_id in member_ids)
    is_admin = bool(
        current_user_id
        and any(m.user_id == current_user_id and m.role == "admin" for m in c.members)
    )
    groups_out = [
        CommunityGroupOut(
            conversation_id=g.conversation_id,
            name=g.name or "Group",
            avatar_url=g.avatar_url,
            member_count=len(g.members),
        )
        for g in c.groups
    ]
    return CommunityOut(
        community_id=c.community_id,
        name=c.name,
        description=c.description,
        avatar_url=c.avatar_url,
        member_count=len(c.members),
        is_member=is_member,
        is_admin=is_admin,
        groups=groups_out,
        created_at=c.created_at,
    )


@router.get("", response_model=list[CommunityOut])
async def list_communities(
    db: DbSession,
    current_user: OptionalUser = None,
) -> list[CommunityOut]:
    rows = (
        await db.scalars(
            select(Community)
            .options(
                selectinload(Community.members),
                selectinload(Community.groups).selectinload(Conversation.members),
            )
            .order_by(Community.created_at.desc())
        )
    ).all()
    uid = current_user.user_id if current_user else None
    return [_to_out(c, uid) for c in rows]


@router.post("", response_model=CommunityOut)
async def create_community(
    payload: CommunityCreateRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> CommunityOut:
    name = payload.name.strip()
    if len(name) < 2:
        raise HTTPException(status_code=422, detail="Community name is too short")

    now = datetime.now(timezone.utc)
    comm = Community(
        name=name,
        description=payload.description.strip() if payload.description else None,
        avatar_url=payload.avatar_url.strip() if payload.avatar_url else None,
        created_by=current_user.user_id,
        created_at=now,
    )
    db.add(comm)
    await db.flush()

    db.add(
        CommunityMember(
            community_id=comm.community_id,
            user_id=current_user.user_id,
            role="admin",
        )
    )

    # Auto-create Announcements group just like WhatsApp Communities
    ann = Conversation(
        type="group",
        name=f"{name} · Announcements",
        created_by=current_user.user_id,
        community_id=comm.community_id,
        last_message_at=now,
        created_at=now,
    )
    db.add(ann)
    await db.flush()
    db.add(
        ConversationMember(
            conversation_id=ann.conversation_id,
            user_id=current_user.user_id,
            role="admin",
            last_read_at=now,
        )
    )

    await db.commit()
    loaded = await db.scalar(
        select(Community)
        .options(
            selectinload(Community.members),
            selectinload(Community.groups).selectinload(Conversation.members),
        )
        .where(Community.community_id == comm.community_id)
    )
    return _to_out(loaded, current_user.user_id)  # type: ignore[arg-type]


@router.post("/{community_id}/join", response_model=CommunityOut)
async def join_community(
    community_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> CommunityOut:
    comm = await db.scalar(
        select(Community)
        .options(
            selectinload(Community.members),
            selectinload(Community.groups).selectinload(Conversation.members),
        )
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")

    if not any(m.user_id == current_user.user_id for m in comm.members):
        db.add(
            CommunityMember(
                community_id=comm.community_id,
                user_id=current_user.user_id,
                role="member",
            )
        )
        for g in comm.groups:
            if not any(gm.user_id == current_user.user_id for gm in g.members):
                db.add(
                    ConversationMember(
                        conversation_id=g.conversation_id,
                        user_id=current_user.user_id,
                        role="member",
                    )
                )
        await db.commit()

    refreshed = await db.scalar(
        select(Community)
        .options(
            selectinload(Community.members),
            selectinload(Community.groups).selectinload(Conversation.members),
        )
        .where(Community.community_id == community_id)
    )
    return _to_out(refreshed, current_user.user_id)  # type: ignore[arg-type]


@router.post("/{community_id}/groups", response_model=CommunityGroupOut)
async def create_community_group(
    community_id: uuid.UUID,
    payload: CommunityGroupCreateRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> CommunityGroupOut:
    comm = await db.scalar(
        select(Community)
        .options(selectinload(Community.members))
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")
    if not any(m.user_id == current_user.user_id for m in comm.members):
        raise HTTPException(status_code=403, detail="Join the community first")

    now = datetime.now(timezone.utc)
    grp = Conversation(
        type="group",
        name=payload.name.strip(),
        avatar_url=payload.avatar_url.strip() if payload.avatar_url else None,
        created_by=current_user.user_id,
        community_id=comm.community_id,
        last_message_at=now,
        created_at=now,
    )
    db.add(grp)
    await db.flush()

    for m in comm.members:
        db.add(
            ConversationMember(
                conversation_id=grp.conversation_id,
                user_id=m.user_id,
                role="admin" if m.user_id == current_user.user_id else "member",
            )
        )

    await db.commit()
    return CommunityGroupOut(
        conversation_id=grp.conversation_id,
        name=grp.name or payload.name.strip(),
        avatar_url=grp.avatar_url,
        member_count=len(comm.members),
    )


@router.patch("/{community_id}", response_model=CommunityOut)
async def update_community(
    community_id: uuid.UUID,
    payload: CommunityUpdateRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> CommunityOut:
    comm = await db.scalar(
        select(Community)
        .options(
            selectinload(Community.members),
            selectinload(Community.groups).selectinload(Conversation.members),
        )
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")
    is_admin = any(
        m.user_id == current_user.user_id and m.role == "admin"
        for m in comm.members
    )
    if not is_admin:
        raise HTTPException(status_code=403, detail="Only community admins can edit this community")

    if "name" in payload.model_fields_set and payload.name is not None:
        comm.name = payload.name.strip()
    if "description" in payload.model_fields_set:
        comm.description = payload.description.strip() if payload.description else None
    if "avatar_url" in payload.model_fields_set:
        comm.avatar_url = payload.avatar_url.strip() if payload.avatar_url else None

    await db.commit()
    await db.refresh(comm)
    return _to_out(comm, current_user.user_id)
