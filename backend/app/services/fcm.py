from __future__ import annotations

import asyncio
import logging
import os
import uuid
from pathlib import Path
from typing import Iterable

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models import DeviceToken

logger = logging.getLogger("netpnl.fcm")

_FIREBASE_APP = None
_FIREBASE_INIT_ATTEMPTED = False


def _resolve_credentials_path() -> str | None:
    candidates = [
        settings.firebase_credentials_file,
        os.environ.get("FIREBASE_CREDENTIALS_FILE", ""),
        "/app/firebase-service-account.json",
        str(Path(__file__).resolve().parents[2] / "firebase-service-account.json"),
    ]
    for c in candidates:
        if c and Path(c).is_file():
            return c
    return None


def _ensure_firebase_initialized() -> bool:
    global _FIREBASE_APP, _FIREBASE_INIT_ATTEMPTED
    if _FIREBASE_APP is not None:
        return True
    if _FIREBASE_INIT_ATTEMPTED:
        return False
    _FIREBASE_INIT_ATTEMPTED = True

    cred_path = _resolve_credentials_path()
    if not cred_path:
        logger.info("FCM disabled: no firebase-service-account.json found")
        return False

    try:
        import firebase_admin
        from firebase_admin import credentials

        if firebase_admin._apps:
            _FIREBASE_APP = firebase_admin.get_app()
        else:
            cred = credentials.Certificate(cred_path)
            _FIREBASE_APP = firebase_admin.initialize_app(cred)
        logger.info("FCM initialized using %s", cred_path)
        return True
    except Exception as exc:
        logger.warning("Failed to initialize Firebase Admin SDK: %s", exc)
        return False


def _send_sync(
    token_rows: list[tuple[str, str]],
    data_payload: dict[str, str],
) -> list[str]:
    """Send high-priority messages via FCM (Android native + Web Push) and return stale tokens."""
    from firebase_admin import messaging

    title = (
        data_payload.get("title")
        or data_payload.get("sender_name")
        or "Retail traders"
    )
    body = (
        data_payload.get("body")
        or data_payload.get("message")
        or "Tap to open Retail traders"
    )
    click_url = (
        "https://retailtraders.in/?tab=chats"
        if data_payload.get("type") == "chat_message"
        or data_payload.get("conversation_id")
        else "https://retailtraders.in/"
    )

    messages = []
    tokens = []
    for tok, platform in token_rows:
        tokens.append(tok)
        if platform == "web":
            messages.append(
                messaging.Message(
                    token=tok,
                    data=data_payload,
                    webpush=messaging.WebpushConfig(
                        headers={"Urgency": "high", "TTL": "86400"},
                        notification=messaging.WebpushNotification(
                            title=title,
                            body=body,
                            icon="https://retailtraders.in/icons/icon-192.png",
                            badge="https://retailtraders.in/icons/icon-192.png",
                        ),
                        fcm_options=messaging.WebpushFCMOptions(link=click_url),
                    ),
                )
            )
        else:
            messages.append(
                messaging.Message(
                    token=tok,
                    data=data_payload,
                    android=messaging.AndroidConfig(
                        priority="high",
                    ),
                )
            )
    response = messaging.send_each(messages)
    stale_tokens: list[str] = []
    for idx, resp in enumerate(response.responses):
        if not resp.success and resp.exception is not None:
            code = getattr(resp.exception, "code", "") or ""
            msg = str(resp.exception).lower()
            if (
                "UNREGISTERED" in code
                or "INVALID_ARGUMENT" in code
                or "not-found" in msg
                or "requested entity was not found" in msg
            ):
                stale_tokens.append(tokens[idx])
    return stale_tokens


async def send_fcm_data(
    db: AsyncSession,
    user_ids: Iterable[uuid.UUID],
    data_payload: dict[str, str],
) -> None:
    """Send high-priority FCM notifications to all registered Android and Web devices for user_ids."""
    ids = list(dict.fromkeys(user_ids))
    if not ids or not _ensure_firebase_initialized():
        return

    res = await db.execute(
        select(DeviceToken.fcm_token, DeviceToken.platform).where(
            DeviceToken.user_id.in_(ids)
        )
    )
    token_rows = [(row[0], (row[1] or "android").lower()) for row in res.all() if row[0]]
    if not token_rows:
        return

    safe_data = {str(k): str(v) for k, v in data_payload.items() if v is not None}
    try:
        stale = await asyncio.to_thread(_send_sync, token_rows, safe_data)
        if stale:
            await db.execute(
                delete(DeviceToken).where(DeviceToken.fcm_token.in_(stale))
            )
    except Exception as exc:
        logger.warning("FCM send_each failed: %s", exc)
