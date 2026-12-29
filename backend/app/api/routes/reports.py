from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Response
from sqlalchemy import case, func, select
from sqlalchemy.orm import selectinload

from app.api.deps import DbSession
from app.models import PnLRecord, User
from app.services.presence import _get_redis

router = APIRouter(prefix="/reports", tags=["reports"])

IST = timezone(timedelta(hours=5, minutes=30))


async def _rcache_get_json(key: str) -> dict | None:
    client = await _get_redis()
    if client is None:
        return None
    try:
        raw = await client.get(f"netpnl:reports:{key}")
        if raw:
            return json.loads(raw)
    except Exception:
        pass
    return None


async def _rcache_set_json(key: str, payload: dict, ttl: int) -> None:
    client = await _get_redis()
    if client is None:
        return
    try:
        await client.set(f"netpnl:reports:{key}", json.dumps(payload), ex=ttl)
    except Exception:
        pass


def _month_bounds(year: int, month: int) -> tuple[date, date]:
    start = date(year, month, 1)
    if month == 12:
        end = date(year + 1, 1, 1)
    else:
        end = date(year, month + 1, 1)
    return start, end


async def _aggregate_range(db: DbSession, start: date, end: date) -> dict:
    row = (
        await db.execute(
            select(
                func.sum(PnLRecord.net_pnl),
                func.count(PnLRecord.record_id),
                func.count(func.distinct(PnLRecord.user_id)),
                func.sum(case((PnLRecord.net_pnl > 0, 1), else_=0)),
                func.sum(case((PnLRecord.net_pnl < 0, 1), else_=0)),
                func.max(PnLRecord.net_pnl),
                func.min(PnLRecord.net_pnl),
                func.sum(PnLRecord.trade_count),
            )
            .join(PnLRecord.user)
            .where(
                User.is_active.is_(True),
                PnLRecord.date >= start,
                PnLRecord.date < end,
                PnLRecord.net_pnl != 0,
            )
        )
    ).one()

    total_pnl = float(row[0] or 0.0)
    sessions_count = int(row[1] or 0)
    unique_traders = int(row[2] or 0)
    profitable_count = int(row[3] or 0)
    losing_count = int(row[4] or 0)
    biggest_gain = float(row[5] or 0.0)
    biggest_loss = float(row[6] or 0.0)
    total_trades = int(row[7] or 0)

    win_pct = round((profitable_count / sessions_count) * 100, 1) if sessions_count else 0.0
    avg_pnl = round(total_pnl / sessions_count, 2) if sessions_count else 0.0

    # Conservative discount-broker benchmark per completed round-trip trade:
    # ~₹40 flat brokerage (₹20 buy + ₹20 sell) + ~₹35 avg STT, exchange, SEBI, stamp & GST
    est_brokerage = round(total_trades * 40.0, 2)
    est_stt_taxes = round(total_trades * 35.0, 2)

    return {
        "net_pnl_total": round(total_pnl, 2),
        "sessions_count": sessions_count,
        "unique_traders": unique_traders,
        "profitable_count": profitable_count,
        "losing_count": losing_count,
        "win_pct": win_pct,
        "average_pnl": avg_pnl,
        "biggest_gain": round(biggest_gain, 2),
        "biggest_loss": round(biggest_loss, 2),
        "total_trades": total_trades,
        "est_brokerage": est_brokerage,
        "est_stt_taxes": est_stt_taxes,
    }


async def _top_traders_range(
    db: DbSession, start: date, end: date, limit: int = 10
) -> list[dict]:
    rows = (
        await db.execute(
            select(
                User.username,
                User.display_name,
                User.trader_tag,
                func.sum(PnLRecord.net_pnl).label("total_pnl"),
                func.count(PnLRecord.record_id).label("sessions"),
                func.max(PnLRecord.broker_source).label("broker_source"),
            )
            .join(PnLRecord, PnLRecord.user_id == User.user_id)
            .where(
                User.is_active.is_(True),
                PnLRecord.date >= start,
                PnLRecord.date < end,
                PnLRecord.net_pnl != 0,
            )
            .group_by(User.user_id, User.username, User.display_name, User.trader_tag)
            .order_by(func.sum(PnLRecord.net_pnl).desc())
            .limit(limit)
        )
    ).all()

    return [
        {
            "username": r.username,
            "display_name": r.display_name,
            "trader_tag": r.trader_tag,
            "net_pnl": round(float(r.total_pnl or 0.0), 2),
            "sessions": int(r.sessions or 0),
            "broker_source": r.broker_source,
        }
        for r in rows
    ]


@router.get("/index")
async def reports_index(response: Response, db: DbSession) -> dict:
    """Return populated dates, months, years, and active public usernames for sitemap & navigation."""
    response.headers["Cache-Control"] = "public, s-maxage=300, stale-while-revalidate=600"
    cached = await _rcache_get_json("index")
    if cached is not None:
        return cached

    raw_dates = (
        await db.scalars(
            select(PnLRecord.date)
            .join(PnLRecord.user)
            .where(User.is_active.is_(True), PnLRecord.net_pnl != 0)
            .distinct()
            .order_by(PnLRecord.date.desc())
        )
    ).all()

    dates = [d.isoformat() for d in raw_dates]
    months_set: dict[str, None] = {}
    years_set: dict[str, None] = {}
    for d in raw_dates:
        months_set.setdefault(d.strftime("%Y-%m"), None)
        years_set.setdefault(str(d.year), None)

    usernames = list(
        (
            await db.scalars(
                select(User.username)
                .join(PnLRecord, PnLRecord.user_id == User.user_id)
                .where(
                    User.is_active.is_(True),
                    PnLRecord.is_verified.is_(True),
                    PnLRecord.net_pnl != 0,
                )
                .distinct()
                .order_by(User.created_at.desc())
                .limit(2500)
            )
        ).all()
    )

    payload = {
        "dates": dates,
        "months": list(months_set.keys()),
        "years": list(years_set.keys()),
        "usernames": usernames,
    }
    await _rcache_set_json("index", payload, ttl=300)
    return payload


@router.get("/overview")
async def reports_overview(response: Response, db: DbSession) -> dict:
    """Aggregate hub data for /indian-retail-traders: latest day, current month, current year, and all-time."""
    response.headers["Cache-Control"] = "public, s-maxage=60, stale-while-revalidate=300"
    cached = await _rcache_get_json("overview")
    if cached is not None:
        return cached

    latest_day = await db.scalar(
        select(func.max(PnLRecord.date))
        .join(PnLRecord.user)
        .where(User.is_active.is_(True), PnLRecord.net_pnl != 0)
    )
    if latest_day is None:
        return {
            "latest_day": None,
            "daily": None,
            "monthly": None,
            "yearly": None,
            "all_time": None,
            "recent_days": [],
            "months": [],
            "years": [],
        }

    m_start, m_end = _month_bounds(latest_day.year, latest_day.month)
    y_start = date(latest_day.year, 1, 1)
    y_end = date(latest_day.year + 1, 1, 1)

    daily = await _aggregate_range(db, latest_day, latest_day + timedelta(days=1))
    monthly = await _aggregate_range(db, m_start, m_end)
    yearly = await _aggregate_range(db, y_start, y_end)
    all_time = await _aggregate_range(db, date(2020, 1, 1), date(2099, 1, 1))

    recent_rows = (
        await db.execute(
            select(
                PnLRecord.date,
                func.sum(PnLRecord.net_pnl),
                func.count(PnLRecord.record_id),
                func.sum(case((PnLRecord.net_pnl > 0, 1), else_=0)),
            )
            .join(PnLRecord.user)
            .where(User.is_active.is_(True), PnLRecord.net_pnl != 0)
            .group_by(PnLRecord.date)
            .order_by(PnLRecord.date.desc())
            .limit(30)
        )
    ).all()

    recent_days = []
    for d, s_pnl, cnt, prof in recent_rows:
        c = int(cnt or 0)
        p = int(prof or 0)
        recent_days.append(
            {
                "date": d.isoformat(),
                "net_pnl_total": round(float(s_pnl or 0.0), 2),
                "trader_count": c,
                "win_pct": round((p / c) * 100, 1) if c else 0.0,
            }
        )

    all_dates = (
        await db.scalars(
            select(PnLRecord.date)
            .join(PnLRecord.user)
            .where(User.is_active.is_(True), PnLRecord.net_pnl != 0)
            .distinct()
            .order_by(PnLRecord.date.desc())
        )
    ).all()

    months = list(dict.fromkeys(d.strftime("%Y-%m") for d in all_dates))
    years = list(dict.fromkeys(str(d.year) for d in all_dates))

    payload = {
        "latest_day": latest_day.isoformat(),
        "daily": daily,
        "monthly": monthly,
        "yearly": yearly,
        "all_time": all_time,
        "recent_days": recent_days,
        "months": months,
        "years": years,
    }
    await _rcache_set_json("overview", payload, ttl=60)
    return payload


@router.get("/daily/{day}")
async def daily_report(day: date, response: Response, db: DbSession) -> dict:
    """Detailed daily report for /indian-retail-traders/daily/YYYY-MM-DD."""
    today_ist = datetime.now(IST).date()
    is_today = day >= today_ist
    ttl = 60 if is_today else 3600
    response.headers["Cache-Control"] = f"public, s-maxage={ttl}, stale-while-revalidate=600"

    cache_key = f"daily:{day.isoformat()}"
    cached = await _rcache_get_json(cache_key)
    if cached is not None:
        return cached

    stats = await _aggregate_range(db, day, day + timedelta(days=1))
    if stats["sessions_count"] == 0:
        raise HTTPException(status_code=404, detail="No verified trading sessions for this date")

    prev_day = await db.scalar(
        select(func.max(PnLRecord.date))
        .join(PnLRecord.user)
        .where(User.is_active.is_(True), PnLRecord.date < day, PnLRecord.net_pnl != 0)
    )
    next_day = await db.scalar(
        select(func.min(PnLRecord.date))
        .join(PnLRecord.user)
        .where(User.is_active.is_(True), PnLRecord.date > day, PnLRecord.net_pnl != 0)
    )

    top_traders = await _top_traders_range(db, day, day + timedelta(days=1), limit=10)

    payload = {
        "date": day.isoformat(),
        "month": day.strftime("%Y-%m"),
        "year": str(day.year),
        "prev_day": prev_day.isoformat() if prev_day else None,
        "next_day": next_day.isoformat() if next_day else None,
        "stats": stats,
        "top_traders": top_traders,
    }
    await _rcache_set_json(cache_key, payload, ttl=ttl)
    return payload


@router.get("/monthly/{year}/{month}")
async def monthly_report(
    year: int, month: int, response: Response, db: DbSession
) -> dict:
    """Monthly report with day-by-day session breakdown."""
    if month < 1 or month > 12 or year < 2020 or year > 2099:
        raise HTTPException(status_code=404, detail="Invalid month")

    today_ist = datetime.now(IST).date()
    is_current = year == today_ist.year and month == today_ist.month
    ttl = 120 if is_current else 3600
    response.headers["Cache-Control"] = f"public, s-maxage={ttl}, stale-while-revalidate=600"

    ym = f"{year:04d}-{month:02d}"
    cache_key = f"monthly:{ym}"
    cached = await _rcache_get_json(cache_key)
    if cached is not None:
        return cached

    start, end = _month_bounds(year, month)
    stats = await _aggregate_range(db, start, end)
    if stats["sessions_count"] == 0:
        raise HTTPException(status_code=404, detail="No verified trading sessions for this month")

    day_rows = (
        await db.execute(
            select(
                PnLRecord.date,
                func.sum(PnLRecord.net_pnl),
                func.count(PnLRecord.record_id),
                func.sum(case((PnLRecord.net_pnl > 0, 1), else_=0)),
            )
            .join(PnLRecord.user)
            .where(
                User.is_active.is_(True),
                PnLRecord.date >= start,
                PnLRecord.date < end,
                PnLRecord.net_pnl != 0,
            )
            .group_by(PnLRecord.date)
            .order_by(PnLRecord.date.desc())
        )
    ).all()

    days = []
    green_days = 0
    red_days = 0
    for d, s_pnl, cnt, prof in day_rows:
        pnl_val = round(float(s_pnl or 0.0), 2)
        if pnl_val >= 0:
            green_days += 1
        else:
            red_days += 1
        c = int(cnt or 0)
        p = int(prof or 0)
        days.append(
            {
                "date": d.isoformat(),
                "net_pnl_total": pnl_val,
                "trader_count": c,
                "win_pct": round((p / c) * 100, 1) if c else 0.0,
            }
        )

    top_traders = await _top_traders_range(db, start, end, limit=10)

    payload = {
        "month": ym,
        "year": str(year),
        "green_days": green_days,
        "red_days": red_days,
        "stats": stats,
        "days": days,
        "top_traders": top_traders,
    }
    await _rcache_set_json(cache_key, payload, ttl=ttl)
    return payload


@router.get("/yearly/{year}")
async def yearly_report(year: int, response: Response, db: DbSession) -> dict:
    """Yearly report with month-by-month breakdown."""
    if year < 2020 or year > 2099:
        raise HTTPException(status_code=404, detail="Invalid year")

    today_ist = datetime.now(IST).date()
    ttl = 300 if year == today_ist.year else 3600
    response.headers["Cache-Control"] = f"public, s-maxage={ttl}, stale-while-revalidate=600"

    cache_key = f"yearly:{year}"
    cached = await _rcache_get_json(cache_key)
    if cached is not None:
        return cached

    start = date(year, 1, 1)
    end = date(year + 1, 1, 1)
    stats = await _aggregate_range(db, start, end)
    if stats["sessions_count"] == 0:
        raise HTTPException(status_code=404, detail="No verified trading sessions for this year")

    months = []
    for m in range(1, 13):
        m_start, m_end = _month_bounds(year, m)
        m_stats = await _aggregate_range(db, m_start, m_end)
        if m_stats["sessions_count"] > 0:
            months.append(
                {
                    "month": f"{year:04d}-{m:02d}",
                    **m_stats,
                }
            )
    months.reverse()

    top_traders = await _top_traders_range(db, start, end, limit=10)

    payload = {
        "year": str(year),
        "stats": stats,
        "months": months,
        "top_traders": top_traders,
    }
    await _rcache_set_json(cache_key, payload, ttl=ttl)
    return payload
