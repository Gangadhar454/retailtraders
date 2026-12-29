"""
Simulation Engine for NetPnL / RetailTraders.

Manages the 130-trader persistent cohort, backfilled historical equity curves,
live market-hours staggered posting, and instant admin burst triggers.
"""
from __future__ import annotations

import logging
import random
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import and_, case, func, select, update
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.market_calendar import is_nse_trading_day
from app.models import BrokerName, LinkedBroker, PnLRecord, PnLSource, User, utcnow
from app.core.security import hash_password
from app.services.market_quotes import generate_realistic_trade_details, refresh_live_spots
from app.simulation.cohort import PERSONAS, Persona

logger = logging.getLogger("netpnl.simulation")

# Indian Standard Time offset (+05:30)
IST = timezone(timedelta(hours=5, minutes=30))

# Official Launch Date of RetailTraders (Oct 25, 2026)
LAUNCH_DATE = date(2026, 10, 25)

# Authentic Indian trader session notes
AUTHENTIC_NOTES = {
    "loss_small": [
        "Small SL hit in BankNifty morning range. Closed system.",
        "1 trade, 1 SL. Discipline kept intact.",
        "Market was choppy, gave back morning gains. Flat to small red.",
        "Trailed SL got triggered on a sharp pullback.",
        "Tight risk management today. -1R.",
    ],
    "loss_medium": [
        "Overtraded in 24500 CE. Need to work on emotional control.",
        "Hero-zero expiry trade went straight to zero as usual.",
        "Revenge traded after first SL. Costly mistake.",
        "Fought the trend today. Bad execution on Bank Nifty.",
        "Held onto losing position hoping for a V-shape reversal.",
        "Decay ate up option buyers in the afternoon session.",
    ],
    "loss_large": [
        "Brutal expiry day. Sized up too much on the breakdown.",
        "Worst trading session this month. Breached daily loss limit.",
        "Averaged down on losing calls. Hard lesson learned.",
        "Zero risk management today. Stepping away from screen for 2 days.",
    ],
    "profit_modest": [
        "Clean 1:2 RR on Nifty morning 15-min opening range breakout.",
        "2 trades, both green. Locked profit and shut terminal.",
        "VWAP bounce trade worked well. Booked at first resistance.",
        "Quick morning scalp on Bank Nifty opening bell.",
        "Followed trading rules: 1 lot, strict stop loss, green day.",
    ],
    "profit_good": [
        "Rode the afternoon trend in Nifty. Great risk reward today.",
        "Expiry gamma spike favored long calls. Partial booked.",
        "Patiently waited for the 2 PM breakout. Beautiful move.",
        "Big trend day. Let the winner run till 3:15 PM.",
    ],
}


def now_ist() -> datetime:
    """Current time in Indian Standard Time."""
    return datetime.now(IST)


def is_weekly_profit_day(d: date) -> bool:
    """Deterministically pick 1 NSE trading day per ISO week to be a broad green market day."""
    if not is_nse_trading_day(d):
        return False
    iso_year, iso_week, _ = d.isocalendar()
    monday = d - timedelta(days=d.weekday())
    trading_days = [
        monday + timedelta(days=i)
        for i in range(5)
        if is_nse_trading_day(monday + timedelta(days=i))
    ]
    if not trading_days:
        return False
    chosen = random.Random(iso_year * 100 + iso_week).choice(trading_days)
    return d == chosen


_DYNAMIC_FIRST_NAMES = (
    "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan",
    "Krishna", "Ishaan", "Shaurya", "Atharv", "Pranav", "Rohan", "Karthik",
    "Siddharth", "Varun", "Nikhil", "Aniket", "Gaurav", "Harsh", "Mayank",
    "Piyush", "Tushar", "Yash", "Kunal", "Saurabh", "Deepak", "Manish", "Rahul",
    "Ananya", "Diya", "Saanvi", "Aadhya", "Kavya", "Priya", "Neha", "Pooja",
    "Shreya", "Riya", "Meera", "Nandini", "Tanvi", "Aishwarya", "Kritika",
    "Sakshi", "Swati", "Divya", "Sneha", "Pallavi",
)

_DYNAMIC_LAST_NAMES = (
    "Sharma", "Verma", "Patel", "Reddy", "Nair", "Iyer", "Menon", "Kulkarni",
    "Deshmukh", "Joshi", "Agarwal", "Gupta", "Bansal", "Mittal", "Singhal",
    "Chauhan", "Rathore", "Yadav", "Mishra", "Tiwari", "Pandey", "Dubey",
    "Srivastava", "Saxena", "Bhattacharya", "Chatterjee", "Mukherjee", "Sen",
    "Das", "Bose", "Ghosh", "Banerjee", "Natarajan", "Subramanian", "Krishnan",
    "Rao", "Naidu", "Chowdhury", "Goyal", "Khanna", "Malhotra", "Kapoor",
    "Mehta", "Shah", "Desai", "Parekh", "Thakur", "Pawar", "Jadhav", "Shinde",
)

_DYNAMIC_ARCHETYPES = (
    "options_buyer",
    "options_seller",
    "scalper",
    "expiry_gambler",
    "swing_trader",
)


def _archetype_for_user(username: str, persona_map: dict[str, Persona]) -> str:
    if username in persona_map:
        return persona_map[username]["archetype"]
    idx = sum(ord(ch) for ch in username) % len(_DYNAMIC_ARCHETYPES)
    return _DYNAMIC_ARCHETYPES[idx]


def is_market_open_ist() -> bool:
    """Checks if current IST time falls within NSE/BSE market hours (09:15 to 15:45 Mon-Fri, excluding NSE holidays)."""
    current = now_ist()
    if not is_nse_trading_day(current.date()):
        return False
    market_open = time(9, 15)
    market_close = time(15, 45)
    return market_open <= current.time() <= market_close


def _generate_pnl(
    archetype: str,
    is_large_event: bool = False,
    note_probability: float = 0.0,
    day: date | None = None,
) -> tuple[float, int, str | None]:
    """
    Generates realistic P&L amount and trade count based on trader archetype.
    Includes daily market-regime variance, weekly broad-market profit days, and
    rare fat-tail profit/loss days.
    """
    eval_day = day or now_ist().date()
    day_regime = random.Random(eval_day.toordinal() * 31337).uniform(0.75, 1.35)
    profit_day = is_weekly_profit_day(eval_day)

    if archetype == "options_seller":
        is_profit = random.random() < (0.78 if profit_day else 0.68)
        if is_profit:
            if random.random() < (0.14 if profit_day else 0.08):
                pnl = round(random.uniform(12000, 38000) * day_regime, 2)
            else:
                pnl = round(random.uniform(1200, 11500), 2)
            trades = random.randint(2, 6)
        else:
            pnl = round(-random.uniform(2000, 12000 if profit_day else 18000), 2)
            trades = random.randint(2, 6)

    elif archetype == "scalper":
        is_profit = random.random() < (0.68 if profit_day else 0.52)
        trades = random.randint(3, 10)
        if is_profit:
            if random.random() < (0.16 if profit_day else 0.10):
                pnl = round(random.uniform(8500, 26000) * day_regime, 2)
            else:
                pnl = round(random.uniform(900, 8200), 2)
        else:
            pnl = round(-random.uniform(700, 4200 if profit_day else 5200), 2)

    elif archetype == "expiry_gambler":
        is_profit = random.random() < (0.55 if profit_day else 0.22)
        trades = random.randint(6, 32)
        if is_profit:
            tail = random.random()
            if tail < (0.08 if profit_day else 0.05):
                pnl = round(random.uniform(115000, 240000) * day_regime, 2)
            elif tail < (0.28 if profit_day else 0.20):
                pnl = round(random.uniform(45000, 115000) * day_regime, 2)
            else:
                pnl = round(random.uniform(8000, 45000) * day_regime, 2)
        else:
            if is_large_event and not profit_day and random.random() < 0.15:
                pnl = round(-random.uniform(45000, 140000), 2)
            else:
                pnl = round(-random.uniform(3000, 18000 if profit_day else 26000), 2)

    elif archetype == "swing_trader":
        is_profit = random.random() < (0.72 if profit_day else 0.48)
        trades = random.randint(1, 3)
        if is_profit:
            if random.random() < (0.18 if profit_day else 0.12):
                pnl = round(random.uniform(22000, 65000) * day_regime, 2)
            else:
                pnl = round(random.uniform(3000, 20000), 2)
        else:
            pnl = round(-random.uniform(2000, 9000 if profit_day else 12000), 2)

    else:
        # Default options_buyer: ~14% win rate on normal days, ~58% on weekly profit days
        is_profit = random.random() < (0.58 if profit_day else 0.14)
        trades = random.randint(4, 22)
        if is_profit:
            if random.random() < (0.18 if profit_day else 0.12):
                pnl = round(random.uniform(24000, 78000) * day_regime, 2)
            else:
                pnl = round(random.uniform(2200, 22000), 2)
        else:
            if not profit_day and random.random() < 0.08:
                pnl = round(-random.uniform(25000, 65000), 2)
            elif random.random() < (0.20 if profit_day else 0.40):
                pnl = round(-random.uniform(4000, 14000 if profit_day else 18000), 2)
            else:
                pnl = round(-random.uniform(700, 4200 if profit_day else 4500), 2)

    return pnl, trades, None


INTRADAY_NOTES = {
    "profit": [
        "Added a second scalp on BankNifty retest.",
        "Afternoon momentum breakout worked well.",
        "Trailing stop loss locked in gains.",
        "Booked remaining lots at resistance 2.",
        "Locked profit on second entry and closed screens.",
    ],
    "loss": [
        "Gave back some morning profits on false breakout.",
        "SL hit on afternoon reversal. Done for the day.",
        "Choppy post-lunch session. Trailed SL triggered.",
        "Overtraded in expiry afternoon. Shutting terminal.",
        "Fought the 2 PM reversal. Small red day now.",
    ],
}


def _generate_intraday_delta(
    archetype: str,
    current_pnl: float,
    current_trades: int,
    note_probability: float = 0.0,
    day: date | None = None,
) -> tuple[float, int, str | None]:
    """Generates an authentic intraday P&L adjustment and extra trades."""
    profit_day = is_weekly_profit_day(day or now_ist().date())

    if archetype == "options_seller":
        is_profit = random.random() < (0.80 if profit_day else 0.70)
        trades = 1 if current_trades >= 12 else random.randint(1, 2)
        delta = round(random.uniform(400, 2200), 2) if is_profit else round(-random.uniform(800, 3800), 2)

    elif archetype == "scalper":
        is_profit = random.random() < (0.68 if profit_day else 0.50)
        trades = 1 if current_trades >= 20 else random.randint(1, 3)
        delta = round(random.uniform(350, 2000), 2) if is_profit else round(-random.uniform(400, 1800), 2)

    elif archetype == "expiry_gambler":
        is_profit = random.random() < (0.55 if profit_day else 0.25)
        trades = 1 if current_trades >= 35 else random.randint(2, 6)
        delta = round(random.uniform(3500, 22000), 2) if is_profit else round(-random.uniform(2500, 18000), 2)

    elif archetype == "swing_trader":
        is_profit = random.random() < (0.72 if profit_day else 0.50)
        trades = 0 if current_trades >= 4 else 1
        delta = round(random.uniform(500, 1800), 2) if is_profit else round(-random.uniform(400, 1400), 2)

    else:
        # Default options_buyer
        is_profit = random.random() < (0.60 if profit_day else 0.20)
        trades = 1 if current_trades >= 22 else random.randint(1, 4)
        delta = round(random.uniform(1200, 7500), 2) if is_profit else round(-random.uniform(1500, 8500), 2)

    return delta, trades, None


async def ensure_cohort_seeded(db: AsyncSession) -> int:
    """
    Ensures all 130 persistent personas exist in the `users` table with `is_simulated = True`.
    Persona creation dates and trading session history strictly start from LAUNCH_DATE (Oct 25, 2026).
    """
    # 0. Clean up any legacy simulated records prior to LAUNCH_DATE (never touch real users' 1-year broker history)
    legacy_recs = await db.execute(
        select(PnLRecord).where(
            PnLRecord.date < LAUNCH_DATE,
            PnLRecord.is_simulated.is_(True),
        )
    )
    legacy_list = list(legacy_recs.scalars().all())
    if legacy_list:
        for lr in legacy_list:
            await db.delete(lr)
        await db.commit()
        logger.info("Purged %d legacy records prior to launch date %s", len(legacy_list), LAUNCH_DATE)

    # Fetch existing simulated users
    result = await db.execute(select(User).where(User.is_simulated.is_(True)))
    existing_users = {u.username: u for u in result.scalars().all()}

    dummy_hash = hash_password("P@ssword123")
    users_created = 0

    # 1. Create missing personas with created_at on Oct 25, 2026
    for p in PERSONAS:
        if p["username"] not in existing_users:
            created_hour = random.randint(8, 18)
            created_minute = random.randint(0, 59)
            user_created_at = datetime(
                LAUNCH_DATE.year,
                LAUNCH_DATE.month,
                LAUNCH_DATE.day,
                created_hour,
                created_minute,
                tzinfo=timezone.utc,
            )
            user = User(
                user_id=uuid.uuid4(),
                email=f"{p['username']}@community.retailtraders.in",
                password_hash=dummy_hash,
                display_name=p["display_name"],
                username=p["username"],
                bio=None,
                avatar_seed=p["avatar_seed"],
                verified_upi_id=None,
                upi_verified_name=None,
                upi_verification_status="UNVERIFIED",
                is_active=True,
                is_simulated=True,
                created_at=user_created_at,
            )
            db.add(user)
            existing_users[p["username"]] = user
            users_created += 1

    if users_created:
        await db.commit()
        logger.info("Created %d persistent simulated users (launch date %s)", users_created, LAUNCH_DATE)

    # 2. Backfill realistic history strictly from LAUNCH_DATE (Oct 25, 2026) up to yesterday
    yesterday = date.today() - timedelta(days=1)
    trading_days: list[date] = []
    curr = LAUNCH_DATE
    while curr <= yesterday:
        if curr.weekday() < 5:  # Mon to Fri
            trading_days.append(curr)
        curr += timedelta(days=1)

    records_created = 0
    persona_map = {p["username"]: p for p in PERSONAS}

    # Ensure linked broker accounts exist for verified personas
    for username, user in existing_users.items():
        persona_info = persona_map.get(username)
        if not persona_info or not persona_info.get("verified_broker"):
            continue

        broker_str = persona_info["verified_broker"]
        broker_enum = (
            BrokerName.UPSTOX
            if broker_str == "Upstox"
            else BrokerName.DHAN
            if broker_str == "Dhan"
            else BrokerName.ANGEL_ONE
        )

        # Check existing link
        link_res = await db.execute(
            select(LinkedBroker).where(
                and_(
                    LinkedBroker.user_id == user.user_id,
                    LinkedBroker.broker_name == broker_enum,
                )
            )
        )
        if not link_res.scalars().first():
            link = LinkedBroker(
                link_id=uuid.uuid4(),
                user_id=user.user_id,
                broker_name=broker_enum,
                broker_user_id=f"SIM_{user.username[:8].upper()}",
                broker_legal_name=user.display_name,
                is_active=True,
                created_at=user.created_at,
            )
            db.add(link)

    for username, user in existing_users.items():
        persona_info = persona_map.get(username)
        if not persona_info:
            continue

        # Check existing records for this user
        rec_res = await db.execute(
            select(PnLRecord.date).where(PnLRecord.user_id == user.user_id)
        )
        existing_dates = set(rec_res.scalars().all())

        for t_day in trading_days:
            if t_day in existing_dates:
                continue

            # Check if this persona traded on this day
            if random.random() > persona_info["activity_prob"]:
                continue

            pnl, trades, _ = _generate_pnl(persona_info["archetype"])
            # Generate realistic timestamp during market hours for that day
            hour = random.randint(9, 15)
            minute = random.randint(15, 55)
            created_dt = datetime(t_day.year, t_day.month, t_day.day, hour, minute, tzinfo=IST)

            # Only verified broker trades are published
            record_verified = True
            broker_name_str = persona_info.get("verified_broker") or random.choice(
                ["Upstox", "Angel One", "Dhan"]
            )
            source_enum = (
                PnLSource.UPSTOX
                if broker_name_str == "Upstox"
                else PnLSource.DHAN
                if broker_name_str == "Dhan"
                else PnLSource.ANGEL_ONE
            )

            rec = PnLRecord(
                record_id=uuid.uuid4(),
                user_id=user.user_id,
                date=t_day,
                net_pnl=pnl,
                is_verified=record_verified,
                broker_source=broker_name_str,
                source=source_enum,
                has_manual_entry=not record_verified,
                manual_net_pnl=None if record_verified else pnl,
                trade_count=trades,
                notes=None,
                is_simulated=True,
                created_at=created_dt.astimezone(timezone.utc),
            )
            db.add(rec)
            records_created += 1

    if records_created:
        await db.commit()
        logger.info("Backfilled %d historical records for simulated cohort", records_created)

    # Ensure all simulated users have no bio and simulated posts have no notes/comments
    await db.execute(
        update(User)
        .where(User.is_simulated.is_(True))
        .values(bio=None)
    )
    await db.execute(
        update(PnLRecord)
        .where(PnLRecord.is_simulated.is_(True))
        .values(notes=None)
    )
    await db.commit()

    return len(existing_users)


async def create_random_simulated_users(
    db: AsyncSession,
    count: int,
    *,
    batch_size: int = 50,
) -> int:
    """Create `count` unique simulated Indian retail traders with active linked brokers."""
    if count <= 0:
        return 0

    existing_usernames = set((await db.scalars(select(User.username))).all())
    dummy_hash = hash_password("P@ssword123")
    now_utc = datetime.now(timezone.utc)
    today_tag = now_ist().strftime("%m%d")
    created = 0
    pending_in_batch = 0

    for idx in range(count):
        display_name = ""
        username = ""
        for _attempt in range(30):
            first = random.choice(_DYNAMIC_FIRST_NAMES)
            last = random.choice(_DYNAMIC_LAST_NAMES)
            base = f"{first.lower()}_{last.lower()}"
            candidate = (
                base
                if base not in existing_usernames
                else f"{base}_{random.randint(10, 9999)}"
            )
            if candidate not in existing_usernames:
                display_name = f"{first} {last}"
                username = candidate
                existing_usernames.add(candidate)
                break
        if not username:
            username = f"trader_{today_tag}_{idx}_{random.randint(1000, 99999)}"
            display_name = f"Trader {idx + 1}"
            existing_usernames.add(username)

        initials_seed = "".join(part[0].upper() for part in display_name.split()[:2]) or "TR"
        user = User(
            user_id=uuid.uuid4(),
            email=f"{username}@community.retailtraders.in",
            password_hash=dummy_hash,
            display_name=display_name,
            username=username,
            bio=None,
            avatar_seed=initials_seed,
            verified_upi_id=None,
            upi_verified_name=None,
            upi_verification_status="UNVERIFIED",
            is_active=True,
            is_simulated=True,
            trader_tag="Beginner",
            trader_tag_session_count=0,
            created_at=now_utc,
        )
        db.add(user)

        broker_enum = random.choice([BrokerName.UPSTOX, BrokerName.ANGEL_ONE, BrokerName.DHAN])
        db.add(
            LinkedBroker(
                link_id=uuid.uuid4(),
                user_id=user.user_id,
                broker_name=broker_enum,
                broker_user_id=f"SIM_{username[:8].upper()}",
                broker_legal_name=display_name,
                is_active=True,
                created_at=now_utc,
            )
        )
        created += 1
        pending_in_batch += 1

        if pending_in_batch >= batch_size:
            await db.commit()
            pending_in_batch = 0

    if pending_in_batch > 0:
        await db.commit()

    logger.info("Created %d random simulated traders", created)
    return created


async def ensure_daily_simulated_growth(
    db: AsyncSession,
    target_date: date | None = None,
) -> int:
    """Add 1-20 new simulated traders once per NSE trading day so the cohort grows organically."""
    today = target_date or now_ist().date()
    if not is_nse_trading_day(today):
        return 0

    day_start_utc = datetime.combine(today, time.min, tzinfo=IST).astimezone(timezone.utc)
    day_end_utc = day_start_utc + timedelta(days=1)

    already_added = await db.scalar(
        select(func.count(User.user_id)).where(
            User.is_simulated.is_(True),
            User.created_at >= day_start_utc,
            User.created_at < day_end_utc,
        )
    ) or 0
    if already_added > 0:
        return 0

    growth_count = random.Random(today.toordinal() * 9973).randint(1, 20)
    created = await create_random_simulated_users(db, growth_count)
    if created:
        logger.info("Added %d daily growth simulated traders for %s", created, today)
    return created


async def trigger_burst(db: AsyncSession, count: int = 5) -> list[dict[str, Any]]:
    """
    Publishes or updates `count` realistic sessions from the persistent cohort.
    Grows the simulated cohort by 1-20 users each trading day and supports
    both initial publishes and live intraday trade updates.
    """
    await ensure_cohort_seeded(db)
    await ensure_daily_simulated_growth(db)
    await refresh_live_spots()

    today = now_ist().date()
    now_utc = datetime.now(timezone.utc)
    persona_map = {p["username"]: p for p in PERSONAS}
    created_entries: list[dict[str, Any]] = []

    # 1. Check for unposted simulated users today
    subq = select(PnLRecord.user_id).where(PnLRecord.date == today)
    query_unposted = (
        select(User)
        .where(
            and_(
                User.is_simulated.is_(True),
                User.user_id.not_in(subq),
            )
        )
    )
    res_unposted = await db.execute(query_unposted)
    available_users = list(res_unposted.scalars().all())

    # 2. Check for existing simulated records today (for intraday updates)
    query_existing = (
        select(PnLRecord)
        .join(User, PnLRecord.user_id == User.user_id)
        .options(selectinload(PnLRecord.user))
        .where(
            and_(
                PnLRecord.date == today,
                PnLRecord.is_simulated.is_(True),
            )
        )
    )
    res_existing = await db.execute(query_existing)
    existing_records = list(res_existing.scalars().all())

    # Decide allocation between initial publishes and intraday updates
    unposted_to_take = 0
    if available_users:
        if not existing_records:
            unposted_to_take = min(count, len(available_users))
        else:
            # 75% initial publishes, remainder intraday updates
            target_unposted = max(1, int(count * 0.75))
            unposted_to_take = min(target_unposted, len(available_users))
            if count - unposted_to_take > len(existing_records):
                unposted_to_take = min(count - len(existing_records), len(available_users))

    updates_to_take = count - unposted_to_take
    if updates_to_take > 0 and not existing_records:
        unposted_to_take = min(count, len(available_users))
        updates_to_take = 0

    # A. Initial posts for selected unposted users
    if unposted_to_take > 0:
        selected_unposted = random.sample(available_users, unposted_to_take)
        for user in selected_unposted:
            persona_info = persona_map.get(user.username, {
                "archetype": _archetype_for_user(user.username, persona_map),
                "display_name": user.display_name,
            })

            pnl, trades, _ = _generate_pnl(
                persona_info["archetype"], is_large_event=True, day=today
            )

            # Only verified broker trades are published
            record_verified = True
            broker_name_str = persona_info.get("verified_broker") or random.choice(
                ["Upstox", "Angel One", "Dhan"]
            )
            source_enum = (
                PnLSource.UPSTOX
                if broker_name_str == "Upstox"
                else PnLSource.DHAN
                if broker_name_str == "Dhan"
                else PnLSource.ANGEL_ONE
            )

            trade_details = generate_realistic_trade_details(
                persona_info["archetype"], pnl, trades, today
            )

            record = PnLRecord(
                record_id=uuid.uuid4(),
                user_id=user.user_id,
                date=today,
                net_pnl=pnl,
                is_verified=record_verified,
                broker_source=broker_name_str,
                source=source_enum,
                has_manual_entry=not record_verified,
                manual_net_pnl=None if record_verified else pnl,
                trade_count=trades,
                trade_details=trade_details,
                notes=None,
                is_simulated=True,
                created_at=now_utc,
                updated_at=now_utc,
            )
            db.add(record)

            created_entries.append({
                "record_id": str(record.record_id),
                "username": user.username,
                "display_name": user.display_name,
                "net_pnl": pnl,
                "is_verified": record_verified,
                "broker_source": broker_name_str,
                "trade_count": trades,
                "notes": None,
                "date": str(today),
                "created_at": now_utc.isoformat(),
                "is_update": False,
            })

    # B. Intraday progression updates for existing records
    if updates_to_take > 0 and existing_records:
        selected_existing = random.sample(existing_records, min(updates_to_take, len(existing_records)))
        for rec in selected_existing:
            user = rec.user
            persona_info = persona_map.get(user.username, {
                "archetype": _archetype_for_user(user.username, persona_map),
                "display_name": user.display_name,
            })

            delta, extra_trades, _ = _generate_intraday_delta(
                persona_info["archetype"],
                rec.net_pnl,
                rec.trade_count,
                day=today,
            )

            rec.trade_count += extra_trades
            rec.net_pnl = round(rec.net_pnl + delta, 2)
            rec.trade_details = generate_realistic_trade_details(
                persona_info["archetype"], rec.net_pnl, rec.trade_count, today
            )
            if rec.has_manual_entry:
                rec.manual_net_pnl = rec.net_pnl
            rec.notes = None
            rec.created_at = now_utc
            rec.updated_at = now_utc

            created_entries.append({
                "record_id": str(rec.record_id),
                "username": user.username,
                "display_name": user.display_name,
                "net_pnl": rec.net_pnl,
                "is_verified": rec.is_verified,
                "broker_source": rec.broker_source,
                "trade_count": rec.trade_count,
                "notes": None,
                "date": str(today),
                "created_at": now_utc.isoformat(),
                "is_update": True,
            })

    if created_entries:
        await db.commit()
        logger.info("Triggered burst/update of %d simulated trades", len(created_entries))

    return created_entries


async def get_admin_metrics(db: AsyncSession) -> dict[str, Any]:
    """
    Computes both Daily (Today) and Total Cumulative (All-Time) statistics,
    clearly separating real users from simulated cohort.
    """
    today = date.today()

    # 1. User stats
    total_users = await db.scalar(select(func.count(User.user_id))) or 0
    real_users_total = await db.scalar(
        select(func.count(User.user_id)).where(User.is_simulated.is_(False))
    ) or 0
    sim_users_total = await db.scalar(
        select(func.count(User.user_id)).where(User.is_simulated.is_(True))
    ) or 0

    # New users created today
    start_today = datetime.combine(today, time.min, tzinfo=timezone.utc)
    real_users_today = await db.scalar(
        select(func.count(User.user_id)).where(
            and_(
                User.is_simulated.is_(False),
                User.created_at >= start_today,
            )
        )
    ) or 0

    # 2. Today's Postings
    today_records = (
        await db.execute(
            select(
                func.count(PnLRecord.record_id).label("total"),
                func.sum(case((PnLRecord.is_simulated.is_(False), 1), else_=0)).label("real"),
                func.sum(
                    case(
                        (
                            and_(
                                PnLRecord.is_simulated.is_(False),
                                or_manual := (PnLRecord.is_verified.is_(False) | PnLRecord.has_manual_entry.is_(True)),
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("real_manual"),
                func.sum(
                    case(
                        (
                            and_(
                                PnLRecord.is_simulated.is_(False),
                                PnLRecord.is_verified.is_(True),
                                PnLRecord.has_manual_entry.is_(False),
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("real_verified"),
                func.sum(case((PnLRecord.is_simulated.is_(True), 1), else_=0)).label("sim"),
            ).where(PnLRecord.date == today)
        )
    ).first()

    today_total = today_records.total if today_records and today_records.total else 0
    today_real = today_records.real if today_records and today_records.real else 0
    today_real_manual = today_records.real_manual if today_records and today_records.real_manual else 0
    today_real_verified = today_records.real_verified if today_records and today_records.real_verified else 0
    today_sim = today_records.sim if today_records and today_records.sim else 0

    # 3. All-Time Cumulative Postings
    all_records = (
        await db.execute(
            select(
                func.count(PnLRecord.record_id).label("total"),
                func.sum(case((PnLRecord.is_simulated.is_(False), 1), else_=0)).label("real"),
                func.sum(
                    case(
                        (
                            and_(
                                PnLRecord.is_simulated.is_(False),
                                (PnLRecord.is_verified.is_(False) | PnLRecord.has_manual_entry.is_(True)),
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("real_manual"),
                func.sum(
                    case(
                        (
                            and_(
                                PnLRecord.is_simulated.is_(False),
                                PnLRecord.is_verified.is_(True),
                                PnLRecord.has_manual_entry.is_(False),
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ).label("real_verified"),
                func.sum(case((PnLRecord.is_simulated.is_(True), 1), else_=0)).label("sim"),
            )
        )
    ).first()

    all_total = all_records.total if all_records and all_records.total else 0
    all_real = all_records.real if all_records and all_records.real else 0
    all_real_manual = all_records.real_manual if all_records and all_records.real_manual else 0
    all_real_verified = all_records.real_verified if all_records and all_records.real_verified else 0
    all_sim = all_records.sim if all_records and all_records.sim else 0

    return {
        "date": str(today),
        "is_market_open": is_market_open_ist() or settings.simulation_all_hours,
        "simulation_enabled": settings.simulation_enabled,
        "daily": {
            "total_users": total_users,
            "new_real_users": real_users_today,
            "total_posts": int(today_total),
            "real_posts": int(today_real),
            "real_manual_posts": int(today_real_manual),
            "real_verified_posts": int(today_real_verified),
            "simulated_posts": int(today_sim),
        },
        "cumulative": {
            "total_users": total_users,
            "total_real_users": real_users_total,
            "total_simulated_users": sim_users_total,
            "total_posts": int(all_total),
            "real_posts": int(all_real),
            "real_manual_posts": int(all_real_manual),
            "real_verified_posts": int(all_real_verified),
            "simulated_posts": int(all_sim),
        },
    }


async def purge_simulated_data(db: AsyncSession) -> dict[str, int]:
    """
    Safely wipes all simulated records and users from the database.
    Real user data is 100% untouched.
    """
    # Delete records first
    res_rec = await db.execute(
        select(PnLRecord.record_id).where(PnLRecord.is_simulated.is_(True))
    )
    rec_ids = res_rec.scalars().all()
    for rid in rec_ids:
        r = await db.get(PnLRecord, rid)
        if r:
            await db.delete(r)

    # Delete users
    res_u = await db.execute(
        select(User.user_id).where(User.is_simulated.is_(True))
    )
    u_ids = res_u.scalars().all()
    for uid in u_ids:
        u = await db.get(User, uid)
        if u:
            await db.delete(u)

    await db.commit()
    logger.info("Purged %d simulated records and %d simulated users", len(rec_ids), len(u_ids))
    return {
        "deleted_records": len(rec_ids),
        "deleted_users": len(u_ids),
    }
