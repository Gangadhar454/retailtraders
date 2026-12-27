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
    trade_details: list[dict[str, object]] = field(default_factory=list)


class DhanClient:
    """Thin async wrapper over the DhanHQ v2 REST API.

    All calls are made server-side so broker tokens never reach the browser.
    """

    def __init__(
        self,
        api_key: str | None = None,
        api_secret: str | None = None,
        client_id: str | None = None,
    ):
        self.api_key = api_key or settings.dhan_api_key
        self.api_secret = api_secret or settings.dhan_api_secret
        self.client_id = client_id or settings.dhan_client_id
        self.redirect_uri = settings.dhan_redirect_uri
        self.api_base = settings.dhan_api_base.rstrip("/")
        self.auth_base = settings.dhan_auth_base.rstrip("/")

    @property
    def is_configured(self) -> bool:
        return bool(self.api_key and self.api_secret and self.client_id)

    def build_authorization_url(self, state: str, api_base: str | None = None) -> str:
        raise DhanError(
            "Use build_authorization_url_async for DhanHQ consent generation.",
            status_code=500,
        )

    async def build_authorization_url_async(
        self, state: str, api_base: str | None = None
    ) -> str:
        """Generate a one-time consentAppId via DhanHQ v2 and return the login URL."""
        if not self.is_configured:
            raise DhanError(
                "Dhan is not set up on this deployment yet. DHAN_API_KEY, "
                "DHAN_API_SECRET, and DHAN_CLIENT_ID must be added on the server.",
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
                    f"{self.auth_base}/app/generate-consent",
                    params={"client_id": self.client_id},
                    headers=headers,
                )
        except httpx.HTTPError as exc:
            logger.exception("Dhan generate-consent transport error: %s", exc)
            raise DhanError("Could not reach Dhan to start login.") from exc

        if resp.status_code >= 400:
            logger.warning(
                "Dhan generate-consent failed: status=%s body=%s",
                resp.status_code,
                resp.text[:300],
            )
            raise DhanError(
                f"Dhan rejected consent generation ({resp.status_code}). Check API key, secret, and client ID.",
                status_code=502,
                detail=resp.text[:300],
            )

        data: dict[str, Any] = resp.json() if resp.content else {}
        consent_app_id = data.get("consentAppId")
        if not consent_app_id:
            raise DhanError(
                "Dhan did not return a consentAppId.",
                status_code=502,
                detail=str(data)[:300],
            )

        return f"{self.auth_base}/login/consentApp-login?consentAppId={consent_app_id}"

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

    async def fetch_historical_trades_page(
        self,
        access_token: str,
        *,
        from_date_str: str,
        to_date_str: str,
        page_number: int = 0,
    ) -> list[dict[str, Any]]:
        """Fetch one page of DhanHQ v2 historical trades (YYYY-MM-DD, 0-indexed page)."""
        import asyncio

        headers = {
            "Accept": "application/json",
            "access-token": access_token,
        }
        url = f"{self.api_base}/trades/{from_date_str}/{to_date_str}/{page_number}"

        for attempt in range(4):
            try:
                async with httpx.AsyncClient(timeout=25.0) as http:
                    resp = await http.get(url, headers=headers)
            except httpx.HTTPError as exc:
                if attempt == 3:
                    raise DhanError(f"Could not reach Dhan: {exc}") from exc
                await asyncio.sleep(1.5 * (attempt + 1))
                continue

            if resp.status_code == 429:
                retry_after = float(resp.headers.get("Retry-After") or (2 ** attempt))
                await asyncio.sleep(min(retry_after, 10.0))
                continue
            if resp.status_code == 401:
                raise DhanError(
                    "Your Dhan session has expired. Reconnect Dhan to continue syncing.",
                    status_code=401,
                )
            if resp.status_code == 404:
                return []
            if resp.status_code >= 400:
                raise DhanError(
                    f"Dhan historical trades failed ({resp.status_code}).",
                    status_code=502,
                )

            payload = resp.json() if resp.content else []
            if isinstance(payload, dict):
                data = payload.get("data")
                return data if isinstance(data, list) else []
            return payload if isinstance(payload, list) else []

        raise DhanError("Dhan rate limit exceeded during historical sync.", status_code=429)

    async def fetch_snapshot(self, access_token: str) -> DhanSnapshot:
        return await self.fetch_pnl_snapshot(access_token)

    async def fetch_pnl_snapshot(self, access_token: str) -> DhanSnapshot:
        """Read today's realised & unrealised P&L from DhanHQ v2 positions."""
        positions = await self.fetch_positions(access_token)
        raw_trades = await self.fetch_trades(access_token)

        realized = 0.0
        unrealized = 0.0
        trades: list[DhanTrade] = []
        trade_details: list[dict[str, object]] = []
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
            qty = int(float(pos.get("buyQty") or pos.get("dayBuyQty") or 0))
            buy_p = round(float(pos.get("buyAvg") or 0.0), 2)
            sell_p = round(float(pos.get("sellAvg") or 0.0), 2)
            if r_pnl != 0:
                closed_positions += 1
                if r_pnl > 0:
                    wins += 1
                trades.append(DhanTrade(symbol=symbol, trade_date=now_utc, pnl=round(r_pnl, 2)))
                trade_details.append(
                    {
                        "symbol": symbol,
                        "qty": abs(qty),
                        "buy_price": buy_p,
                        "sell_price": sell_p,
                        "pnl": round(r_pnl, 2),
                    }
                )

        trade_details.sort(key=lambda d: abs(float(d["pnl"])), reverse=True)
        trade_details = trade_details[:25]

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
            trade_details=trade_details,
        )
