from __future__ import annotations

import logging
import re
import statistics
import uuid
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Sequence
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.market_calendar import is_nse_trading_day
from app.models import BrokerTradeLeg, PnLRecord, User
from app.services.performance import PnLPoint, compute_stats

logger = logging.getLogger("netpnl.trader_tags")

try:
    IST = ZoneInfo("Asia/Kolkata")
except ZoneInfoNotFoundError:
    IST = timezone(timedelta(hours=5, minutes=30), name="IST")
MARKET_CLOSE_CUTOFF = time(16, 0)

ALL_TRADER_TAGS: tuple[str, ...] = (
    "Beginner",
    "Options trader",
    "Intraday trader",
    "Cash trader",
    "Consistent trader",
    "Steady hand",
    "Open book",
    "Firefighter",
    "Rebuilding",
    "Comeback",
)

RECOVERY_OR_DRAWDOWN_TAGS = {"Firefighter", "Rebuilding", "Comeback"}
FNO_SEGMENTS = {"NSE_FO", "NSE_FNO", "NFO", "BFO", "MCX_FO", "FO"}
_FNO_OPTION_OR_FUT_RE = re.compile(r"(?:\b|\d)(CE|PE|FUT)\b")
_FNO_INDEX_RE = re.compile(r"\b(NIFTY|BANKNIFTY|FINNIFTY|MIDCPNIFTY|SENSEX)")


@dataclass
class SessionSnapshot:
    session_date: date
    net_pnl: float
    trade_count: int
    is_verified: bool
    trade_details: list[dict[str, Any]] | None = None


@dataclass
class TradeLegSummary:
    exchange_segment: str
    symbol: str
    trade_date: date
    entry_date: date | None = None


def ist_now(now: datetime | None = None) -> datetime:
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return current.astimezone(IST)


def is_completed_session(session_date: date, now_ist: datetime) -> bool:
    """Exclude today before 16:00 IST; allow today at/after 16:00 IST."""
    today_ist = now_ist.date()
    if session_date < today_ist:
        return True
    if session_date == today_ist:
        return now_ist.time() >= MARKET_CLOSE_CUTOFF
    return False


def recent_nse_trading_days(ref_date: date, count: int = 20) -> list[date]:
    days: list[date] = []
    cur = ref_date
    for _ in range(90):
        if is_nse_trading_day(cur):
            days.append(cur)
            if len(days) == count:
                break
        cur -= timedelta(days=1)
    return days


def _is_fno_symbol(symbol: str, exchange_segment: str = "") -> bool:
    seg = (exchange_segment or "").upper().strip()
    if seg in FNO_SEGMENTS:
        return True
    upper = (symbol or "").upper().strip()
    if not upper:
        return False
    return bool(_FNO_OPTION_OR_FUT_RE.search(upper) or _FNO_INDEX_RE.search(upper))


def _infer_style_tag(
    sessions: Sequence[SessionSnapshot],
    trade_legs: Sequence[TradeLegSummary],
    has_mixed_days: bool,
) -> str:
    """Infer Options / Intraday / Cash style using only the trader's own recent trades."""
    total_items = 0
    fno_items = 0
    intraday_items = 0

    if trade_legs:
        for leg in trade_legs:
            total_items += 1
            if _is_fno_symbol(leg.symbol, leg.exchange_segment):
                fno_items += 1
            if leg.entry_date is None or leg.entry_date == leg.trade_date:
                intraday_items += 1
    else:
        for s in sessions:
            for item in s.trade_details or []:
                if not isinstance(item, dict):
                    continue
                total_items += 1
                sym = str(item.get("symbol") or "")
                seg = str(item.get("exchange_segment") or "")
                if _is_fno_symbol(sym, seg):
                    fno_items += 1
                tt = str(item.get("trade_type") or "").upper()
                holding_days = item.get("holding_days")
                if tt == "INTRADAY" or (not tt and (holding_days is None or int(holding_days) == 0)):
                    intraday_items += 1

    if total_items == 0:
        return "Open book" if has_mixed_days else "Cash trader"

    if (fno_items / total_items) >= 0.60:
        return "Options trader"
    if (intraday_items / total_items) >= 0.60:
        return "Intraday trader"
    return "Cash trader"


def compute_trader_tag_from_sessions(
    all_sessions: Sequence[SessionSnapshot],
    *,
    trade_legs: Sequence[TradeLegSummary] = (),
    now: datetime | None = None,
) -> tuple[str, int]:
    """Compute a trader's single public tag and completed verified session count.

    Follows the strict 1..8 priority order using only completed verified sessions
    (up to the most recent 20).
    """
    now_ist = ist_now(now)
    completed_all = [
        s for s in all_sessions if is_completed_session(s.session_date, now_ist)
    ]
    completed_all.sort(key=lambda s: s.session_date)

    verified = [
        s for s in completed_all if s.is_verified and s.trade_count > 0
    ]
    total_verified_count = len(verified)
    window = verified[-20:]
    n = len(window)

    # 1. Beginner
    if n < 8:
        return "Beginner", total_verified_count

    ref_date = now_ist.date() if now_ist.time() >= MARKET_CLOSE_CUTOFF else (now_ist.date() - timedelta(days=1))
    last_10_nse = set(recent_nse_trading_days(ref_date, 10))
    last_20_nse = set(recent_nse_trading_days(ref_date, 20))
    verified_dates = {s.session_date for s in window}

    # 2. Firefighter
    last_10 = window[-10:]
    if n >= 8 and sum(s.net_pnl for s in last_10) < 0:
        nse_10_hits = len(verified_dates & last_10_nse)
        if len(last_10) >= 6 or nse_10_hits >= 6:
            return "Firefighter", total_verified_count

    # 3. Rebuilding
    if n >= 10:
        sum_20 = sum(s.net_pnl for s in window)
        last_5 = sum(s.net_pnl for s in window[-5:])
        prev_5 = sum(s.net_pnl for s in window[-10:-5])
        if sum_20 < 0 and last_5 > prev_5:
            return "Rebuilding", total_verified_count

    # 4. Comeback
    if n >= 10:
        prev_5 = sum(s.net_pnl for s in window[-10:-5])
        last_5 = sum(s.net_pnl for s in window[-5:])
        if prev_5 < 0 and last_5 > 0:
            return "Comeback", total_verified_count

    # 5. Consistent trader
    if n >= 12:
        nse_20_hits = len(verified_dates & last_20_nse)
        if nse_20_hits >= 12 or n >= 12:
            sum_20 = sum(s.net_pnl for s in window)
            abs_vals = [abs(s.net_pnl) for s in window]
            sum_abs = sum(abs_vals)
            max_abs = max(abs_vals) if abs_vals else 0.0
            stats = compute_stats(
                [PnLPoint(day=s.session_date, pnl=s.net_pnl, is_verified=True) for s in window]
            )
            controlled = (
                stats.consistency_score >= 0.20
                if stats.consistency_score > 0
                else (sum_abs > 0 and max_abs <= 0.50 * sum_abs)
            )
            # Also ensure no single day dominates > 50% of absolute swings
            if sum_abs > 0 and max_abs > 0.50 * sum_abs:
                controlled = False
            if controlled and sum_20 >= 0:
                return "Consistent trader", total_verified_count

    # 6. Steady hand
    if n >= 10:
        last_15 = window[-15:]
        red_days = sum(1 for s in last_15 if s.net_pnl < 0)
        counts = [s.trade_count for s in last_15 if s.trade_count > 0]
        if red_days >= 4 and counts:
            med = statistics.median(counts)
            if med > 0 and max(counts) <= 2.0 * med:
                return "Steady hand", total_verified_count

    # 7. Open book
    has_win = any(s.net_pnl > 0 for s in window)
    has_loss = any(s.net_pnl < 0 for s in window)
    if n >= 10 and has_win and has_loss:
        published_recent = [s for s in completed_all[-20:] if s.trade_count > 0]
        verified_ratio = (
            sum(1 for s in published_recent if s.is_verified) / len(published_recent)
            if published_recent
            else 1.0
        )
        if verified_ratio >= 0.80:
            return "Open book", total_verified_count

    # 8. Style fallback
    return _infer_style_tag(window, trade_legs, has_win and has_loss), total_verified_count


def apply_tag_hysteresis(
    *,
    previous_tag: str | None,
    previous_session_count: int,
    pending_tag: str | None,
    newly_computed_tag: str,
    current_session_count: int,
) -> tuple[str, str | None, int]:
    """Keep previous tag for 3 completed sessions unless:
    - graduating from Beginner, or
    - newly computed tag is Firefighter/Rebuilding/Comeback for 2 consecutive runs.

    Returns (final_tag, next_pending_tag, next_session_count_marker).
    """
    if not previous_tag:
        return newly_computed_tag, None, current_session_count

    if newly_computed_tag == previous_tag:
        return previous_tag, None, previous_session_count

    # Graduating from Beginner bypasses hysteresis
    if previous_tag == "Beginner" and newly_computed_tag != "Beginner":
        if newly_computed_tag in RECOVERY_OR_DRAWDOWN_TAGS:
            if pending_tag == newly_computed_tag:
                return newly_computed_tag, None, current_session_count
            return previous_tag, newly_computed_tag, previous_session_count
        return newly_computed_tag, None, current_session_count

    # Firefighter / Rebuilding / Comeback require 2 consecutive daily runs
    if newly_computed_tag in RECOVERY_OR_DRAWDOWN_TAGS:
        if pending_tag == newly_computed_tag:
            return newly_computed_tag, None, current_session_count
        return previous_tag, newly_computed_tag, previous_session_count

    # All other tag transitions wait 3 completed sessions since last tag update
    if (current_session_count - previous_session_count) >= 3:
        return newly_computed_tag, None, current_session_count

    return previous_tag, None, previous_session_count


def resolve_stored_trader_tag(user: User) -> str | None:
    """Fast read-time resolver: returns stored tag, or 'Beginner' if < 8 verified sessions.

    Never triggers a lazy SQLAlchemy relationship load on async sessions.
    """
    if getattr(user, "trader_tag", None):
        return user.trader_tag

    session_count = getattr(user, "trader_tag_session_count", None)
    try:
        state = inspect(user)
        records_loaded = "pnl_records" not in state.unloaded
    except Exception:
        records_loaded = False

    if records_loaded:
        records = getattr(user, "pnl_records", None) or []
        verified_count = sum(
            1 for r in records if r.is_verified and (r.trade_count or 0) > 0 and r.net_pnl != 0
        )
        return "Beginner" if verified_count < 8 else None

    if session_count is None:
        return "Beginner"
    return "Beginner" if session_count < 8 else None


async def recompute_all_trader_tags(
    db: AsyncSession,
    *,
    now: datetime | None = None,
) -> int:
    """Batch recompute trader tags for all active users (real and simulated)."""
    eval_now = now or datetime.now(timezone.utc)
    users = (
        await db.scalars(select(User).where(User.is_active.is_(True)))
    ).all()
    if not users:
        return 0

    user_ids = [u.user_id for u in users]
    records = (
        await db.scalars(
            select(PnLRecord)
            .where(PnLRecord.user_id.in_(user_ids), PnLRecord.net_pnl != 0)
            .order_by(PnLRecord.date.asc())
        )
    ).all()
    legs = (
        await db.scalars(
            select(BrokerTradeLeg)
            .where(BrokerTradeLeg.user_id.in_(user_ids))
            .order_by(BrokerTradeLeg.trade_date.desc())
        )
    ).all()

    records_by_user: dict[uuid.UUID, list[SessionSnapshot]] = {}
    for r in records:
        records_by_user.setdefault(r.user_id, []).append(
            SessionSnapshot(
                session_date=r.date,
                net_pnl=float(r.net_pnl or 0.0),
                trade_count=int(r.trade_count or 0),
                is_verified=bool(r.is_verified),
                trade_details=r.trade_details,
            )
        )

    legs_by_user: dict[uuid.UUID, list[TradeLegSummary]] = {}
    for leg in legs:
        bucket = legs_by_user.setdefault(leg.user_id, [])
        if len(bucket) < 200:
            bucket.append(
                TradeLegSummary(
                    exchange_segment=leg.exchange_segment,
                    symbol=leg.symbol,
                    trade_date=leg.trade_date,
                    entry_date=leg.entry_date,
                )
            )

    updated = 0
    for u in users:
        user_sessions = records_by_user.get(u.user_id, [])
        user_legs = legs_by_user.get(u.user_id, [])
        computed_tag, verified_count = compute_trader_tag_from_sessions(
            user_sessions,
            trade_legs=user_legs,
            now=eval_now,
        )
        final_tag, next_pending, next_marker = apply_tag_hysteresis(
            previous_tag=u.trader_tag,
            previous_session_count=int(u.trader_tag_session_count or 0),
            pending_tag=u.trader_tag_pending,
            newly_computed_tag=computed_tag,
            current_session_count=verified_count,
        )
        if (
            u.trader_tag != final_tag
            or u.trader_tag_pending != next_pending
            or int(u.trader_tag_session_count or 0) != next_marker
        ):
            u.trader_tag = final_tag
            u.trader_tag_pending = next_pending
            u.trader_tag_session_count = next_marker
            u.trader_tag_updated_at = eval_now
            updated += 1

    await db.flush()
    return updated
