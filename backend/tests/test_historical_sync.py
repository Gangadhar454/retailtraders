from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

try:
    import pytest
except ImportError:  # pragma: no cover
    class _DummyMark:
        @staticmethod
        def asyncio(fn):
            return fn
    class _DummyPytest:
        mark = _DummyMark()
    pytest = _DummyPytest()  # type: ignore[assignment]
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.main import app
from app.models import (
    BrokerName,
    BrokerPnLDaily,
    BrokerSyncJob,
    BrokerTradeLeg,
    LinkedBroker,
    PnLRecord,
    User,
)
from app.services.historical_sync import (
    TradeLegInput,
    compute_daily_buckets_from_legs,
    compute_leg_dedup_key,
    normalize_dhan_trade_row,
    normalize_upstox_pnl_row,
    recompute_broker_history_from_legs,
    run_historical_sync_job,
    upsert_trade_legs,
)


def _dt(d: date, hour: int = 10) -> datetime:
    return datetime(d.year, d.month, d.day, hour, 0, tzinfo=timezone.utc)


def test_fifo_multiday_buy_day1_sell_day10() -> None:
    d1 = date(2026, 12, 1)
    d10 = date(2026, 12, 10)
    legs = [
        TradeLegInput(
            dedup_key="k1",
            broker_account_id="acc1",
            security_id="INE002A01018",
            symbol="RELIANCE",
            exchange_segment="NSE_EQ",
            product_type="CNC",
            side="BUY",
            quantity=100,
            price=1280.0,
            traded_at=_dt(d1, 10),
            trade_date=d1,
        ),
        TradeLegInput(
            dedup_key="k2",
            broker_account_id="acc1",
            security_id="INE002A01018",
            symbol="RELIANCE",
            exchange_segment="NSE_EQ",
            product_type="CNC",
            side="SELL",
            quantity=100,
            price=1320.0,
            traded_at=_dt(d10, 14),
            trade_date=d10,
        ),
    ]

    buckets, orphans = compute_daily_buckets_from_legs(legs)
    assert orphans == 0
    assert d1 not in buckets
    assert d10 in buckets
    assert buckets[d10].net_pnl == 4000.0
    assert buckets[d10].trade_details[0]["holding_days"] == 9
    assert buckets[d10].trade_details[0]["trade_type"] == "POSITIONAL"
    assert buckets[d10].trade_details[0]["entry_date"] == "2026-12-01"


def test_fifo_partial_exit_and_averaging() -> None:
    mon = date(2026, 12, 7)
    tue = date(2026, 12, 8)
    fri = date(2026, 12, 11)
    legs = [
        TradeLegInput(
            dedup_key="b1",
            broker_account_id="acc1",
            security_id="TCS",
            symbol="TCS",
            exchange_segment="NSE_EQ",
            product_type="CNC",
            side="BUY",
            quantity=50,
            price=100.0,
            traded_at=_dt(mon),
            trade_date=mon,
        ),
        TradeLegInput(
            dedup_key="b2",
            broker_account_id="acc1",
            security_id="TCS",
            symbol="TCS",
            exchange_segment="NSE_EQ",
            product_type="CNC",
            side="BUY",
            quantity=50,
            price=110.0,
            traded_at=_dt(tue),
            trade_date=tue,
        ),
        TradeLegInput(
            dedup_key="s1",
            broker_account_id="acc1",
            security_id="TCS",
            symbol="TCS",
            exchange_segment="NSE_EQ",
            product_type="CNC",
            side="SELL",
            quantity=75,
            price=120.0,
            traded_at=_dt(fri),
            trade_date=fri,
        ),
    ]

    buckets, orphans = compute_daily_buckets_from_legs(legs)
    assert orphans == 0
    # 50 * (120 - 100) + 25 * (120 - 110) = 1000 + 250 = 1250
    assert buckets[fri].net_pnl == 1250.0


def test_fifo_short_first_fno_and_orphan_delivery_sell() -> None:
    d1 = date(2026, 12, 2)
    d3 = date(2026, 12, 4)
    legs = [
        # Short F&O on d1, cover on d3
        TradeLegInput(
            dedup_key="f1",
            broker_account_id="acc1",
            security_id="NIFTY25000CE",
            symbol="NIFTY 25000 CE",
            exchange_segment="NSE_FNO",
            product_type="NRML",
            side="SELL",
            quantity=75,
            price=120.0,
            traded_at=_dt(d1),
            trade_date=d1,
        ),
        TradeLegInput(
            dedup_key="f2",
            broker_account_id="acc1",
            security_id="NIFTY25000CE",
            symbol="NIFTY 25000 CE",
            exchange_segment="NSE_FNO",
            product_type="NRML",
            side="BUY",
            quantity=75,
            price=90.0,
            traded_at=_dt(d3),
            trade_date=d3,
        ),
        # Orphan delivery sell (bought before 1Y window) -> must be excluded
        TradeLegInput(
            dedup_key="o1",
            broker_account_id="acc1",
            security_id="INFY",
            symbol="INFY",
            exchange_segment="NSE_EQ",
            product_type="CNC",
            side="SELL",
            quantity=10,
            price=1800.0,
            traded_at=_dt(d3, 12),
            trade_date=d3,
        ),
    ]

    buckets, orphans = compute_daily_buckets_from_legs(legs)
    assert orphans == 1
    assert buckets[d3].net_pnl == 2250.0  # (120 - 90) * 75; INFY orphan excluded


@pytest.mark.asyncio
async def test_dedup_and_multibroker_sum_in_db() -> None:
    suffix = uuid.uuid4().hex[:8]
    target_day = date(2026, 11, 18)

    async with AsyncSessionLocal() as db:
        user = User(
            email=f"hist_{suffix}@test.local",
            display_name="Hist Tester",
            username=f"hist_{suffix}",
            is_active=True,
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

        dhan_leg = normalize_dhan_trade_row(
            {
                "exchangeTradeId": f"DHAN_EX_{suffix}_1",
                "transactionType": "BUY",
                "tradedQuantity": 50,
                "tradedPrice": 100.0,
                "customSymbol": "SBIN",
                "securityId": "3045",
                "exchangeSegment": "NSE_EQ",
                "productType": "INTRADAY",
                "exchangeTime": "2026-11-18 10:00:00",
            },
            broker_account_id="dhan_1",
        )
        dhan_leg_sell = normalize_dhan_trade_row(
            {
                "exchangeTradeId": f"DHAN_EX_{suffix}_2",
                "transactionType": "SELL",
                "tradedQuantity": 50,
                "tradedPrice": 124.0,
                "customSymbol": "SBIN",
                "securityId": "3045",
                "exchangeSegment": "NSE_EQ",
                "productType": "INTRADAY",
                "exchangeTime": "2026-11-18 14:30:00",
            },
            broker_account_id="dhan_1",
        )
        assert dhan_leg and dhan_leg_sell

        # Upsert TWICE -> must not duplicate legs
        await upsert_trade_legs(
            db, user_id=user.user_id, broker_enum=BrokerName.DHAN, legs=[dhan_leg, dhan_leg_sell]
        )
        await upsert_trade_legs(
            db, user_id=user.user_id, broker_enum=BrokerName.DHAN, legs=[dhan_leg, dhan_leg_sell]
        )
        leg_count = await db.scalar(
            select(func.count(BrokerTradeLeg.leg_id)).where(
                BrokerTradeLeg.user_id == user.user_id,
                BrokerTradeLeg.broker_name == BrokerName.DHAN,
            )
        )
        assert leg_count == 2

        await recompute_broker_history_from_legs(
            db,
            user=user,
            broker_enum=BrokerName.DHAN,
            from_date=target_day - timedelta(days=1),
            to_date=target_day + timedelta(days=1),
        )

        # Now sync Upstox on the SAME DAY (-400 loss) -> should sum to +1200 - 400 = +800
        upstox_leg = normalize_upstox_pnl_row(
            {
                "trade_id": f"UPS_{suffix}_1",
                "scrip_name": "BANKNIFTY 51000 PE",
                "isin": "BN51000PE",
                "segment": "FO",
                "quantity": 30,
                "buy_average": 200.0,
                "sell_average": 186.67,
                "profit_loss": -400.0,
                "buy_date": "18-11-2026",
                "sell_date": "18-11-2026",
            },
            broker_account_id="ups_1",
        )
        assert upstox_leg
        await upsert_trade_legs(
            db, user_id=user.user_id, broker_enum=BrokerName.UPSTOX, legs=[upstox_leg]
        )
        await recompute_broker_history_from_legs(
            db,
            user=user,
            broker_enum=BrokerName.UPSTOX,
            from_date=target_day - timedelta(days=1),
            to_date=target_day + timedelta(days=1),
        )
        await db.commit()

        rec = await db.scalar(
            select(PnLRecord).where(
                PnLRecord.user_id == user.user_id,
                PnLRecord.date == target_day,
            )
        )
        assert rec is not None
        assert rec.net_pnl == 800.0
        assert "Dhan" in (rec.broker_source or "")
        assert "Upstox" in (rec.broker_source or "")
        assert len(rec.trade_details or []) == 2

        # Cleanup test user
        await db.delete(user)
        await db.commit()


@pytest.mark.asyncio
async def test_api_sync_history_endpoints() -> None:
    suffix = uuid.uuid4().hex[:8]
    async with AsyncSessionLocal() as db:
        user = User(
            email=f"api_hist_{suffix}@test.local",
            display_name="API Hist Tester",
            username=f"api_hist_{suffix}",
            is_active=True,
        )
        db.add(user)
        await db.flush()
        db.add(
            LinkedBroker(
                user_id=user.user_id,
                broker_name=BrokerName.DHAN,
                broker_user_id=f"dhan_{suffix}",
                auth_token="dummy_token",
                token_expires_at=datetime.now(timezone.utc) + timedelta(hours=6),
                is_active=True,
            )
        )
        await db.commit()
        user_id = user.user_id
        token = create_access_token(str(user_id))

    today = datetime.now(timezone.utc).date()
    d_trade = (today - timedelta(days=3)).isoformat()

    async def fake_dhan_pages(self, access_token, *, from_date_str, to_date_str, page_number=0):
        if page_number == 0 and from_date_str <= d_trade <= to_date_str:
            return [
                {
                    "exchangeTradeId": f"T1_{suffix}",
                    "transactionType": "BUY",
                    "tradedQuantity": 10,
                    "tradedPrice": 500.0,
                    "customSymbol": "HDFCBANK",
                    "securityId": "1333",
                    "exchangeSegment": "NSE_EQ",
                    "productType": "INTRADAY",
                    "exchangeTime": f"{d_trade} 10:15:00",
                },
                {
                    "exchangeTradeId": f"T2_{suffix}",
                    "transactionType": "SELL",
                    "tradedQuantity": 10,
                    "tradedPrice": 550.0,
                    "customSymbol": "HDFCBANK",
                    "securityId": "1333",
                    "exchangeSegment": "NSE_EQ",
                    "productType": "INTRADAY",
                    "exchangeTime": f"{d_trade} 15:00:00",
                },
            ]
        return []

    headers = {"Authorization": f"Bearer {token}"}
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Angel One must return 400 explaining API limitation
        r_angel = await client.post("/api/v1/brokers/angel_one/sync-history", headers=headers)
        assert r_angel.status_code == 400

        # Dhan sync-history returns 202 and executes background task
        with patch(
            "app.services.dhan.DhanClient.fetch_historical_trades_page",
            new=fake_dhan_pages,
        ):
            r_dhan = await client.post(
                "/api/v1/brokers/dhan/sync-history?days=30", headers=headers
            )
            assert r_dhan.status_code == 202
            job_data = r_dhan.json()
            assert job_data["broker_name"] == "Dhan"

            r_job = await client.get(
                f"/api/v1/brokers/sync-jobs/{job_data['job_id']}", headers=headers
            )
            assert r_job.status_code == 200
            assert r_job.json()["status"] == "COMPLETED"
            assert r_job.json()["trades_fetched"] == 2
            assert r_job.json()["days_synced"] == 1

            r_tb = await client.get(
                f"/api/v1/users/api_hist_{suffix}/trade-book", headers=headers
            )
            assert r_tb.status_code == 200
            assert r_tb.json()["total"] == 1
            assert r_tb.json()["entries"][0]["net_pnl"] == 500.0

    async with AsyncSessionLocal() as db:
        u = await db.scalar(select(User).where(User.user_id == user_id))
        if u:
            await db.delete(u)
            await db.commit()


if __name__ == "__main__":
    import asyncio

    test_fifo_multiday_buy_day1_sell_day10()
    test_fifo_partial_exit_and_averaging()
    test_fifo_short_first_fno_and_orphan_delivery_sell()
    asyncio.run(test_dedup_and_multibroker_sum_in_db())
    asyncio.run(test_api_sync_history_endpoints())
    print("ALL 5 HISTORICAL SYNC TESTS PASSED")
