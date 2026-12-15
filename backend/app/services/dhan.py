from __future__ import annotations

import logging
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from app.core.config import settings
from app.services.broker_base import BrokerError

logger = logging.getLogger(__name__)


class DhanError(BrokerError):
    """Raised when DhanHQ rejects a request or returns an unexpected payload."""


@dataclass
class DhanTokenSet:
    access_token: str
    refresh_token: str | None = None
    expires_at: datetime | None = None
    scopes: str | None = None
    user_id: str | None = None
    user_name: str | None = None
    email: str | None = None


@dataclass
class DhanProfile:
    user_id: str
    name: str
    email: str | None = None


@dataclass
class DhanTrade:
    symbol: str
    trade_date: datetime
    pnl: float = 0.0


@dataclass
class DhanSnapshot:
    realized_pnl: float
    unrealized_pnl: float
    trade_count: int
    win_rate: float | None = None
    holdings_value: float = 0.0
    trades: list[DhanTrade] = field(default_factory=list)


class DhanClient:
    """Thin async wrapper over the DhanHQ v2 REST API.

    All calls are made server-side so broker tokens never reach the browser.
    """

    def __init__(
        self,
        api_key: str | None = None,
        api_secret: str | None = None,
    ):
        self.api_key = api_key or settings.dhan_api_key
        self.api_secret = api_secret or settings.dhan_api_secret
        self.redirect_uri = settings.dhan_redirect_uri
        self.api_base = settings.dhan_api_base.rstrip("/")
        self.auth_base = settings.dhan_auth_base.rstrip("/")

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key and self.api_secret)

    def build_authorization_url(self, state: str, api_base: str | None = None) -> str:
        """Build the DhanHQ consent login URL."""
        from urllib.parse import urlencode

        if not self.is_configured:
            raise DhanError(
                "Dhan is not set up on this deployment yet. The Dhan API key "
                "and secret have to be added on the server before traders can "
                "connect.",
                status_code=503,
            )

        query = urlencode(
            {
                "consentAppId": self.api_key,
                "redirect_url": self.redirect_uri,
                "state": state,
            }
        )
        return f"{self.auth_base}/login/consentApp-login?{query}"

    async def exchange_code(self, token_id: str) -> DhanTokenSet:
        """Exchange DhanHQ tokenId from callback for a session access token."""
        if not self.is_configured:
            raise DhanError(
                "Dhan is not set up on this deployment yet, so the authorisation "
                "cannot be completed.",
                status_code=503,
            )

        headers = {
            "Accept": "application/json",
            "app_id": self.api_key,
            "app_secret": self.api_secret,
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as http:
                resp = await http.post(
                    f"{self.auth_base}/app/consumeApp-consent",
                    params={"tokenId": token_id},
                    headers=headers,
                )
        except httpx.HTTPError as exc:
            logger.exception("Dhan token exchange transport error: %s", exc)
            raise DhanError("Could not reach Dhan to complete login.") from exc

        if resp.status_code >= 400:
            raise DhanError(
                f"Dhan rejected the authorisation code ({resp.status_code}).",
                status_code=502,
                detail=resp.text[:300],
            )

        data: dict[str, Any] = resp.json() if resp.content else {}
        access_token = data.get("accessToken") or data.get("access_token")
        if not access_token:
            raise DhanError(
                "Dhan did not return an access token.",
                status_code=502,
                detail=str(data)[:300],
            )

        expires_at = datetime.now(timezone.utc) + timedelta(hours=24)
        raw_exp = data.get("expiryTime")
        if isinstance(raw_exp, str) and raw_exp.strip():
            try:
                parsed = datetime.fromisoformat(raw_exp.replace("Z", "+00:00"))
                if parsed.tzinfo is None:
                    parsed = parsed.replace(tzinfo=timezone.utc)
                expires_at = parsed
            except ValueError:
                pass

        return DhanTokenSet(
            access_token=str(access_token),
            refresh_token=None,
            expires_at=expires_at,
            scopes="profile,positions,trades",
            user_id=str(data.get("dhanClientId") or "") or None,
            user_name=str(data.get("dhanClientName") or "") or None,
        )

    async def refresh_access_token(self, refresh_token: str) -> DhanTokenSet:
        raise DhanError(
            "Your Dhan session has expired. Please reconnect your Dhan account.",
            status_code=401,
        )

    async def fetch_profile(self, access_token: str) -> DhanProfile:
        headers = {
            "Accept": "application/json",
            "access-token": access_token,
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as http:
                resp = await http.get(f"{self.api_base}/profile", headers=headers)
        except httpx.HTTPError as exc:
            logger.exception("Dhan profile fetch failed: %s", exc)
            raise DhanError("Could not reach Dhan to read your profile.") from exc

        if resp.status_code == 401:
            raise DhanError(
                "Your Dhan session has expired. Reconnect Dhan to continue.",
                status_code=401,
            )
        if resp.status_code >= 400:
            raise DhanError(
                f"Dhan profile request failed ({resp.status_code}).",
                status_code=502,
            )

        data = resp.json() if resp.content else {}
        client_id = str(data.get("dhanClientId") or "").strip()
        client_name = str(data.get("dhanClientName") or client_id or "Dhan Trader").strip()
        return DhanProfile(user_id=client_id, name=client_name)

    async def fetch_positions(self, access_token: str) -> list[dict[str, Any]]:
        headers = {
            "Accept": "application/json",
            "access-token": access_token,
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as http:
                resp = await http.get(f"{self.api_base}/positions", headers=headers)
        except httpx.HTTPError as exc:
            logger.exception("Dhan positions fetch failed: %s", exc)
            raise DhanError("Could not reach Dhan to read today's positions.") from exc

        if resp.status_code == 401:
            raise DhanError(
                "Your Dhan session has expired. Reconnect Dhan to fetch today's P&L.",
                status_code=401,
            )
        if resp.status_code >= 400:
            raise DhanError(
                f"Dhan positions request failed ({resp.status_code}).",
                status_code=502,
            )

        payload = resp.json() if resp.content else []
        return payload if isinstance(payload, list) else []

    async def fetch_trades(self, access_token: str) -> list[dict[str, Any]]:
        headers = {
            "Accept": "application/json",
            "access-token": access_token,
        }
        try:
            async with httpx.AsyncClient(timeout=15.0) as http:
                resp = await http.get(f"{self.api_base}/trades", headers=headers)
        except httpx.HTTPError:
            return []
        if resp.status_code >= 400:
            return []
        payload = resp.json() if resp.content else []
        return payload if isinstance(payload, list) else []

    async def fetch_pnl_snapshot(self, access_token: str) -> DhanSnapshot:
        """Read today's realised & unrealised P&L from DhanHQ v2 positions."""
        positions = await self.fetch_positions(access_token)
        raw_trades = await self.fetch_trades(access_token)

        realized = 0.0
        unrealized = 0.0
        trades: list[DhanTrade] = []
        now_utc = datetime.now(timezone.utc)
        wins = 0
        closed_positions = 0

        for pos in positions:
            if not isinstance(pos, dict):
                continue
            r_pnl = float(pos.get("realizedProfit") or 0.0)
            u_pnl = float(pos.get("unrealizedProfit") or 0.0)
            realized += r_pnl
            unrealized += u_pnl
            symbol = str(pos.get("tradingSymbol") or pos.get("customSymbol") or "TRADE")
            if r_pnl != 0:
                closed_positions += 1
                if r_pnl > 0:
                    wins += 1
                trades.append(DhanTrade(symbol=symbol, trade_date=now_utc, pnl=round(r_pnl, 2)))

        trade_count = len(raw_trades) if raw_trades else len(trades)
        win_rate = (
            round((wins / closed_positions) * 100, 1) if closed_positions > 0 else None
        )

        return DhanSnapshot(
            realized_pnl=round(realized, 2),
            unrealized_pnl=round(unrealized, 2),
            trade_count=trade_count,
            win_rate=win_rate,
            trades=trades,
        )
