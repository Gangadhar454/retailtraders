from __future__ import annotations

import asyncio
from datetime import date, timedelta

from sqlalchemy import func, select

from app.core.database import AsyncSessionLocal, init_models
from app.core.market_calendar import is_nse_trading_day
from app.models import LinkedBroker, User
from app.simulation.engine import (
    _generate_pnl,
    ensure_daily_simulated_growth,
    is_weekly_profit_day,
)


def test_weekly_profit_day_exactly_once_per_week_and_net_positive() -> None:
    # Check 4 consecutive weeks in Dec 2026
    monday = date(2026, 12, 7)
    for w in range(4):
        week_start = monday + timedelta(days=w * 7)
        trading_days = [
            week_start + timedelta(days=i)
            for i in range(5)
            if is_nse_trading_day(week_start + timedelta(days=i))
        ]
        profit_days = [d for d in trading_days if is_weekly_profit_day(d)]
        assert len(profit_days) == 1, f"Expected 1 profit day in week {week_start}, got {profit_days}"

        # Verify simulated cohort ends net positive on profit day and net negative on normal day
        pday = profit_days[0]
        nday = next(d for d in trading_days if d != pday)

        archetypes = ["options_buyer"] * 450 + ["expiry_gambler"] * 80 + ["scalper"] * 40 + ["options_seller"] * 30
        profit_sum = sum(_generate_pnl(a, is_large_event=True, day=pday)[0] for a in archetypes)
        normal_sum = sum(_generate_pnl(a, is_large_event=True, day=nday)[0] for a in archetypes)
        assert profit_sum > 0, f"Expected positive total on {pday}, got {profit_sum}"
        assert normal_sum < 0, f"Expected negative total on {nday}, got {normal_sum}"


async def _test_daily_growth_async() -> None:
    await init_models()
    async with AsyncSessionLocal() as db:
        target = date(2026, 12, 29)  # NSE trading day (Tuesday)
        before = await db.scalar(select(func.count(User.user_id)).where(User.is_simulated.is_(True))) or 0
        added1 = await ensure_daily_simulated_growth(db, target_date=target)
        added2 = await ensure_daily_simulated_growth(db, target_date=target)
        after = await db.scalar(select(func.count(User.user_id)).where(User.is_simulated.is_(True))) or 0

        if before == after:
            # Already seeded for target date in local DB; both calls return 0
            assert added1 == 0 and added2 == 0
        else:
            assert 1 <= added1 <= 20
            assert added2 == 0
            assert after == before + added1
            brokers = await db.scalar(select(func.count(LinkedBroker.link_id))) or 0
            assert brokers >= added1


if __name__ == "__main__":
    test_weekly_profit_day_exactly_once_per_week_and_net_positive()
    asyncio.run(_test_daily_growth_async())
    print("ALL SIMULATION GROWTH TESTS PASSED")
