from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.api.routes.messages import _public as _public_user
from app.models import Community, CommunityMember, Conversation, ConversationMember, User
from app.schemas import (
    CommunityCreateRequest,
    CommunityDetailOut,
    CommunityGroupCreateRequest,
    CommunityGroupOut,
    CommunityMemberOut,
    CommunityMemberRoleRequest,
    CommunityOut,
    CommunityUpdateRequest,
    PnlAggregateStats,
)
from app.services.group_pnl import (
    compute_community_pnl_stats,
    compute_pnl_stats_by_group,
)

router = APIRouter(prefix="/communities", tags=["communities"])


def _to_out(
    c: Community,
    current_user_id: uuid.UUID | None,
    group_stats: dict[uuid.UUID, PnlAggregateStats] | None = None,
    comm_stats: dict[uuid.UUID, PnlAggregateStats] | None = None,
) -> CommunityOut:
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
            is_announcement=bool(g.is_announcement),
            post_permission=g.post_permission or "everyone",
            cumulative_verified_pnl=(
                group_stats[g.conversation_id].cumulative_verified_pnl
                if group_stats and g.conversation_id in group_stats
                else 0.0
            ),
            verified_shares_count=(
                group_stats[g.conversation_id].verified_shares_count
                if group_stats and g.conversation_id in group_stats
                else 0
            ),
        )
        for g in c.groups
    ]
    c_stat = comm_stats.get(c.community_id) if comm_stats else None
    return CommunityOut(
        community_id=c.community_id,
        name=c.name,
        description=c.description,
        avatar_url=c.avatar_url,
        member_count=len(c.members),
        is_member=is_member,
        is_admin=is_admin,
        cumulative_verified_pnl=c_stat.cumulative_verified_pnl if c_stat else 0.0,
        verified_shares_count=c_stat.verified_shares_count if c_stat else 0,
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
    all_group_ids = [g.conversation_id for c in rows for g in c.groups]
    comm_groups_map = {
        c.community_id: [g.conversation_id for g in c.groups] for c in rows
    }
    group_stats = await compute_pnl_stats_by_group(db, all_group_ids)
    comm_stats = await compute_community_pnl_stats(db, comm_groups_map)
    return [_to_out(c, uid, group_stats, comm_stats) for c in rows]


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

    # Auto-create Announcements group just like WhatsApp Communities (admins-only by default)
    ann = Conversation(
        type="group",
        name=f"{name} · Announcements",
        created_by=current_user.user_id,
        community_id=comm.community_id,
        is_announcement=True,
        post_permission="admins",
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
                        can_send=(g.post_permission != "selected"),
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
    is_comm_admin = any(
        m.user_id == current_user.user_id and m.role == "admin" for m in comm.members
    )
    if not is_comm_admin:
        raise HTTPException(
            status_code=403,
            detail="Only community admins can create groups in this community",
        )

    now = datetime.now(timezone.utc)
    post_perm = payload.post_permission
    grp = Conversation(
        type="group",
        name=payload.name.strip(),
        avatar_url=payload.avatar_url.strip() if payload.avatar_url else None,
        created_by=current_user.user_id,
        community_id=comm.community_id,
        post_permission=post_perm,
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
                role="admin" if (m.user_id == current_user.user_id or m.role == "admin") else "member",
                can_send=(post_perm != "selected" or m.role == "admin"),
            )
        )

    await db.commit()
    return CommunityGroupOut(
        conversation_id=grp.conversation_id,
        name=grp.name or payload.name.strip(),
        avatar_url=grp.avatar_url,
        member_count=len(comm.members),
        is_announcement=False,
        post_permission=grp.post_permission,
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


@router.get("/{community_id}", response_model=CommunityDetailOut)
async def get_community_detail(
    community_id: uuid.UUID,
    db: DbSession,
    current_user: OptionalUser = None,
) -> CommunityDetailOut:
    """Return full WhatsApp-style Community Info including groups and member list."""
    comm = await db.scalar(
        select(Community)
        .options(
            selectinload(Community.members)
            .selectinload(CommunityMember.user)
            .selectinload(User.linked_brokers),
            selectinload(Community.groups).selectinload(Conversation.members),
        )
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")

    group_ids = [g.conversation_id for g in comm.groups]
    group_stats = await compute_pnl_stats_by_group(db, group_ids)
    comm_stats = await compute_community_pnl_stats(db, {comm.community_id: group_ids})
    base = _to_out(
        comm,
        current_user.user_id if current_user else None,
        group_stats,
        comm_stats,
    )
    sorted_members = sorted(
        comm.members,
        key=lambda m: (0 if m.role == "admin" else 1, m.joined_at),
    )
    return CommunityDetailOut(
        **base.model_dump(),
        members=[
            CommunityMemberOut(
                user=_public_user(m.user),
                role=m.role,
                joined_at=m.joined_at,
            )
            for m in sorted_members
        ],
        pnl_stats=comm_stats.get(comm.community_id),
    )


@router.patch("/{community_id}/members/{member_user_id}")
async def update_community_member_role(
    community_id: uuid.UUID,
    member_user_id: uuid.UUID,
    payload: CommunityMemberRoleRequest,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    comm = await db.scalar(
        select(Community)
        .options(selectinload(Community.members), selectinload(Community.groups))
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")
    if not any(m.user_id == current_user.user_id and m.role == "admin" for m in comm.members):
        raise HTTPException(status_code=403, detail="Only community admins can manage roles")

    target = next((m for m in comm.members if m.user_id == member_user_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found in community")
    if payload.role == "member" and target.role == "admin":
        admin_count = sum(1 for m in comm.members if m.role == "admin")
        if admin_count <= 1:
            raise HTTPException(status_code=400, detail="Community must have at least one admin")

    target.role = payload.role
    # Sync role in the announcement channel too
    for g in comm.groups:
        if g.is_announcement:
            gm = await db.scalar(
                select(ConversationMember).where(
                    ConversationMember.conversation_id == g.conversation_id,
                    ConversationMember.user_id == member_user_id,
                )
            )
            if gm is not None:
                gm.role = payload.role
    await db.commit()
    return {"status": "ok", "role": payload.role}


@router.delete("/{community_id}/members/{member_user_id}")
async def remove_community_member(
    community_id: uuid.UUID,
    member_user_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    comm = await db.scalar(
        select(Community)
        .options(selectinload(Community.members), selectinload(Community.groups))
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")
    if not any(m.user_id == current_user.user_id and m.role == "admin" for m in comm.members):
        raise HTTPException(status_code=403, detail="Only community admins can remove members")
    if member_user_id == current_user.user_id:
        raise HTTPException(status_code=400, detail="Use leave endpoint to exit the community")

    target = next((m for m in comm.members if m.user_id == member_user_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Member not found")

    await db.delete(target)
    group_ids = [g.conversation_id for g in comm.groups]
    if group_ids:
        await db.execute(
            delete(ConversationMember).where(
                ConversationMember.conversation_id.in_(group_ids),
                ConversationMember.user_id == member_user_id,
            )
        )
    await db.commit()
    return {"status": "ok"}


@router.post("/{community_id}/leave")
async def leave_community(
    community_id: uuid.UUID,
    db: DbSession,
    current_user: CurrentUser,
) -> dict[str, str]:
    comm = await db.scalar(
        select(Community)
        .options(selectinload(Community.members), selectinload(Community.groups))
        .where(Community.community_id == community_id)
    )
    if comm is None:
        raise HTTPException(status_code=404, detail="Community not found")
    me = next((m for m in comm.members if m.user_id == current_user.user_id), None)
    if me is None:
        raise HTTPException(status_code=400, detail="You are not a member of this community")

    others = [m for m in comm.members if m.user_id != current_user.user_id]
    if me.role == "admin" and others and not any(m.role == "admin" for m in others):
        oldest = sorted(others, key=lambda m: m.joined_at)[0]
        oldest.role = "admin"

    await db.delete(me)
    group_ids = [g.conversation_id for g in comm.groups]
    if group_ids:
        await db.execute(
            delete(ConversationMember).where(
                ConversationMember.conversation_id.in_(group_ids),
                ConversationMember.user_id == current_user.user_id,
            )
        )
    await db.commit()
    return {"status": "ok"}
