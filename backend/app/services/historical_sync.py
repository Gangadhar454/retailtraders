from __future__ import annotations

import hashlib
import logging
import uuid
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models import (
    BrokerName,
    BrokerPnLDaily,
    BrokerSyncJob,
    BrokerTradeLeg,
    LinkedBroker,
    User,
)
from app.services.broker_base import BrokerError
from app.services.dhan import DhanClient
from app.services.pnl_sync import ensure_fresh_token, _recalculate_daily_record
from app.services.upstox import UpstoxClient

logger = logging.getLogger(__name__)

DELIVERY_PRODUCTS = {"CNC", "MTF", "DELIVERY"}


@dataclass
class TradeLegInput:
    """Normalized execution leg or pre-matched closed leg for FIFO processing."""

    dedup_key: str
    broker_account_id: str
    security_id: str
    symbol: str
    exchange_segment: str
    product_type: str
    side: str  # BUY | SELL | CLOSED
    quantity: int
    price: float
    traded_at: datetime
    trade_date: date
    exchange_trade_id: str | None = None
    sell_price: float | None = None
    entry_date: date | None = None
    realized_pnl: float | None = None
    raw_payload: dict[str, Any] | None = None


@dataclass
class OpenLot:
    qty: int
    price: float
    entry_date: date


@dataclass
class DailyBrokerBucket:
    trade_date: date
    net_pnl: float = 0.0
    trade_count: int = 0
    wins: int = 0
    closed_trades: int = 0
    orphan_count: int = 0
    trade_details: list[dict[str, object]] = field(default_factory=list)

    @property
    def win_rate(self) -> float | None:
        if self.closed_trades <= 0:
            return None
        return round((self.wins / self.closed_trades) * 100.0, 1)


def compute_leg_dedup_key(
    *,
    broker_name: str,
    exchange_trade_id: str | None,
    fallback_parts: tuple[Any, ...],
) -> str:
    """Deterministic 64-char SHA-256 key so repeated syncs never create duplicates."""
    if exchange_trade_id and str(exchange_trade_id).strip():
        raw = f"{broker_name}:EXCH:{str(exchange_trade_id).strip()}"
    else:
        joined = "|".join(str(p or "") for p in fallback_parts)
        raw = f"{broker_name}:FALLBACK:{joined}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _classify_trade_type(entry_dt: date | None, exit_dt: date) -> tuple[int, str]:
    if entry_dt is None or entry_dt >= exit_dt:
        return 0, "INTRADAY"
    days = (exit_dt - entry_dt).days
    if days == 1:
        return 1, "BTST"
    return days, "POSITIONAL"


def compute_daily_buckets_from_legs(
    legs: list[TradeLegInput],
) -> tuple[dict[date, DailyBrokerBucket], int]:
    """Chronological FIFO lot matcher for raw legs + direct attribution for CLOSED legs.

    - Strictly scoped per (broker_account_id, security_id, exchange_segment, product_type).
    - Realised P&L is always attributed to the exit date (when the position is closed).
    - Unmatched delivery sells (bought before the fetched window) are counted as
      orphan_sells and excluded from realised P&L so they never create fake 100% profit.
    """
    ordered = sorted(legs, key=lambda l: (l.traded_at, l.dedup_key))

    open_longs: dict[tuple[str, str, str, str], deque[OpenLot]] = defaultdict(deque)
    open_shorts: dict[tuple[str, str, str, str], deque[OpenLot]] = defaultdict(deque)
    buckets: dict[date, DailyBrokerBucket] = {}
    # Aggregate scrip details per day by (symbol, entry_date, exit_date, trade_type)
    day_scrip_agg: dict[tuple[date, str, str, str], dict[str, Any]] = {}
    total_orphans = 0

    def _bucket(d: date) -> DailyBrokerBucket:
        if d not in buckets:
            buckets[d] = DailyBrokerBucket(trade_date=d)
        return buckets[d]

    def _record_closed(
        *,
        exit_dt: date,
        entry_dt: date | None,
        symbol: str,
        qty: int,
        buy_price: float,
        sell_price: float,
        pnl: float,
        execution_legs: int = 1,
    ) -> None:
        b = _bucket(exit_dt)
        b.net_pnl = round(b.net_pnl + pnl, 2)
        b.trade_count += execution_legs
        b.closed_trades += 1
        if pnl > 0:
            b.wins += 1

        holding_days, trade_type = _classify_trade_type(entry_dt, exit_dt)
        entry_str = entry_dt.isoformat() if entry_dt else exit_dt.isoformat()
        agg_key = (exit_dt, symbol, entry_str, trade_type)
        if agg_key not in day_scrip_agg:
            day_scrip_agg[agg_key] = {
                "symbol": symbol,
                "qty": 0,
                "buy_notional": 0.0,
                "sell_notional": 0.0,
                "pnl": 0.0,
                "entry_date": entry_str,
                "holding_days": holding_days,
                "trade_type": trade_type,
            }
        agg = day_scrip_agg[agg_key]
        agg["qty"] += qty
        agg["buy_notional"] += buy_price * qty
        agg["sell_notional"] += sell_price * qty
        agg["pnl"] = round(float(agg["pnl"]) + pnl, 2)

    for leg in ordered:
        side = leg.side.upper()
        if leg.quantity <= 0:
            continue

        if side == "CLOSED":
            # Pre-matched closed position (e.g., Upstox P&L report)
            pnl = float(leg.realized_pnl or 0.0)
            buy_p = float(leg.price or 0.0)
            sell_p = float(leg.sell_price if leg.sell_price is not None else buy_p)
            _record_closed(
                exit_dt=leg.trade_date,
                entry_dt=leg.entry_date or leg.trade_date,
                symbol=leg.symbol,
                qty=leg.quantity,
                buy_price=buy_p,
                sell_price=sell_p,
                pnl=pnl,
                execution_legs=1,
            )
            continue

        key = (
            leg.broker_account_id or "",
            leg.security_id,
            leg.exchange_segment,
            leg.product_type,
        )
        rem_qty = leg.quantity

        if side == "BUY":
            shorts = open_shorts[key]
            while rem_qty > 0 and shorts:
                lot = shorts[0]
                matched = min(rem_qty, lot.qty)
                pnl = round((lot.price - leg.price) * matched, 2)
                _record_closed(
                    exit_dt=leg.trade_date,
                    entry_dt=lot.entry_date,
                    symbol=leg.symbol,
                    qty=matched,
                    buy_price=leg.price,
                    sell_price=lot.price,
                    pnl=pnl,
                    execution_legs=1,
                )
                lot.qty -= matched
                rem_qty -= matched
                if lot.qty == 0:
                    shorts.popleft()
            if rem_qty > 0:
                open_longs[key].append(
                    OpenLot(qty=rem_qty, price=leg.price, entry_date=leg.trade_date)
                )
        elif side == "SELL":
            longs = open_longs[key]
            while rem_qty > 0 and longs:
                lot = longs[0]
                matched = min(rem_qty, lot.qty)
                pnl = round((leg.price - lot.price) * matched, 2)
                _record_closed(
                    exit_dt=leg.trade_date,
                    entry_dt=lot.entry_date,
                    symbol=leg.symbol,
                    qty=matched,
                    buy_price=lot.price,
                    sell_price=leg.price,
                    pnl=pnl,
                    execution_legs=1,
                )
                lot.qty -= matched
                rem_qty -= matched
                if lot.qty == 0:
                    longs.popleft()
            if rem_qty > 0:
                if leg.product_type.upper() in DELIVERY_PRODUCTS:
                    # Pre-window holding sold inside window -> exclude from realised P&L
                    total_orphans += 1
                    _bucket(leg.trade_date).orphan_count += 1
                else:
                    open_shorts[key].append(
                        OpenLot(qty=rem_qty, price=leg.price, entry_date=leg.trade_date)
                    )

    # Finalize sorted top-25 scrip details per day
    details_by_day: dict[date, list[dict[str, object]]] = defaultdict(list)
    for (exit_dt, _, _, _), agg in day_scrip_agg.items():
        q = max(1, int(agg["qty"]))
        item: dict[str, object] = {
            "symbol": agg["symbol"],
            "qty": q,
            "buy_price": round(float(agg["buy_notional"]) / q, 2),
            "sell_price": round(float(agg["sell_notional"]) / q, 2),
            "pnl": round(float(agg["pnl"]), 2),
        }
        if int(agg["holding_days"]) > 0:
            item["entry_date"] = agg["entry_date"]
            item["holding_days"] = int(agg["holding_days"])
            item["trade_type"] = agg["trade_type"]
        details_by_day[exit_dt].append(item)

    for d, bucket in buckets.items():
        items = details_by_day.get(d, [])
        items.sort(key=lambda x: abs(float(x.get("pnl") or 0.0)), reverse=True)
        bucket.trade_details = items[:25]

    return buckets, total_orphans


def build_monthly_chunks(from_date: date, to_date: date) -> list[tuple[date, date]]:
    """Split a date range into calendar-month windows (oldest -> newest)."""
    chunks: list[tuple[date, date]] = []
    cur = from_date
    while cur <= to_date:
        if cur.month == 12:
            month_end = date(cur.year, 12, 31)
        else:
            month_end = date(cur.year, cur.month + 1, 1) - timedelta(days=1)
        end = min(to_date, month_end)
        chunks.append((cur, end))
        cur = end + timedelta(days=1)
    return chunks


def _indian_fy_code(d: date) -> str:
    """Return Upstox 4-digit FY code (e.g. 2026-12-27 -> '2627', 2026-02-15 -> '2526')."""
    start_year = d.year if d.month >= 4 else d.year - 1
    end_year = start_year + 1
    return f"{start_year % 100:02d}{end_year % 100:02d}"


def _parse_date(raw: Any, fallback: date) -> date:
    if not raw:
        return fallback
    s = str(raw).strip()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(s[:19], fmt).date()
        except ValueError:
            continue
    return fallback


def _parse_dt(raw: Any, fallback_date: date) -> datetime:
    if raw:
        s = str(raw).strip()
        for fmt in (
            "%Y-%m-%dT%H:%M:%S",
            "%Y-%m-%d %H:%M:%S",
            "%d-%m-%Y %H:%M:%S",
            "%Y-%m-%d",
            "%d-%m-%Y",
        ):
            try:
                return datetime.strptime(s[:19], fmt).replace(tzinfo=timezone.utc)
            except ValueError:
                continue
    return datetime(
        fallback_date.year, fallback_date.month, fallback_date.day, 10, 0, tzinfo=timezone.utc
    )


def normalize_upstox_pnl_row(
    row: dict[str, Any], *, broker_account_id: str
) -> TradeLegInput | None:
    """Normalize an Upstox /v2/trade/profit-loss/data row into a pre-matched CLOSED leg."""
    symbol = str(row.get("scrip_name") or row.get("tradingsymbol") or row.get("symbol") or "").strip()
    if not symbol:
        return None
    qty = int(float(row.get("quantity") or row.get("qty") or 0))
    if qty <= 0:
        return None

    buy_amt = float(row.get("buy_amount") or 0.0)
    sell_amt = float(row.get("sell_amount") or 0.0)
    buy_avg = float(row.get("buy_average") or (buy_amt / qty if buy_amt else 0.0))
    sell_avg = float(row.get("sell_average") or (sell_amt / qty if sell_amt else 0.0))
    pnl = float(row.get("profit_loss") or row.get("realized_pnl") or (sell_amt - buy_amt))

    today = datetime.now(timezone.utc).date()
    sell_dt = _parse_date(row.get("sell_date"), today)
    buy_dt = _parse_date(row.get("buy_date"), sell_dt)
    isin = str(row.get("isin") or row.get("instrument_token") or symbol).strip()
    segment = str(row.get("segment") or "EQ").upper()
    trade_id = row.get("trade_id") or row.get("id")

    dedup = compute_leg_dedup_key(
        broker_name="UPSTOX",
        exchange_trade_id=str(trade_id) if trade_id else None,
        fallback_parts=(
            broker_account_id,
            isin,
            segment,
            buy_dt.isoformat(),
            sell_dt.isoformat(),
            qty,
            round(buy_avg, 4),
            round(sell_avg, 4),
            round(pnl, 2),
        ),
    )

    return TradeLegInput(
        dedup_key=dedup,
        broker_account_id=broker_account_id,
        security_id=isin,
        symbol=symbol[:64],
        exchange_segment=segment[:32],
        product_type="CNC" if segment == "EQ" else "NRML",
        side="CLOSED",
        quantity=qty,
        price=round(buy_avg, 4),
        sell_price=round(sell_avg, 4),
        traded_at=_parse_dt(row.get("sell_date"), sell_dt),
        trade_date=sell_dt,
        entry_date=buy_dt,
        realized_pnl=round(pnl, 2),
        exchange_trade_id=str(trade_id) if trade_id else None,
        raw_payload=row,
    )


def normalize_dhan_trade_row(
    row: dict[str, Any], *, broker_account_id: str
) -> TradeLegInput | None:
    """Normalize a DhanHQ v2 /trades/{from}/{to}/{page} row into a raw BUY/SELL leg."""
    side = str(row.get("transactionType") or "").upper().strip()
    if side not in ("BUY", "SELL"):
        return None
    qty = int(float(row.get("tradedQuantity") or row.get("quantity") or 0))
    if qty <= 0:
        return None

    symbol = str(row.get("customSymbol") or row.get("tradingSymbol") or row.get("securityId") or "TRADE").strip()
    security_id = str(row.get("securityId") or symbol).strip()
    segment = str(row.get("exchangeSegment") or "NSE_EQ").upper().strip()
    product = str(row.get("productType") or "CNC").upper().strip()
    price = float(row.get("tradedPrice") or row.get("price") or 0.0)

    today = datetime.now(timezone.utc).date()
    raw_time = row.get("exchangeTime") or row.get("createTime") or row.get("updateTime")
    trade_dt = _parse_date(raw_time, today)
    traded_at = _parse_dt(raw_time, trade_dt)
    exch_trade_id = row.get("exchangeTradeId") or row.get("tradeId")

    dedup = compute_leg_dedup_key(
        broker_name="DHAN",
        exchange_trade_id=str(exch_trade_id) if exch_trade_id else None,
        fallback_parts=(
            broker_account_id,
            row.get("orderId"),
            security_id,
            side,
            qty,
            round(price, 4),
            traded_at.isoformat(),
        ),
    )

    return TradeLegInput(
        dedup_key=dedup,
        broker_account_id=broker_account_id,
        security_id=security_id[:64],
        symbol=symbol[:64],
        exchange_segment=segment[:32],
        product_type=product[:32],
        side=side,
        quantity=qty,
        price=round(price, 4),
        traded_at=traded_at,
        trade_date=trade_dt,
        exchange_trade_id=str(exch_trade_id) if exch_trade_id else None,
        raw_payload=row,
    )


async def upsert_trade_legs(
    db: AsyncSession,
    *,
    user_id: uuid.UUID,
    broker_enum: BrokerName,
    legs: list[TradeLegInput],
) -> int:
    """Idempotent batch upsert of trade legs (safe on SQLite and MySQL)."""
    if not legs:
        return 0

    dialect = db.bind.dialect.name if db.bind else "sqlite"
    now = datetime.now(timezone.utc)
    total = 0

    for i in range(0, len(legs), 500):
        batch = legs[i : i + 500]
        rows = [
            {
                "leg_id": uuid.uuid4(),
                "user_id": user_id,
                "broker_name": broker_enum,
                "broker_account_id": leg.broker_account_id or "",
                "dedup_key": leg.dedup_key,
                "exchange_trade_id": leg.exchange_trade_id,
                "security_id": leg.security_id,
                "symbol": leg.symbol,
                "exchange_segment": leg.exchange_segment,
                "product_type": leg.product_type,
                "side": leg.side,
                "quantity": leg.quantity,
                "price": leg.price,
                "sell_price": leg.sell_price,
                "traded_at": leg.traded_at,
                "trade_date": leg.trade_date,
                "entry_date": leg.entry_date,
                "realized_pnl": leg.realized_pnl,
                "raw_payload": leg.raw_payload,
                "created_at": now,
            }
            for leg in batch
        ]

        if dialect == "mysql":
            stmt = mysql_insert(BrokerTradeLeg).values(rows)
            stmt = stmt.on_duplicate_key_update(
                price=stmt.inserted.price,
                sell_price=stmt.inserted.sell_price,
                realized_pnl=stmt.inserted.realized_pnl,
                symbol=stmt.inserted.symbol,
            )
        else:
            stmt = sqlite_insert(BrokerTradeLeg).values(rows)
            stmt = stmt.on_conflict_do_update(
                index_elements=["user_id", "broker_name", "broker_account_id", "dedup_key"],
                set_={
                    "price": stmt.excluded.price,
                    "sell_price": stmt.excluded.sell_price,
                    "realized_pnl": stmt.excluded.realized_pnl,
                    "symbol": stmt.excluded.symbol,
                },
            )
        await db.execute(stmt)
        total += len(batch)

    await db.flush()
    return total


async def recompute_broker_history_from_legs(
    db: AsyncSession,
    *,
    user: User,
    broker_enum: BrokerName,
    from_date: date,
    to_date: date,
) -> tuple[int, int]:
    """Load stored legs for (user, broker), run FIFO, upsert BrokerPnLDaily,
    and recompute PnLRecord sums across all brokers for each affected date."""
    stored_legs = (
        await db.scalars(
            select(BrokerTradeLeg)
            .where(
                BrokerTradeLeg.user_id == user.user_id,
                BrokerTradeLeg.broker_name == broker_enum,
            )
            .order_by(BrokerTradeLeg.traded_at.asc(), BrokerTradeLeg.leg_id.asc())
        )
    ).all()

    inputs = [
        TradeLegInput(
            dedup_key=l.dedup_key,
            broker_account_id=l.broker_account_id or "",
            security_id=l.security_id,
            symbol=l.symbol,
            exchange_segment=l.exchange_segment,
            product_type=l.product_type,
            side=l.side,
            quantity=int(l.quantity),
            price=float(l.price),
            sell_price=float(l.sell_price) if l.sell_price is not None else None,
            traded_at=l.traded_at,
            trade_date=l.trade_date,
            entry_date=l.entry_date,
            realized_pnl=float(l.realized_pnl) if l.realized_pnl is not None else None,
            exchange_trade_id=l.exchange_trade_id,
        )
        for l in stored_legs
    ]

    buckets, total_orphans = compute_daily_buckets_from_legs(inputs)
    affected_dates = [d for d in sorted(buckets.keys()) if from_date <= d <= to_date]

    existing_daily = {
        row.date: row
        for row in (
            await db.scalars(
                select(BrokerPnLDaily).where(
                    BrokerPnLDaily.user_id == user.user_id,
                    BrokerPnLDaily.broker_name == broker_enum,
                    BrokerPnLDaily.date >= from_date,
                    BrokerPnLDaily.date <= to_date,
                )
            )
        ).all()
    }

    today = datetime.now(timezone.utc).date()
    for d in affected_dates:
        b = buckets[d]
        row = existing_daily.get(d)
        if row is None:
            row = BrokerPnLDaily(
                user_id=user.user_id,
                date=d,
                broker_name=broker_enum,
                net_pnl=round(b.net_pnl, 2),
                trade_count=b.trade_count,
                trade_details=b.trade_details or None,
                win_rate=b.win_rate,
            )
            db.add(row)
        else:
            row.net_pnl = round(b.net_pnl, 2)
            row.trade_count = b.trade_count
            row.trade_details = b.trade_details or None
            row.win_rate = b.win_rate

    await db.flush()

    for d in affected_dates:
        await _recalculate_daily_record(db, user, d, historical=(d < today))

    await db.flush()
    return len(affected_dates), total_orphans


async def _acquire_redis_lock(key: str, ttl_sec: int = 600) -> bool:
    try:
        import redis.asyncio as aioredis

        client = aioredis.from_url(settings.redis_url, decode_responses=True)
        try:
            acquired = await client.set(key, "1", nx=True, ex=ttl_sec)
            return bool(acquired)
        finally:
            await client.aclose()
    except Exception:
        # Redis unavailable in local/test env -> allow DB active-job check to guard
        return True


async def _release_redis_lock(key: str) -> None:
    try:
        import redis.asyncio as aioredis

        client = aioredis.from_url(settings.redis_url, decode_responses=True)
        try:
            await client.delete(key)
        finally:
            await client.aclose()
    except Exception:
        pass


async def run_historical_sync_job(job_id: uuid.UUID) -> None:
    """Background worker entrypoint: chunks 1Y into months, fetches from broker,
    upserts idempotently, runs FIFO matcher, and updates job progress."""
    lock_key = f"sync_lock:{job_id}"
    async with AsyncSessionLocal() as db:
        job = await db.scalar(select(BrokerSyncJob).where(BrokerSyncJob.job_id == job_id))
        if job is None:
            return

        lock_key = f"sync_lock:{job.user_id}:{job.broker_name.name}"
        await _acquire_redis_lock(lock_key, ttl_sec=900)

        try:
            job.status = "RUNNING"
            job.started_at = datetime.now(timezone.utc)
            job.message = "Starting 1-year tradebook sync..."
            await db.commit()

            user = await db.scalar(select(User).where(User.user_id == job.user_id))
            link = await db.scalar(
                select(LinkedBroker).where(
                    LinkedBroker.user_id == job.user_id,
                    LinkedBroker.broker_name == job.broker_name,
                    LinkedBroker.is_active.is_(True),
                )
            )
            if user is None or link is None:
                raise BrokerError("Broker connection is not active. Please reconnect and retry.", status_code=401)

            token = await ensure_fresh_token(db, link)
            account_id = link.broker_user_id or ""
            chunks = build_monthly_chunks(job.from_date, job.to_date)
            job.total_chunks = len(chunks)
            await db.commit()

            total_fetched = 0

            if job.broker_name == BrokerName.UPSTOX:
                client = UpstoxClient()
                for idx, (c_start, c_end) in enumerate(chunks, start=1):
                    fy = _indian_fy_code(c_start)
                    from_str = c_start.strftime("%d-%m-%Y")
                    to_str = c_end.strftime("%d-%m-%Y")
                    chunk_legs: list[TradeLegInput] = []

                    for segment in ("EQ", "FO", "COM", "CD"):
                        page = 1
                        while page <= 50:
                            rows = await client.fetch_historical_pnl_page(
                                token,
                                segment=segment,
                                financial_year=fy,
                                from_date_str=from_str,
                                to_date_str=to_str,
                                page_number=page,
                                page_size=100,
                            )
                            if not rows:
                                break
                            for row in rows:
                                row.setdefault("segment", segment)
                                leg = normalize_upstox_pnl_row(row, broker_account_id=account_id)
                                if leg is not None:
                                    chunk_legs.append(leg)
                            if len(rows) < 100:
                                break
                            page += 1

                    total_fetched += await upsert_trade_legs(
                        db, user_id=user.user_id, broker_enum=job.broker_name, legs=chunk_legs
                    )
                    job.completed_chunks = idx
                    job.trades_fetched = total_fetched
                    job.message = f"Synced {c_start.strftime('%b %Y')} ({idx}/{len(chunks)}) · {total_fetched} trades"
                    await db.commit()

            elif job.broker_name == BrokerName.DHAN:
                client = DhanClient()
                for idx, (c_start, c_end) in enumerate(chunks, start=1):
                    from_str = c_start.isoformat()
                    to_str = c_end.isoformat()
                    chunk_legs = []
                    page = 0
                    while page < 100:
                        rows = await client.fetch_historical_trades_page(
                            token,
                            from_date_str=from_str,
                            to_date_str=to_str,
                            page_number=page,
                        )
                        if not rows:
                            break
                        for row in rows:
                            leg = normalize_dhan_trade_row(row, broker_account_id=account_id)
                            if leg is not None:
                                chunk_legs.append(leg)
                        if len(rows) < 50:
                            break
                        page += 1

                    total_fetched += await upsert_trade_legs(
                        db, user_id=user.user_id, broker_enum=job.broker_name, legs=chunk_legs
                    )
                    job.completed_chunks = idx
                    job.trades_fetched = total_fetched
                    job.message = f"Synced {c_start.strftime('%b %Y')} ({idx}/{len(chunks)}) · {total_fetched} trades"
                    await db.commit()
            else:
                raise BrokerError(
                    f"1-year historical tradebook API is not supported by {job.broker_name.value}.",
                    status_code=400,
                )

            job.message = f"Running FIFO matching across {total_fetched} trades..."
            await db.commit()

            days_synced, orphans = await recompute_broker_history_from_legs(
                db,
                user=user,
                broker_enum=job.broker_name,
                from_date=job.from_date,
                to_date=job.to_date,
            )

            job.status = "COMPLETED"
            job.days_synced = days_synced
            job.completed_at = datetime.now(timezone.utc)
            orphan_note = (
                f" ({orphans} pre-window sells excluded)" if orphans > 0 else ""
            )
            job.message = (
                f"Synced {total_fetched} trades across {days_synced} active days{orphan_note}."
            )
            await db.commit()

        except BrokerError as exc:
            await db.rollback()
            job = await db.scalar(select(BrokerSyncJob).where(BrokerSyncJob.job_id == job_id))
            if job:
                job.status = "FAILED"
                job.error_detail = exc.message[:500]
                job.message = exc.message[:280]
                job.completed_at = datetime.now(timezone.utc)
                await db.commit()
        except Exception as exc:
            logger.exception("Historical sync job %s failed: %s", job_id, exc)
            await db.rollback()
            job = await db.scalar(select(BrokerSyncJob).where(BrokerSyncJob.job_id == job_id))
            if job:
                job.status = "FAILED"
                job.error_detail = str(exc)[:500]
                job.message = "Unexpected error during historical sync."
                job.completed_at = datetime.now(timezone.utc)
                await db.commit()
        finally:
            await _release_redis_lock(lock_key)
