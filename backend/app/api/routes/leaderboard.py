from __future__ import annotations

import time
import uuid
from datetime import datetime, date, time as dt_time, timedelta, timezone

from fastapi import APIRouter, Header, Query, Response
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import DbSession, OptionalUser
from app.models import LinkedBroker, PnLRecord, PostComment, User, UserFollow
from app.schemas import (
    DashboardSummaryResponse,
    LeaderboardEntry,
    LeaderboardResponse,
    PublicUser,
    SentimentResponse,
)
from app.core.market_calendar import get_nse_holiday_name
from app.services.presence import _get_redis
from app.services.trader_tags import resolve_stored_trader_tag

# Short-lived in-memory + Redis cache for expensive dashboard aggregate queries
_DASHBOARD_CACHE: dict[str, tuple[float, object]] = {}
_CACHE_TTL_SECONDS = 20.0


def _cache_get(key: str):
    item = _DASHBOARD_CACHE.get(key)
    if item and (time.monotonic() - item[0]) < _CACHE_TTL_SECONDS:
        return item[1]
    return None


def _cache_set(key: str, value: object) -> None:
    _DASHBOARD_CACHE[key] = (time.monotonic(), value)


async def _rcache_get(key: str, model_cls):
    mem = _cache_get(key)
    if mem is not None:
        return mem
    client = await _get_redis()
    if client is not None:
        try:
            raw = await client.get(f"netpnl:cache:{key}")
            if raw:
                obj = model_cls.model_validate_json(raw)
                _cache_set(key, obj)
                return obj
        except Exception:
            pass
    return None


async def _rcache_set(key: str, value, ttl: int = 20) -> None:
    _cache_set(key, value)
    client = await _get_redis()
    if client is not None:
        try:
            await client.set(f"netpnl:cache:{key}", value.model_dump_json(), ex=ttl)
        except Exception:
            pass
from app.services.pnl_sync import calendar_day_for
from app.services.reactions import (
    get_cumulative_reactions_for_users,
    get_reactions_for_records,
)

router = APIRouter(prefix="/leaderboard", tags=["leaderboard"])
# Display-only copy for the dashboard ("Total P&L since …"). Not a filter.
LAUNCH_DATE = date(2026, 10, 25)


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


async def _effective_display_day(
    db: DbSession, requested_day: date | None
) -> tuple[date, str | None]:
    """Pick the active trading day to display.

    On weekends, before 9:00 AM IST, or before the first trade of the day is
    posted, falls back to the most recent trading session with P&L records
    along with a clear user-facing market notice.
    """
    if requested_day is not None:
        return requested_day, None

    ist = timezone(timedelta(hours=5, minutes=30))
    now_ist = datetime.now(ist)
    today = now_ist.date()
    holiday_name = get_nse_holiday_name(today)

    if holiday_name is None:
        has_today = await db.scalar(
            select(PnLRecord.record_id)
            .where(PnLRecord.date == today, PnLRecord.net_pnl != 0)
            .limit(1)
        )
        if has_today is not None:
            return today, None

    latest_day = await db.scalar(
        select(func.max(PnLRecord.date)).where(
            PnLRecord.date < today,
            PnLRecord.net_pnl != 0,
        )
    )
    if latest_day is None:
        return today, None

    label = latest_day.strftime("%a, %d %b")
    if holiday_name:
        notice = f"Markets are closed today ({holiday_name}) · Showing {label} data"
    elif now_ist.weekday() >= 5:
        notice = f"Markets are closed today · Showing {label} data"
    elif now_ist.hour < 9:
        notice = f"Markets open at 9:00 AM IST · Showing {label} data"
    else:
        notice = f"Waiting for today's trades · Showing {label} data"
    return latest_day, notice


@router.get("/sentiment", response_model=SentimentResponse)
async def sentiment(
    response: Response,
    db: DbSession,
    day: date | None = Query(default=None),
) -> SentimentResponse:
    """Aggregate the day's retail P&L into a single market-sentiment counter."""
    target, market_notice = await _effective_display_day(db, day)
    response.headers["Cache-Control"] = "public, s-maxage=15, stale-while-revalidate=60"
    cache_key = f"sentiment:{target.isoformat()}:{int(bool(market_notice))}"
    cached = await _rcache_get(cache_key, SentimentResponse)
    if cached is not None:
        return cached
    # Lifetime community total — every published day, including dates
    # before the static "since Oct 25" label.
    since_launch_total = await db.scalar(
        select(func.sum(PnLRecord.net_pnl)).where(PnLRecord.net_pnl != 0)
    )
    since_launch_verified_total = await db.scalar(
        select(func.sum(PnLRecord.net_pnl)).where(
            PnLRecord.is_verified.is_(True), PnLRecord.net_pnl != 0
        )
    )

    rows = (
        await db.execute(
            select(
                PnLRecord.is_verified,
                func.sum(PnLRecord.net_pnl),
                func.count(PnLRecord.record_id),
                func.min(PnLRecord.net_pnl),
                func.max(PnLRecord.net_pnl),
            )
            .where(PnLRecord.date == target, PnLRecord.net_pnl != 0)
            .group_by(PnLRecord.is_verified)
        )
    ).all()

    total = 0.0
    count = 0
    verified_total = 0.0
    unverified_total = 0.0
    verified_count = 0
    unverified_count = 0
    biggest_loss = 0.0
    biggest_gain = 0.0

    for is_verified, sum_pnl, n, min_pnl, max_pnl in rows:
        sum_value = float(sum_pnl or 0)
        row_count = int(n or 0)
        total += sum_value
        count += row_count
        if is_verified:
            verified_total += sum_value
            verified_count += row_count
        else:
            unverified_total += sum_value
            unverified_count += row_count
        biggest_loss = min(biggest_loss, float(min_pnl or 0))
        biggest_gain = max(biggest_gain, float(max_pnl or 0))

    profitable = await db.scalar(
        select(func.count())
        .select_from(PnLRecord)
        .where(PnLRecord.date == target, PnLRecord.net_pnl > 0)
    )
    losing = await db.scalar(
        select(func.count())
        .select_from(PnLRecord)
        .where(PnLRecord.date == target, PnLRecord.net_pnl < 0)
    )

    ist = timezone(timedelta(hours=5, minutes=30))
    day_start_utc = datetime.combine(target, dt_time.min, tzinfo=ist).astimezone(timezone.utc)
    day_end_utc = day_start_utc + timedelta(days=1)

    total_users_count = await db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.is_active.is_(True))
    )
    joined_today_count = await db.scalar(
        select(func.count())
        .select_from(User)
        .where(
            User.is_active.is_(True),
            User.created_at >= day_start_utc,
            User.created_at < day_end_utc,
        )
    )

    # Compare against the most recent previous day with postings (e.g. Friday on a quiet Monday)
    prev_day = await db.scalar(
        select(func.max(PnLRecord.date)).where(
            PnLRecord.date < target,
            PnLRecord.net_pnl != 0,
        )
    )
    pnl_delta_pct: float | None = None
    verified_delta_pct: float | None = None
    if prev_day is not None:
        prev_rows = (
            await db.execute(
                select(PnLRecord.is_verified, func.sum(PnLRecord.net_pnl))
                .where(PnLRecord.date == prev_day, PnLRecord.net_pnl != 0)
                .group_by(PnLRecord.is_verified)
            )
        ).all()
        prev_total = 0.0
        prev_verified = 0.0
        for is_v, s_pnl in prev_rows:
            val = float(s_pnl or 0)
            prev_total += val
            if is_v:
                prev_verified += val

        if prev_total != 0:
            pnl_delta_pct = round(((total - prev_total) / abs(prev_total)) * 100, 1)
        if prev_verified != 0:
            verified_delta_pct = round(
                ((verified_total - prev_verified) / abs(prev_verified)) * 100, 1
            )

    res = SentimentResponse(
        date=target,
        net_pnl_total=round(total, 2),
        since_launch_net_pnl=round(float(since_launch_total or 0), 2),
        since_launch_verified_pnl=round(float(since_launch_verified_total or 0), 2),
        since_launch_date=LAUNCH_DATE,
        trader_count=count,
        verified_net_pnl=round(verified_total, 2),
        unverified_net_pnl=round(unverified_total, 2),
        verified_count=verified_count,
        unverified_count=unverified_count,
        profitable_count=int(profitable or 0),
        losing_count=int(losing or 0),
        average_pnl=round(total / count, 2) if count else 0.0,
        biggest_loss=round(biggest_loss, 2),
        biggest_gain=round(biggest_gain, 2),
        total_users_count=int(total_users_count or 0),
        joined_today_count=int(joined_today_count or 0),
        pnl_delta_pct=pnl_delta_pct,
        verified_delta_pct=verified_delta_pct,
        market_notice=market_notice,
        updated_at=datetime.now(timezone.utc),
    )
    await _rcache_set(cache_key, res, ttl=20)
    return res


@router.get("/dashboard-summary", response_model=DashboardSummaryResponse)
async def dashboard_summary(
    response: Response,
    db: DbSession,
    current_user: OptionalUser = None,
    verified_only: bool | None = Query(default=None),
    following_only: bool = Query(default=False),
    sort: str = Query(default="recent", pattern="^(recent|worst|best)$"),
    feed_limit: int = Query(default=10, ge=1, le=50),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
) -> DashboardSummaryResponse:
    """Single-round-trip endpoint returning Hero KPIs, Top 5 All-Time, Top 5 Today, and initial Feed."""
    if current_user is None and not following_only and not x_client_id:
        response.headers["Cache-Control"] = "public, s-maxage=15, stale-while-revalidate=60"
    sent = await sentiment(response=response, db=db, day=None)

    all_time_entries = _cache_get("top5:all_time:verified")
    if all_time_entries is None:
        all_time_res = await leaderboard(
            response=response,
            db=db,
            current_user=None,
            day=None,
            scope="all_time",
            verified_only=True,
            following_only=False,
            sort="best",
            limit=5,
            offset=0,
            x_client_id=None,
        )
        all_time_entries = all_time_res.entries
        _cache_set("top5:all_time:verified", all_time_entries)

    today_entries = _cache_get("top5:today:verified")
    if today_entries is None:
        today_res = await leaderboard(
            response=response,
            db=db,
            current_user=None,
            day=None,
            scope="today",
            verified_only=True,
            following_only=False,
            sort="best",
            limit=5,
            offset=0,
            x_client_id=None,
        )
        today_entries = today_res.entries
        _cache_set("top5:today:verified", today_entries)

    feed_res = await leaderboard(
        response=response,
        db=db,
        current_user=current_user,
        day=None,
        scope="today",
        verified_only=verified_only,
        following_only=following_only,
        sort=sort,
        limit=feed_limit,
        offset=0,
        x_client_id=x_client_id,
    )

    return DashboardSummaryResponse(
        sentiment=sent,
        all_time_top5=all_time_entries,  # type: ignore[arg-type]
        today_top5=today_entries,  # type: ignore[arg-type]
        feed=feed_res,
    )


@router.get("/", response_model=LeaderboardResponse)
async def leaderboard(
    response: Response,
    db: DbSession,
    current_user: OptionalUser = None,
    day: date | None = Query(default=None),
    scope: str = Query(default="today", pattern="^(today|all_time|cumulative)$"),
    verified_only: bool | None = Query(default=None),
    following_only: bool = Query(default=False),
    sort: str = Query(default="recent", pattern="^(recent|worst|best)$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    x_client_id: str | None = Header(default=None, alias="X-Client-Id"),
) -> LeaderboardResponse:
    target_for_cache = day or calendar_day_for()
    if scope == "today" and day is None:
        target_for_cache, _ = await _effective_display_day(db, None)
    is_public_cacheable = (
        current_user is None and not following_only and not x_client_id
    )
    lb_cache_key = (
        f"lb:{target_for_cache.isoformat()}:{scope}:{verified_only}:{sort}:{limit}:{offset}"
    )
    if is_public_cacheable:
        response.headers["Cache-Control"] = "public, s-maxage=15, stale-while-revalidate=60"
        cached_lb = await _rcache_get(lb_cache_key, LeaderboardResponse)
        if cached_lb is not None:
            return cached_lb
    followed_ids: list[uuid.UUID] | None = None
    if following_only:
        if current_user is None:
            return LeaderboardResponse(entries=[], total=0, scope=scope)
        followed_ids = list(
            (
                await db.scalars(
                    select(UserFollow.following_id).where(
                        UserFollow.follower_id == current_user.user_id
                    )
                )
            ).all()
        )
        if not followed_ids:
            return LeaderboardResponse(entries=[], total=0, scope=scope)
    if scope in ("all_time", "cumulative") and day is None:
        subq = (
            select(
                PnLRecord.user_id,
                func.sum(PnLRecord.net_pnl).label("cumulative_pnl"),
                func.sum(PnLRecord.trade_count).label("cumulative_trades"),
                func.count(PnLRecord.record_id).label("session_count"),
                func.max(PnLRecord.date).label("latest_date"),
                func.max(PnLRecord.created_at).label("latest_created_at"),
                func.sum(case((PnLRecord.is_verified.is_(True), 1), else_=0)).label("verified_session_count"),
                func.sum(func.abs(PnLRecord.net_pnl)).label("total_abs_pnl"),
                func.sum(case((PnLRecord.is_verified.is_(True), func.abs(PnLRecord.net_pnl)), else_=0.0)).label("verified_abs_pnl"),
            )
            .where(PnLRecord.net_pnl != 0)
            .group_by(PnLRecord.user_id)
            .subquery()
        )

        is_verified_cond = and_(
            subq.c.session_count > 0,
            (subq.c.verified_session_count * 1.0 / subq.c.session_count) >= 0.80,
            (
                subq.c.verified_abs_pnl
                * 1.0
                / case((subq.c.total_abs_pnl == 0, 1.0), else_=subq.c.total_abs_pnl)
            )
            >= 0.80,
        )

        filters = [User.is_active.is_(True)]
        if verified_only is not None:
            if verified_only:
                filters.append(is_verified_cond)
            else:
                filters.append(~is_verified_cond)
        if followed_ids is not None:
            filters.append(User.user_id.in_(followed_ids))

        if sort == "recent":
            order_by_list = [subq.c.latest_created_at.desc(), subq.c.latest_date.desc(), User.user_id.asc()]
        elif sort == "worst":
            order_by_list = [subq.c.cumulative_pnl.asc(), User.created_at.asc(), User.user_id.asc()]
        else:
            order_by_list = [subq.c.cumulative_pnl.desc(), User.created_at.asc(), User.user_id.asc()]

        query = (
            select(
                User,
                subq.c.cumulative_pnl,
                subq.c.cumulative_trades,
                subq.c.latest_date,
                subq.c.latest_created_at,
                subq.c.session_count,
                subq.c.verified_session_count,
                subq.c.total_abs_pnl,
                subq.c.verified_abs_pnl,
            )
            .join(subq, User.user_id == subq.c.user_id)
            .options(selectinload(User.linked_brokers))
            .where(*filters)
            .order_by(*order_by_list)
            .offset(offset)
            .limit(limit)
        )

        rows = (await db.execute(query)).all()

        total = await db.scalar(
            select(func.count())
            .select_from(User)
            .join(subq, User.user_id == subq.c.user_id)
            .where(*filters)
        )

        user_ids = [u.user_id for u, *_ in rows]
        notes_by_user: dict[uuid.UUID, str | None] = {}
        broker_sources_by_user: dict[uuid.UUID, str | None] = {}
        if user_ids:
            records = (
                await db.scalars(
                    select(PnLRecord)
                    .where(PnLRecord.user_id.in_(user_ids))
                    .order_by(PnLRecord.date.desc(), PnLRecord.created_at.desc())
                )
            ).all()
            for r in records:
                if r.user_id not in notes_by_user:
                    notes_by_user[r.user_id] = r.notes
                if r.user_id not in broker_sources_by_user and r.broker_source:
                    broker_sources_by_user[r.user_id] = r.broker_source

        cum_reactions_map, cum_user_map = await get_cumulative_reactions_for_users(
            db, user_ids, x_client_id
        )

        entries = []
        for index, (u, cum_pnl, cum_trades, latest_date, latest_created_at, s_count, v_count, t_abs, v_abs) in enumerate(rows):
            active_brokers = [b.broker_name.value for b in u.linked_brokers if b.is_active]

            s_count_val = int(s_count or 0)
            v_count_val = int(v_count or 0)
            t_abs_val = float(t_abs or 0.0)
            v_abs_val = float(v_abs or 0.0)

            session_ratio = (v_count_val / s_count_val) if s_count_val > 0 else 0.0
            amount_ratio = (v_abs_val / t_abs_val) if t_abs_val > 0 else 0.0

            is_entry_verified = (session_ratio >= 0.80) and (amount_ratio >= 0.80)

            broker_src = (
                ", ".join(active_brokers)
                if active_brokers
                else broker_sources_by_user.get(u.user_id)
            )
            val = round(float(cum_pnl or 0.0), 2)
            entries.append(
                LeaderboardEntry(
                    rank=offset + index + 1,
                    user=_public(u),
                    net_pnl=val,
                    total_pnl=val,
                    is_verified=is_entry_verified,
                    broker_source=broker_src if is_entry_verified else None,
                    trade_count=int(cum_trades or 0),
                    record_date=latest_date,
                    created_at=latest_created_at,
                    note=notes_by_user.get(u.user_id),
                    record_id=None,
                    reactions=cum_reactions_map.get(u.user_id, {}),
                    user_reactions=cum_user_map.get(u.user_id, []),
                )
            )

        res_cum = LeaderboardResponse(
            entries=entries, total=int(total or 0), scope="cumulative"
        )
        if is_public_cacheable:
            await _rcache_set(lb_cache_key, res_cum, ttl=20)
        return res_cum

    target = target_for_cache if scope == "today" and day is None else (day or calendar_day_for())

    query = (
        select(PnLRecord)
        .join(PnLRecord.user)
        .options(selectinload(PnLRecord.user).selectinload(User.linked_brokers))
        .where(PnLRecord.date == target, PnLRecord.net_pnl != 0)
    )
    if verified_only is not None:
        query = query.where(PnLRecord.is_verified.is_(verified_only))
    if followed_ids is not None:
        query = query.where(PnLRecord.user_id.in_(followed_ids))

    if sort == "recent":
        order_by_list = [PnLRecord.created_at.desc(), PnLRecord.record_id.desc()]
    elif sort == "worst":
        order_by_list = [PnLRecord.net_pnl.asc(), PnLRecord.created_at.asc(), PnLRecord.record_id.asc()]
    else:
        order_by_list = [PnLRecord.net_pnl.desc(), PnLRecord.created_at.asc(), PnLRecord.record_id.asc()]

    records = (
        await db.scalars(
            query.order_by(*order_by_list)
            .offset(offset)
            .limit(limit)
        )
    ).all()

    user_ids = [record.user_id for record in records]
    total_by_user: dict[uuid.UUID, float] = {}
    if user_ids:
        totals = (
            await db.execute(
                select(PnLRecord.user_id, func.sum(PnLRecord.net_pnl))
                .where(PnLRecord.user_id.in_(user_ids))
                .group_by(PnLRecord.user_id)
            )
        ).all()
        for uid, total_sum in totals:
            total_by_user[uid] = round(float(total_sum or 0.0), 2)

    daily_record_ids = [record.record_id for record in records if record.record_id]
    daily_reactions_map, daily_user_map = await get_reactions_for_records(
        db, daily_record_ids, x_client_id
    )
    comment_counts_by_record: dict[uuid.UUID, int] = {}
    if daily_record_ids:
        comment_rows = (
            await db.execute(
                select(PostComment.record_id, func.count(PostComment.comment_id))
                .where(PostComment.record_id.in_(daily_record_ids))
                .group_by(PostComment.record_id)
            )
        ).all()
        for rid, cnt in comment_rows:
            comment_counts_by_record[rid] = int(cnt or 0)

    entries = [
        LeaderboardEntry(
            rank=offset + index + 1,
            user=_public(record.user),
            net_pnl=record.net_pnl,
            total_pnl=total_by_user.get(record.user_id, record.net_pnl),
            is_verified=record.is_verified,
            broker_source=record.broker_source,
            trade_count=record.trade_count,
            trade_details=record.trade_details,
            record_date=record.date,
            created_at=record.created_at,
            note=record.notes,
            record_id=record.record_id,
            reactions=daily_reactions_map.get(record.record_id, {}),
            user_reactions=daily_user_map.get(record.record_id, []),
            comments_count=comment_counts_by_record.get(record.record_id, 0),
        )
        for index, record in enumerate(records)
    ]

    total = await db.scalar(
        select(func.count())
        .select_from(PnLRecord)
        .join(PnLRecord.user)
        .where(
            PnLRecord.date == target,
            PnLRecord.net_pnl != 0,
            *(
                [PnLRecord.is_verified.is_(verified_only)]
                if verified_only is not None
                else []
            ),
            *(
                [PnLRecord.user_id.in_(followed_ids)]
                if followed_ids is not None
                else []
            ),
        )
    )

    res_today = LeaderboardResponse(
        entries=entries, total=int(total or 0), scope=f"{target.isoformat()}"
    )
    if is_public_cacheable:
        await _rcache_set(lb_cache_key, res_today, ttl=20)
    return res_today
