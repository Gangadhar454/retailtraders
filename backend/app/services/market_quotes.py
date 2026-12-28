"""Live market quote fetcher & realistic trade-detail generator for stipulated traders.

Fetches current NIFTY 50, BANKNIFTY, and top NSE equity spot prices (cached for 15 minutes)
so simulated option strikes, premiums, and equity buy/sell prices stay anchored to real
live market levels.
"""

from __future__ import annotations

import logging
import random
import time as py_time
from datetime import date, timedelta
from typing import Any

import httpx

from app.core.market_calendar import is_nse_trading_day

logger = logging.getLogger("netpnl.market_quotes")

_CACHE_TTL_SEC = 900  # 15 minutes
_last_fetched_at: float = 0.0

_DEFAULT_SPOTS: dict[str, float] = {
    "^NSEI": 25390.0,
    "^NSEBANK": 63390.0,
    "^BSESN": 83500.0,
    "RELIANCE.NS": 1230.0,
    "HDFCBANK.NS": 858.0,
    "INFY.NS": 1093.0,
    "TCS.NS": 2492.0,
    "ICICIBANK.NS": 1646.0,
    "SBIN.NS": 1102.0,
    "AXISBANK.NS": 1394.0,
    "LT.NS": 4220.0,
    "BAJFINANCE.NS": 1090.0,
}

_STOCK_FUT_LOTS: dict[str, int] = {
    "RELIANCE.NS": 500,
    "HDFCBANK.NS": 550,
    "INFY.NS": 400,
    "TCS.NS": 175,
    "ICICIBANK.NS": 700,
    "SBIN.NS": 750,
    "AXISBANK.NS": 625,
    "LT.NS": 150,
    "BAJFINANCE.NS": 750,
}

_spot_cache: dict[str, float] = dict(_DEFAULT_SPOTS)

_EQUITY_NAMES: dict[str, str] = {
    "RELIANCE.NS": "RELIANCE",
    "HDFCBANK.NS": "HDFCBANK",
    "INFY.NS": "INFY",
    "TCS.NS": "TCS",
    "ICICIBANK.NS": "ICICIBANK",
    "SBIN.NS": "SBIN",
    "AXISBANK.NS": "AXISBANK",
    "LT.NS": "LT",
    "BAJFINANCE.NS": "BAJFINANCE",
}


async def refresh_live_spots(force: bool = False) -> dict[str, float]:
    """Fetch latest NSE index & stock spot prices from Yahoo Finance with safe fallback."""
    global _last_fetched_at
    now = py_time.monotonic()
    if not force and (now - _last_fetched_at) < _CACHE_TTL_SEC:
        return _spot_cache

    symbols = list(_DEFAULT_SPOTS.keys())
    try:
        async with httpx.AsyncClient(timeout=4.0, headers={"User-Agent": "Mozilla/5.0"}) as client:
            for sym in symbols:
                try:
                    resp = await client.get(
                        f"https://query1.finance.yahoo.com/v8/finance/chart/{sym}",
                        params={"interval": "1d", "range": "1d"},
                    )
                    if resp.status_code == 200:
                        meta = resp.json().get("chart", {}).get("result", [{}])[0].get("meta", {})
                        price = meta.get("regularMarketPrice") or meta.get("previousClose")
                        if isinstance(price, (int, float)) and price > 0:
                            _spot_cache[sym] = float(price)
                except Exception:
                    continue
        _last_fetched_at = now
    except Exception as exc:
        logger.debug("Live spot refresh fallback: %s", exc)
        _last_fetched_at = now

    return _spot_cache


def get_cached_spots() -> dict[str, float]:
    return _spot_cache


def _adjust_for_nse_holiday(exp: date) -> date:
    """If an expiry falls on an NSE holiday/weekend, move to the prior trading day."""
    for _ in range(7):
        if is_nse_trading_day(exp):
            return exp
        exp -= timedelta(days=1)
    return exp


def _next_tuesday_expiry(ref: date | None = None) -> str:
    """NSE NIFTY weekly expiry is every Tuesday (shifted earlier if holiday)."""
    d = ref or date.today()
    days_ahead = (1 - d.weekday()) % 7  # 1 = Tuesday
    exp = _adjust_for_nse_holiday(d + timedelta(days=days_ahead))
    if exp < d:
        exp = _adjust_for_nse_holiday(d + timedelta(days=days_ahead + 7))
    return exp.strftime("%d%b").upper()


def _last_tuesday_monthly_date(ref: date | None = None) -> date:
    """Return the NSE monthly expiry date (last Tuesday of the month)."""
    d = ref or date.today()

    def _last_tue(year: int, month: int) -> date:
        if month == 12:
            last_day = date(year, 12, 31)
        else:
            last_day = date(year, month + 1, 1) - timedelta(days=1)
        back = (last_day.weekday() - 1) % 7
        return _adjust_for_nse_holiday(last_day - timedelta(days=back))

    exp = _last_tue(d.year, d.month)
    if exp < d:
        ny, nm = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
        exp = _last_tue(ny, nm)
    return exp


def _last_tuesday_monthly_expiry(ref: date | None = None) -> str:
    """NSE BANKNIFTY monthly expiry is the last Tuesday of the month."""
    return _last_tuesday_monthly_date(ref).strftime("%d%b").upper()


def _next_thursday_sensex_expiry(ref: date | None = None) -> tuple[str, int]:
    """BSE SENSEX weekly expiry is every Thursday (lot 20 in Dec 2026, 25 from Jan 2027)."""
    d = ref or date.today()
    days_ahead = (3 - d.weekday()) % 7  # 3 = Thursday
    exp = _adjust_for_nse_holiday(d + timedelta(days=days_ahead))
    if exp < d:
        exp = _adjust_for_nse_holiday(d + timedelta(days=days_ahead + 7))
    lot_size = 25 if exp >= date(2027, 1, 1) else 20
    return exp.strftime("%d%b").upper(), lot_size


def _make_futures_trade(
    leg_pnl: float,
    fut_mon_code: str,
    is_stock_fut: bool,
) -> dict[str, Any]:
    spots = _spot_cache
    if is_stock_fut:
        yf_sym = random.choice(list(_EQUITY_NAMES.keys()))
        prefix = _EQUITY_NAMES[yf_sym]
        spot = spots.get(yf_sym, _DEFAULT_SPOTS[yf_sym])
        lot_size = _STOCK_FUT_LOTS.get(yf_sym, 500)
    else:
        if random.random() < 0.65:
            prefix = "NIFTY"
            spot = spots.get("^NSEI", 25390.0)
            lot_size = 65
        else:
            prefix = "BANKNIFTY"
            spot = spots.get("^NSEBANK", 63390.0)
            lot_size = 30

    buy_price = round(spot * random.uniform(0.9985, 1.0015), 2)
    lots = random.randint(1, 3)
    qty = lots * lot_size
    # Ensure realistic intraday futures move (within +/- 3%)
    while abs(leg_pnl) / max(1.0, buy_price * qty) > 0.03 and lots < 25:
        lots += 1
        qty = lots * lot_size
    sell_price = round(buy_price + (leg_pnl / qty), 2)
    actual_pnl = round((sell_price - buy_price) * qty, 2)
    return {
        "symbol": f"{prefix} {fut_mon_code} FUT",
        "qty": int(qty),
        "buy_price": buy_price,
        "sell_price": sell_price,
        "pnl": actual_pnl,
    }


def _make_single_trade(
    use_equity: bool,
    leg_pnl: float,
    nifty_exp_code: str,
    bnf_exp_code: str,
    sensex_exp_code: str,
    sensex_lot_size: int,
    fut_mon_code: str,
) -> dict[str, Any]:
    spots = _spot_cache
    if use_equity:
        yf_sym = random.choice(list(_EQUITY_NAMES.keys()))
        script = _EQUITY_NAMES[yf_sym]
        spot = spots.get(yf_sym, _DEFAULT_SPOTS[yf_sym])
        buy_price = round(spot * random.uniform(0.992, 1.008), 2)
        target_move_pct = random.uniform(0.004, 0.022)
        min_qty = max(1, int(abs(leg_pnl) / max(1.0, buy_price * target_move_pct)))
        qty = max(5, min(5000, min_qty))
        sell_price = round(buy_price + (leg_pnl / qty), 2)
        if sell_price <= buy_price * 0.90:
            qty = max(qty, int(abs(leg_pnl) / max(1.0, buy_price * 0.025)) + 1)
            sell_price = round(buy_price + (leg_pnl / qty), 2)
        actual_pnl = round((sell_price - buy_price) * qty, 2)
        return {
            "symbol": script,
            "qty": int(qty),
            "buy_price": buy_price,
            "sell_price": sell_price,
            "pnl": actual_pnl,
        }

    roll = random.random()
    # ~18% Index Futures / Stock Futures on F&O trades
    if roll < 0.10:
        return _make_futures_trade(leg_pnl, fut_mon_code, is_stock_fut=False)
    if roll < 0.18:
        return _make_futures_trade(leg_pnl, fut_mon_code, is_stock_fut=True)

    if roll < 0.36:
        spot = spots.get("^BSESN", 83500.0)
        step = 100
        lot_size = sensex_lot_size
        prefix = "SENSEX"
        exp_code = sensex_exp_code
    elif roll < 0.62:
        spot = spots.get("^NSEBANK", 63390.0)
        step = 100
        lot_size = 30
        prefix = "BANKNIFTY"
        exp_code = bnf_exp_code
    else:
        spot = spots.get("^NSEI", 25390.0)
        step = 50
        lot_size = 65
        prefix = "NIFTY"
        exp_code = nifty_exp_code

    atm = round(spot / step) * step
    strike_offset = random.choice([-2, -1, 0, 1, 2]) * step
    strike = int(atm + strike_offset)
    opt_type = random.choice(["CE", "PE"])
    symbol = f"{prefix} {exp_code} {strike} {opt_type}"

    if strike_offset == 0:
        base_prem = random.uniform(115.0, 260.0)
    elif abs(strike_offset) == step:
        base_prem = random.uniform(75.0, 195.0)
    else:
        base_prem = random.uniform(45.0, 145.0)
    buy_price = round(base_prem, 2)

    lots = random.randint(1, 5)
    qty = lots * lot_size
    while buy_price + (leg_pnl / qty) < 5.0 and lots < 60:
        lots += 2
        qty = lots * lot_size

    # Keep option premium realistic without clamping sell_price below 5
    if buy_price + (leg_pnl / qty) < 5.0:
        buy_price = round(abs(leg_pnl) / qty + random.uniform(12.0, 45.0), 2)

    sell_price = round(buy_price + (leg_pnl / qty), 2)
    actual_pnl = round((sell_price - buy_price) * qty, 2)

    return {
        "symbol": symbol,
        "qty": int(qty),
        "buy_price": buy_price,
        "sell_price": sell_price,
        "pnl": actual_pnl,
    }


def generate_realistic_trade_details(
    archetype: str,
    net_pnl: float,
    trade_count: int,
    ref_date: date | None = None,
) -> list[dict[str, Any]]:
    """Generate `trade_count` (up to 25) realistic script-level trade breakdown rows
    anchored to live spots, with individual P&Ls summing to `net_pnl`."""
    nifty_exp = _next_tuesday_expiry(ref_date)
    bnf_exp = _last_tuesday_monthly_expiry(ref_date)
    sensex_exp, sensex_lot = _next_thursday_sensex_expiry(ref_date)
    fut_mon = _last_tuesday_monthly_date(ref_date).strftime("%b").upper()
    n_legs = max(1, min(25, int(trade_count or 1)))

    # Partition net_pnl across n_legs (some small wins and losses that sum to net_pnl)
    if n_legs == 1:
        leg_pnls = [round(net_pnl, 2)]
    else:
        avg = net_pnl / n_legs
        spread = max(350.0, abs(avg) * 1.4)
        raw = [avg + random.uniform(-spread, spread) for _ in range(n_legs - 1)]
        # Keep non-zero legs
        raw = [round(v if abs(v) >= 50 else (150.0 if v >= 0 else -150.0), 2) for v in raw]
        last = round(net_pnl - sum(raw), 2)
        leg_pnls = raw + [last]

    details: list[dict[str, Any]] = []
    for leg_pnl in leg_pnls:
        use_equity = archetype == "swing_trader" or (
            archetype == "scalper" and random.random() < 0.45
        )
        details.append(
            _make_single_trade(
                use_equity,
                leg_pnl,
                nifty_exp,
                bnf_exp,
                sensex_exp,
                sensex_lot,
                fut_mon,
            )
        )

    return details
