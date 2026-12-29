from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone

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

from app.models import User
from app.schemas import PublicUser
from app.services.trader_tags import (
    IST,
    SessionSnapshot,
    TradeLegSummary,
    apply_tag_hysteresis,
    compute_trader_tag_from_sessions,
    resolve_stored_trader_tag,
)


def _sessions(
    pnls: list[float],
    *,
    start: date = date(2026, 12, 1),
    trade_count: int = 5,
    is_verified: bool = True,
) -> list[SessionSnapshot]:
    return [
        SessionSnapshot(
            session_date=start + timedelta(days=i),
            net_pnl=p,
            trade_count=trade_count,
            is_verified=is_verified,
        )
        for i, p in enumerate(pnls)
    ]


def test_beginner_with_fewer_than_8_verified_sessions() -> None:
    sessions = _sessions([1000, -500, 1200, 800, 400, -200, 300])  # 7 sessions
    # Add an unverified session and a 0-trade session which must NOT count
    sessions.append(
        SessionSnapshot(
            session_date=date(2026, 12, 20),
            net_pnl=5000,
            trade_count=4,
            is_verified=False,
        )
    )
    sessions.append(
        SessionSnapshot(
            session_date=date(2026, 12, 21),
            net_pnl=0,
            trade_count=0,
            is_verified=True,
        )
    )
    tag, count = compute_trader_tag_from_sessions(
        sessions, now=datetime(2026, 12, 28, 17, 0, tzinfo=IST)
    )
    assert count == 7
    assert tag == "Beginner"


def test_firefighter_priority_over_options_trader() -> None:
    # 10 verified sessions, sum < 0, plus 100% F&O legs -> Firefighter must win
    sessions = _sessions([-2000, 500, -1500, -800, 400, -1200, -300, 100, -900, -600])
    legs = [
        TradeLegSummary(
            exchange_segment="NSE_FO",
            symbol="NIFTY 31DEC 25000 CE",
            trade_date=s.session_date,
            entry_date=s.session_date,
        )
        for s in sessions
    ]
    tag, count = compute_trader_tag_from_sessions(
        sessions,
        trade_legs=legs,
        now=datetime(2026, 12, 28, 17, 0, tzinfo=IST),
    )
    assert count == 10
    assert tag == "Firefighter"


def test_rebuilding_and_comeback() -> None:
    # Rebuilding: >= 10 sessions, 20-session sum < 0, last 10 sum >= 0 (so Firefighter does NOT match),
    # last 5 > prev 5.
    # First 5: deeply negative (-5000 * 5 = -25000)
    # Prev 5 (sessions 5..9): -400 * 5 = -2000
    # Last 5 (sessions 10..14): +600 * 5 = +3000 -> last 10 sum = +1000 >= 0, total 15 sum = -24000 < 0
    rebuilding_pnls = [-5000] * 5 + [-400] * 5 + [600] * 5
    tag_rebuilding, _ = compute_trader_tag_from_sessions(
        _sessions(rebuilding_pnls),
        now=datetime(2026, 12, 28, 17, 0, tzinfo=IST),
    )
    assert tag_rebuilding == "Rebuilding"

    # Comeback: >= 10 sessions, 20-session sum >= 0 (so Rebuilding does NOT match),
    # prev 5 < 0, last 5 > 0, and last 10 sum >= 0 (so Firefighter does NOT match).
    comeback_pnls = [5000] * 5 + [-400] * 5 + [1000] * 5
    tag_comeback, _ = compute_trader_tag_from_sessions(
        _sessions(comeback_pnls),
        now=datetime(2026, 12, 28, 17, 0, tzinfo=IST),
    )
    assert tag_comeback == "Comeback"


def test_style_fallback_options_intraday_cash() -> None:
    # Make all 10 sessions positive with one huge day (>50% of abs sum) so Consistent/Steady/Open book don't match.
    base_pnls = [100, 100, 100, 100, 100, 100, 100, 100, 100, 5000]
    sessions = _sessions(base_pnls)
    now = datetime(2026, 12, 28, 17, 0, tzinfo=IST)

    # Options trader (>= 60% F&O)
    opt_legs = [
        TradeLegSummary("NSE_FO", "BANKNIFTY CE", s.session_date, s.session_date)
        for s in sessions[:7]
    ] + [
        TradeLegSummary("NSE_EQ", "INFY", s.session_date, s.session_date)
        for s in sessions[7:]
    ]
    assert compute_trader_tag_from_sessions(sessions, trade_legs=opt_legs, now=now)[0] == "Options trader"

    # Intraday trader (< 60% F&O, >= 60% same-day)
    intraday_legs = [
        TradeLegSummary("NSE_EQ", "RELIANCE", s.session_date, s.session_date)
        for s in sessions[:8]
    ] + [
        TradeLegSummary("NSE_EQ", "TCS", s.session_date, s.session_date - timedelta(days=3))
        for s in sessions[8:]
    ]
    assert compute_trader_tag_from_sessions(sessions, trade_legs=intraday_legs, now=now)[0] == "Intraday trader"

    # Cash trader (< 60% F&O, < 60% same-day -> delivery/positional)
    cash_legs = [
        TradeLegSummary("NSE_EQ", "HDFCBANK", s.session_date, s.session_date - timedelta(days=5))
        for s in sessions[:7]
    ] + [
        TradeLegSummary("NSE_EQ", "ITC", s.session_date, s.session_date)
        for s in sessions[7:]
    ]
    assert compute_trader_tag_from_sessions(sessions, trade_legs=cash_legs, now=now)[0] == "Cash trader"


def test_live_today_session_ignored_before_1600_ist() -> None:
    today = date(2026, 12, 28)
    # 7 prior completed sessions + 1 today session
    sessions = _sessions([500] * 7, start=date(2026, 12, 10))
    sessions.append(
        SessionSnapshot(session_date=today, net_pnl=10000, trade_count=5, is_verified=True)
    )

    before_close = datetime(2026, 12, 28, 15, 30, tzinfo=IST)
    tag_before, count_before = compute_trader_tag_from_sessions(sessions, now=before_close)
    assert count_before == 7
    assert tag_before == "Beginner"

    after_close = datetime(2026, 12, 28, 16, 5, tzinfo=IST)
    tag_after, count_after = compute_trader_tag_from_sessions(sessions, now=after_close)
    assert count_after == 8
    assert tag_after != "Beginner"


def test_hysteresis_keeps_old_tag_for_3_sessions_and_confirms_drawdown() -> None:
    # Normal transition waits 3 completed sessions
    t1, p1, c1 = apply_tag_hysteresis(
        previous_tag="Cash trader",
        previous_session_count=10,
        pending_tag=None,
        newly_computed_tag="Intraday trader",
        current_session_count=11,
    )
    assert (t1, p1, c1) == ("Cash trader", None, 10)

    t2, p2, c2 = apply_tag_hysteresis(
        previous_tag="Cash trader",
        previous_session_count=10,
        pending_tag=None,
        newly_computed_tag="Intraday trader",
        current_session_count=12,
    )
    assert (t2, p2, c2) == ("Cash trader", None, 10)

    t3, p3, c3 = apply_tag_hysteresis(
        previous_tag="Cash trader",
        previous_session_count=10,
        pending_tag=None,
        newly_computed_tag="Intraday trader",
        current_session_count=13,
    )
    assert (t3, p3, c3) == ("Intraday trader", None, 13)

    # Graduating from Beginner to non-drawdown tag is immediate
    tb, pb, cb = apply_tag_hysteresis(
        previous_tag="Beginner",
        previous_session_count=7,
        pending_tag=None,
        newly_computed_tag="Cash trader",
        current_session_count=8,
    )
    assert (tb, pb, cb) == ("Cash trader", None, 8)

    # Firefighter requires 2 consecutive daily runs
    tf1, pf1, cf1 = apply_tag_hysteresis(
        previous_tag="Options trader",
        previous_session_count=12,
        pending_tag=None,
        newly_computed_tag="Firefighter",
        current_session_count=13,
    )
    assert (tf1, pf1, cf1) == ("Options trader", "Firefighter", 12)

    tf2, pf2, cf2 = apply_tag_hysteresis(
        previous_tag="Options trader",
        previous_session_count=12,
        pending_tag=pf1,
        newly_computed_tag="Firefighter",
        current_session_count=13,
    )
    assert (tf2, pf2, cf2) == ("Firefighter", None, 13)


def test_public_user_includes_trader_tag() -> None:
    u = User(
        user_id=uuid.uuid4(),
        email="tagtest@example.com",
        display_name="Tag Tester",
        username="tag_tester",
        avatar_seed="tag_tester",
        trader_tag="Steady hand",
    )
    pub = PublicUser(
        user_id=u.user_id,
        display_name=u.display_name,
        username=u.username,
        bio=u.bio,
        avatar_seed=u.avatar_seed,
        avatar_url=u.avatar_url,
        created_at=datetime.now(timezone.utc),
        is_verified_publisher=True,
        trader_tag=resolve_stored_trader_tag(u),
    )
    assert pub.trader_tag == "Steady hand"

    u_empty = User(
        user_id=uuid.uuid4(),
        email="newbie@example.com",
        display_name="Newbie",
        username="newbie_1",
        avatar_seed="newbie_1",
        trader_tag=None,
        trader_tag_session_count=3,
    )
    assert resolve_stored_trader_tag(u_empty) == "Beginner"


if __name__ == "__main__":
    test_beginner_with_fewer_than_8_verified_sessions()
    test_firefighter_priority_over_options_trader()
    test_rebuilding_and_comeback()
    test_style_fallback_options_intraday_cash()
    test_live_today_session_ignored_before_1600_ist()
    test_hysteresis_keeps_old_tag_for_3_sessions_and_confirms_drawdown()
    test_public_user_includes_trader_tag()
    print("ALL TRADER TAG TESTS PASSED")
