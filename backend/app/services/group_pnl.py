from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import DirectMessage, PnLRecord, User
from app.schemas import PnlAggregateStats, PnlContributorStat

_IST = timezone(timedelta(hours=5, minutes=30))


def _aggregate_records(
    records: dict[uuid.UUID, tuple[PnLRecord, User]],
) -> PnlAggregateStats:
    """Compute cumulative verified P&L and contributor stats from deduplicated PnLRecords."""
    if not records:
        return PnlAggregateStats()

    today_ist = datetime.now(_IST).date()
    cum_verified = 0.0
    total_pub = 0.0
    today_verified = 0.0
    verified_count = 0
    win_count = 0

    contrib: dict[uuid.UUID, dict[str, object]] = {}

    for rec, user in records.values():
        amt = float(rec.net_pnl)
        total_pub += amt
        if amt > 0:
            win_count += 1
        if rec.is_verified:
            cum_verified += amt
            verified_count += 1
            if rec.date == today_ist:
                today_verified += amt

        bucket = contrib.get(user.user_id)
        if bucket is None:
            bucket = {
                "user": user,
                "verified_pnl": 0.0,
                "total_pnl": 0.0,
                "shares_count": 0,
            }
            contrib[user.user_id] = bucket
        bucket["total_pnl"] = float(bucket["total_pnl"]) + amt  # type: ignore[arg-type]
        if rec.is_verified:
            bucket["verified_pnl"] = float(bucket["verified_pnl"]) + amt  # type: ignore[arg-type]
        bucket["shares_count"] = int(bucket["shares_count"]) + 1  # type: ignore[arg-type]

    total_shares = len(records)
    win_rate = round((win_count / total_shares) * 100) if total_shares > 0 else 0

    ranked = sorted(
        contrib.values(),
        key=lambda b: (float(b["verified_pnl"]), float(b["total_pnl"])),  # type: ignore[arg-type]
        reverse=True,
    )[:5]
    top_contributors = [
        PnlContributorStat(
            user_id=b["user"].user_id,  # type: ignore[union-attr]
            username=b["user"].username,  # type: ignore[union-attr]
            display_name=b["user"].display_name,  # type: ignore[union-attr]
            avatar_seed=b["user"].avatar_seed,  # type: ignore[union-attr]
            avatar_url=b["user"].avatar_url,  # type: ignore[union-attr]
            verified_pnl=round(float(b["verified_pnl"]), 2),  # type: ignore[arg-type]
            total_pnl=round(float(b["total_pnl"]), 2),  # type: ignore[arg-type]
            shares_count=int(b["shares_count"]),  # type: ignore[arg-type]
        )
        for b in ranked
    ]

    return PnlAggregateStats(
        cumulative_verified_pnl=round(cum_verified, 2),
        total_published_pnl=round(total_pub, 2),
        today_verified_pnl=round(today_verified, 2),
        verified_shares_count=verified_count,
        total_shares_count=total_shares,
        win_rate_pct=win_rate,
        top_contributors=top_contributors,
    )


async def compute_pnl_stats_by_group(
    db: AsyncSession,
    conversation_ids: list[uuid.UUID],
) -> dict[uuid.UUID, PnlAggregateStats]:
    """Compute deduplicated P&L stats per group conversation."""
    if not conversation_ids:
        return {}

    rows = (
        await db.execute(
            select(DirectMessage.conversation_id, PnLRecord, User)
            .join(PnLRecord, DirectMessage.pnl_record_id == PnLRecord.record_id)
            .join(User, PnLRecord.user_id == User.user_id)
            .where(
                DirectMessage.conversation_id.in_(conversation_ids),
                DirectMessage.message_type == "pnl",
                DirectMessage.pnl_record_id.is_not(None),
            )
        )
    ).all()

    by_group: dict[uuid.UUID, dict[uuid.UUID, tuple[PnLRecord, User]]] = {}
    for cid, rec, user in rows:
        bucket = by_group.setdefault(cid, {})
        bucket[rec.record_id] = (rec, user)

    return {cid: _aggregate_records(recs) for cid, recs in by_group.items()}


async def compute_community_pnl_stats(
    db: AsyncSession,
    community_groups_map: dict[uuid.UUID, list[uuid.UUID]],
) -> dict[uuid.UUID, PnlAggregateStats]:
    """Compute deduplicated P&L stats across all groups of each community."""
    all_cids = [cid for cids in community_groups_map.values() for cid in cids]
    if not all_cids:
        return {}

    rows = (
        await db.execute(
            select(DirectMessage.conversation_id, PnLRecord, User)
            .join(PnLRecord, DirectMessage.pnl_record_id == PnLRecord.record_id)
            .join(User, PnLRecord.user_id == User.user_id)
            .where(
                DirectMessage.conversation_id.in_(all_cids),
                DirectMessage.message_type == "pnl",
                DirectMessage.pnl_record_id.is_not(None),
            )
        )
    ).all()

    cid_to_comm: dict[uuid.UUID, uuid.UUID] = {}
    for comm_id, cids in community_groups_map.items():
        for cid in cids:
            cid_to_comm[cid] = comm_id

    by_comm: dict[uuid.UUID, dict[uuid.UUID, tuple[PnLRecord, User]]] = {}
    for cid, rec, user in rows:
        comm_id = cid_to_comm.get(cid)
        if comm_id is None:
            continue
        bucket = by_comm.setdefault(comm_id, {})
        bucket[rec.record_id] = (rec, user)

    return {comm_id: _aggregate_records(recs) for comm_id, recs in by_comm.items()}
