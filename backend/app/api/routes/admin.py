"""
Admin endpoints for NetPnL / RetailTraders.

Provides secure admin authentication, real vs simulated metric reporting,
and instant burst simulation controls.
"""
from __future__ import annotations

import logging
import random
import secrets
import uuid
from datetime import date, datetime, timezone
from typing import Annotated, Any, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app.api.deps import DbSession, TokenDep
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token, decode_token
from app.models import BrokerPnLDaily, Conversation, DirectMessage, PnLRecord, PnLSource, User
from app.schemas import AdminUserOut, AdminUserPostingOut, UserBlockManualRequest
from app.services.chat_pubsub import publish_chat_event
from app.services.fcm import send_fcm_data
from app.services.pnl_sync import calendar_day_for
from app.simulation.engine import (
    create_random_simulated_users,
    get_admin_metrics,
    purge_simulated_data,
    trigger_burst,
)

logger = logging.getLogger("netpnl.admin")

router = APIRouter(prefix="/admin", tags=["admin"])


class AdminLoginRequest(BaseModel):
    username: str
    password: str


class AdminLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class BurstRequest(BaseModel):
    count: int = Field(default=5, ge=1, le=50, description="Number of traders to burst")


class CreateRandomUsersRequest(BaseModel):
    count: int = Field(ge=1, le=1000, description="Number of random simulated traders to create")


class ToggleSimulationRequest(BaseModel):
    enabled: bool


class PurgeRequest(BaseModel):
    confirm: bool = False


async def get_current_admin(credentials: TokenDep) -> str:
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Admin credentials required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    payload = decode_token(credentials.credentials, "access")
    if (
        not payload
        or payload.get("sub") != settings.admin_username
        or payload.get("role") != "admin"
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired admin session",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return settings.admin_username


AdminDep = Annotated[str, Depends(get_current_admin)]


@router.post("/login", response_model=AdminLoginResponse)
async def admin_login(payload: AdminLoginRequest) -> AdminLoginResponse:
    """Authenticates admin directly from environment variables (.env). Zero DB interaction."""
    valid_user = secrets.compare_digest(
        payload.username.strip(), settings.admin_username.strip()
    )
    valid_pass = secrets.compare_digest(
        payload.password, settings.admin_password
    )

    if not (valid_user and valid_pass):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid admin username or password",
        )

    token = create_access_token(
        subject=settings.admin_username,
        extra={"role": "admin"},
    )
    return AdminLoginResponse(
        access_token=token,
        token_type="bearer",
        username=settings.admin_username,
    )


@router.get("/me")
async def admin_me(admin: AdminDep) -> dict[str, str]:
    """Returns the authenticated admin identity."""
    return {"username": admin, "role": "admin"}


@router.get("/metrics")
async def admin_metrics(admin: AdminDep, db: DbSession) -> dict[str, Any]:
    """Fetches real-time daily and cumulative user and posting metrics."""
    return await get_admin_metrics(db)


async def _create_random_users_task(count: int) -> None:
    try:
        async with AsyncSessionLocal() as db:
            created = await create_random_simulated_users(db, count)
            logger.info("Admin async random user creation finished: created=%d (requested=%d)", created, count)
    except Exception:
        logger.exception("Admin async random user creation failed (requested=%d)", count)


@router.post("/create-random-users", status_code=status.HTTP_202_ACCEPTED)
async def admin_create_random_users(
    admin: AdminDep,
    payload: CreateRandomUsersRequest,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """Queue creation of N random simulated traders asynchronously in the background."""
    background_tasks.add_task(_create_random_users_task, payload.count)
    return {
        "success": True,
        "status": "started",
        "requested": payload.count,
        "message": f"Creating {payload.count} random simulated traders in the background. The simulation engine will automatically start posting from them.",
    }


@router.post("/burst")
async def admin_trigger_burst(
    admin: AdminDep, payload: BurstRequest, db: DbSession
) -> dict[str, Any]:
    """Instantly publishes realistic trades from the 130-cohort for today."""
    trades = await trigger_burst(db, count=payload.count)
    metrics = await get_admin_metrics(db)
    return {
        "success": True,
        "burst_count": len(trades),
        "trades": trades,
        "metrics": metrics,
    }


@router.post("/toggle-simulation")
async def toggle_simulation(
    admin: AdminDep, payload: ToggleSimulationRequest
) -> dict[str, Any]:
    """Enables or pauses the automated market-hours simulation."""
    settings.simulation_enabled = payload.enabled
    return {
        "success": True,
        "simulation_enabled": settings.simulation_enabled,
    }


@router.post("/purge-simulation")
async def admin_purge_simulation(
    admin: AdminDep, payload: PurgeRequest, db: DbSession
) -> dict[str, Any]:
    """Safely removes all simulated data, leaving all real user data intact."""
    if not payload.confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please set confirm=true to proceed with purge",
        )
    result = await purge_simulated_data(db)
    metrics = await get_admin_metrics(db)
    return {
        "success": True,
        "result": result,
        "metrics": metrics,
    }


@router.get("/real-postings", response_model=list[AdminUserPostingOut])
async def get_real_postings(
    admin: AdminDep,
    db: DbSession,
    target_date: date | None = None,
    all_time: bool = Query(default=False),
) -> list[AdminUserPostingOut]:
    """Fetch real user postings for a given date (defaults to today in IST) or all-time."""
    query = (
        select(PnLRecord)
        .join(PnLRecord.user)
        .options(selectinload(PnLRecord.user))
        .where(
            PnLRecord.is_simulated.is_(False),
            User.is_simulated.is_(False),
        )
    )
    if not all_time:
        target = target_date or calendar_day_for()
        query = query.where(PnLRecord.date == target).order_by(PnLRecord.created_at.desc())
    else:
        query = query.order_by(PnLRecord.date.desc(), PnLRecord.created_at.desc()).limit(100)

    records = (await db.scalars(query)).all()

    return [
        AdminUserPostingOut(
            record_id=r.record_id,
            user_id=r.user_id,
            username=r.user.username,
            display_name=r.user.display_name,
            email=r.user.email,
            net_pnl=r.net_pnl,
            is_verified=r.is_verified,
            source=r.source,
            broker_source=r.broker_source,
            has_manual_entry=r.has_manual_entry,
            manual_net_pnl=r.manual_net_pnl,
            trade_count=r.trade_count,
            win_rate=r.win_rate,
            notes=r.notes,
            date=r.date,
            created_at=r.created_at,
            updated_at=r.updated_at,
            is_manual_blocked=bool(getattr(r.user, "is_manual_blocked", False)),
        )
        for r in records
    ]


@router.delete("/postings/{record_id}")
async def admin_delete_posting(
    record_id: uuid.UUID,
    admin: AdminDep,
    db: DbSession,
) -> dict[str, Any]:
    """Deletes a suspicious posting record and associated daily broker records for that day."""
    record = await db.scalar(
        select(PnLRecord).where(PnLRecord.record_id == record_id)
    )
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Posting record not found",
        )

    # Prune any broker daily rows for this user on that date
    await db.execute(
        delete(BrokerPnLDaily).where(
            BrokerPnLDaily.user_id == record.user_id,
            BrokerPnLDaily.date == record.date,
        )
    )
    await db.delete(record)
    await db.commit()

    metrics = await get_admin_metrics(db)
    return {
        "success": True,
        "deleted_record_id": str(record_id),
        "metrics": metrics,
    }



@router.get("/real-users", response_model=list[AdminUserOut])
async def get_real_users(
    admin: AdminDep,
    db: DbSession,
) -> list[AdminUserOut]:
    """Fetch all real registered users with posting statistics and manual block status."""
    users = (
        await db.scalars(
            select(User)
            .options(
                selectinload(User.linked_brokers),
                selectinload(User.pnl_records),
            )
            .where(User.is_simulated.is_(False))
            .order_by(User.created_at.desc())
        )
    ).all()

    out: list[AdminUserOut] = []
    for u in users:
        records = [r for r in u.pnl_records if not r.is_simulated]
        manual_cnt = sum(1 for r in records if r.has_manual_entry or not r.is_verified)
        verified_cnt = sum(1 for r in records if r.is_verified)
        last_date = max((r.date for r in records), default=None)
        has_broker = any(b.is_active for b in u.linked_brokers)

        out.append(
            AdminUserOut(
                user_id=u.user_id,
                username=u.username,
                display_name=u.display_name,
                email=u.email,
                created_at=u.created_at,
                is_active=u.is_active,
                is_manual_blocked=bool(getattr(u, "is_manual_blocked", False)),
                is_verified_publisher=has_broker,
                total_posts=len(records),
                manual_posts=manual_cnt,
                verified_posts=verified_cnt,
                last_post_date=last_date,
            )
        )
    return out


@router.post("/users/{user_id}/block-manual")
async def admin_toggle_manual_block(
    user_id: uuid.UUID,
    payload: UserBlockManualRequest,
    admin: AdminDep,
    db: DbSession,
) -> dict[str, Any]:
    """Blocks or unblocks a real user from submitting manual P&L entries."""
    user = await db.scalar(
        select(User).where(User.user_id == user_id, User.is_simulated.is_(False))
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Real user not found",
        )
    user.is_manual_blocked = payload.blocked
    await db.commit()
    return {
        "success": True,
        "user_id": str(user.user_id),
        "username": user.username,
        "is_manual_blocked": user.is_manual_blocked,
    }


class AdminSimulatedPostRequest(BaseModel):
    user_id: uuid.UUID
    net_pnl: float = Field(..., description="Net P&L amount in INR (positive or negative)")
    broker: Literal["upstox", "angel_one", "dhan"] = "upstox"


@router.get("/simulated-traders")
async def get_simulated_traders(
    admin: AdminDep,
    db: DbSession,
) -> list[dict[str, Any]]:
    """Lists all stipulated/simulated traders for manual admin posting."""
    today = calendar_day_for()
    users = (
        await db.scalars(
            select(User)
            .where(User.is_simulated.is_(True))
            .order_by(User.display_name.asc(), User.username.asc())
        )
    ).all()

    today_records = (
        await db.scalars(
            select(PnLRecord).where(
                PnLRecord.is_simulated.is_(True),
                PnLRecord.date == today,
            )
        )
    ).all()
    today_map = {r.user_id: r for r in today_records}

    return [
        {
            "user_id": str(u.user_id),
            "username": u.username,
            "display_name": u.display_name,
            "today_pnl": today_map[u.user_id].net_pnl if u.user_id in today_map else None,
            "today_broker": today_map[u.user_id].broker_source if u.user_id in today_map else None,
        }
        for u in users
    ]


@router.post("/simulated-post")
async def admin_create_simulated_post(
    payload: AdminSimulatedPostRequest,
    admin: AdminDep,
    db: DbSession,
) -> dict[str, Any]:
    """Publishes or updates today's verified P&L for a chosen stipulated trader."""
    user = await db.scalar(
        select(User).where(User.user_id == payload.user_id, User.is_simulated.is_(True))
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stipulated trader not found",
        )

    broker_map = {
        "upstox": PnLSource.UPSTOX,
        "angel_one": PnLSource.ANGEL_ONE,
        "dhan": PnLSource.DHAN,
    }
    source_enum = broker_map[payload.broker]
    today = calendar_day_for()
    now_utc = datetime.now(timezone.utc)
    rounded_pnl = round(float(payload.net_pnl), 2)

    existing = await db.scalar(
        select(PnLRecord).where(
            PnLRecord.user_id == user.user_id,
            PnLRecord.date == today,
        )
    )
    if existing:
        existing.net_pnl = rounded_pnl
        existing.is_verified = True
        existing.broker_source = payload.broker
        existing.source = source_enum
        existing.has_manual_entry = False
        existing.manual_net_pnl = None
        existing.updated_at = now_utc
        existing.created_at = now_utc
        record = existing
        is_update = True
    else:
        record = PnLRecord(
            record_id=uuid.uuid4(),
            user_id=user.user_id,
            date=today,
            net_pnl=rounded_pnl,
            is_verified=True,
            broker_source=payload.broker,
            source=source_enum,
            has_manual_entry=False,
            manual_net_pnl=None,
            trade_count=random.randint(2, 12),
            notes=None,
            is_simulated=True,
            created_at=now_utc,
            updated_at=now_utc,
        )
        db.add(record)
        is_update = False

    await db.commit()
    return {
        "success": True,
        "is_update": is_update,
        "record_id": str(record.record_id),
        "user_id": str(user.user_id),
        "username": user.username,
        "display_name": user.display_name,
        "net_pnl": rounded_pnl,
        "broker_source": payload.broker,
        "date": str(today),
    }


class AdminChatReplyRequest(BaseModel):
    body: str = Field(..., min_length=1, max_length=1000)


@router.get("/simulated-chats")
async def get_simulated_chats(
    admin: AdminDep,
    db: DbSession,
) -> list[dict[str, Any]]:
    """Lists all 1-to-1 conversations between a real user and a stipulated user."""
    from sqlalchemy.orm import aliased

    S = aliased(User)
    R = aliased(User)

    rows = (
        await db.execute(
            select(
                DirectMessage.conversation_id,
                DirectMessage.created_at,
                DirectMessage.body,
                DirectMessage.message_type,
                S.user_id.label("s_id"),
                S.username.label("s_username"),
                S.display_name.label("s_display"),
                S.avatar_url.label("s_avatar"),
                S.is_simulated.label("s_sim"),
                R.user_id.label("r_id"),
                R.username.label("r_username"),
                R.display_name.label("r_display"),
                R.avatar_url.label("r_avatar"),
                R.is_simulated.label("r_sim"),
            )
            .join(S, DirectMessage.sender_id == S.user_id)
            .join(R, DirectMessage.recipient_id == R.user_id)
            .where(
                DirectMessage.recipient_id.is_not(None),
                S.is_simulated != R.is_simulated,
            )
            .order_by(DirectMessage.created_at.desc())
        )
    ).all()

    threads: dict[str, dict[str, Any]] = {}
    for row in rows:
        cid = str(row.conversation_id)
        if row.s_sim:
            sim_user = {
                "user_id": str(row.s_id),
                "username": row.s_username,
                "display_name": row.s_display,
                "avatar_url": row.s_avatar,
            }
            real_user = {
                "user_id": str(row.r_id),
                "username": row.r_username,
                "display_name": row.r_display,
                "avatar_url": row.r_avatar,
            }
        else:
            real_user = {
                "user_id": str(row.s_id),
                "username": row.s_username,
                "display_name": row.s_display,
                "avatar_url": row.s_avatar,
            }
            sim_user = {
                "user_id": str(row.r_id),
                "username": row.r_username,
                "display_name": row.r_display,
                "avatar_url": row.r_avatar,
            }

        if cid not in threads:
            threads[cid] = {
                "conversation_id": cid,
                "real_user": real_user,
                "sim_user": sim_user,
                "last_message_body": row.body,
                "last_message_type": row.message_type,
                "last_sender_is_sim": bool(row.s_sim),
                "last_message_at": row.created_at.isoformat(),
                "message_count": 1,
            }
        else:
            threads[cid]["message_count"] += 1

    return list(threads.values())


@router.get("/simulated-chats/{conversation_id}/messages")
async def get_simulated_chat_messages(
    conversation_id: uuid.UUID,
    admin: AdminDep,
    db: DbSession,
) -> list[dict[str, Any]]:
    """Fetches full chronological message history for a real <-> stipulated DM thread."""
    rows = (
        await db.execute(
            select(DirectMessage, User)
            .join(User, DirectMessage.sender_id == User.user_id)
            .where(DirectMessage.conversation_id == conversation_id)
            .order_by(DirectMessage.created_at.asc())
        )
    ).all()

    return [
        {
            "message_id": str(msg.message_id),
            "conversation_id": str(msg.conversation_id),
            "sender_id": str(sender.user_id),
            "sender_username": sender.username,
            "sender_display_name": sender.display_name,
            "sender_is_sim": bool(sender.is_simulated),
            "body": msg.body,
            "message_type": msg.message_type,
            "media_url": msg.media_url,
            "created_at": msg.created_at.isoformat(),
        }
        for msg, sender in rows
    ]


@router.post("/simulated-chats/{conversation_id}/reply")
async def admin_reply_simulated_chat(
    conversation_id: uuid.UUID,
    payload: AdminChatReplyRequest,
    admin: AdminDep,
    db: DbSession,
) -> dict[str, Any]:
    """Sends a 1-to-1 reply AS the stipulated user in this conversation."""
    from app.api.routes.messages import _msg_out

    body_text = payload.body.strip()
    if not body_text:
        raise HTTPException(status_code=422, detail="Message cannot be empty")

    conv = await db.scalar(
        select(Conversation).where(Conversation.conversation_id == conversation_id)
    )
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")

    # Find the real user and stipulated user participating in this conversation
    participants = (
        await db.scalars(
            select(User)
            .join(
                DirectMessage,
                (DirectMessage.sender_id == User.user_id)
                | (DirectMessage.recipient_id == User.user_id),
            )
            .where(DirectMessage.conversation_id == conversation_id)
            .distinct()
        )
    ).all()

    sim_user = next((u for u in participants if u.is_simulated), None)
    real_user = next((u for u in participants if not u.is_simulated), None)
    if not sim_user or not real_user:
        raise HTTPException(
            status_code=400,
            detail="Conversation does not have both a real user and a stipulated user",
        )

    now = datetime.now(timezone.utc)
    msg = DirectMessage(
        conversation_id=conv.conversation_id,
        sender_id=sim_user.user_id,
        recipient_id=real_user.user_id,
        body=body_text,
        message_type="text",
        is_read=False,
        created_at=now,
    )
    db.add(msg)
    conv.last_message_at = now
    await db.commit()
    await db.refresh(msg)

    out = _msg_out(msg, sim_user)
    await publish_chat_event(
        [sim_user.user_id, real_user.user_id],
        {
            "type": "new_message",
            "conversation_id": str(conv.conversation_id),
            "message": out.model_dump(mode="json"),
        },
    )
    await send_fcm_data(
        db,
        [real_user.user_id],
        {
            "type": "chat",
            "sender_name": sim_user.display_name or sim_user.username,
            "body": body_text[:140],
            "conversation_id": str(conv.conversation_id),
            "message_id": str(msg.message_id),
        },
    )
    await db.commit()

    return {
        "message_id": str(msg.message_id),
        "conversation_id": str(msg.conversation_id),
        "sender_id": str(sim_user.user_id),
        "sender_username": sim_user.username,
        "sender_display_name": sim_user.display_name,
        "sender_is_sim": True,
        "body": msg.body,
        "message_type": msg.message_type,
        "media_url": msg.media_url,
        "created_at": msg.created_at.isoformat(),
    }
