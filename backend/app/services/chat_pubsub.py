from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections import defaultdict

from fastapi import WebSocket

from app.core.config import settings

logger = logging.getLogger("netpnl.chat_ws")

_CONNECTIONS: dict[str, set[WebSocket]] = defaultdict(set)
_CHANNEL = "netpnl:chat:events"
_listener_task: asyncio.Task[None] | None = None
_pub_client = None


async def register_ws(user_id: uuid.UUID, ws: WebSocket) -> None:
    await ws.accept()
    _CONNECTIONS[str(user_id)].add(ws)
    ensure_redis_listener()


def unregister_ws(user_id: uuid.UUID, ws: WebSocket) -> bool:
    """Remove `ws` for `user_id`. Returns True if no connections remain for that user."""
    uid = str(user_id)
    conns = _CONNECTIONS.get(uid)
    if conns:
        conns.discard(ws)
        if not conns:
            _CONNECTIONS.pop(uid, None)
            return True
        return False
    return True


async def _deliver_local(target_user_ids: list[str], event: dict) -> None:
    payload = json.dumps(event, default=str)
    for uid in target_user_ids:
        conns = list(_CONNECTIONS.get(uid, ()))
        for ws in conns:
            try:
                await ws.send_text(payload)
            except Exception:
                unregister_ws(uuid.UUID(uid), ws)


async def publish_chat_event(target_user_ids: list[uuid.UUID], event: dict) -> None:
    """Broadcast a chat event (new_message / typing) via shared Redis Pub/Sub pool or local fallback."""
    global _pub_client
    targets = [str(u) for u in dict.fromkeys(target_user_ids)]
    if not targets:
        return

    envelope = {"targets": targets, "event": event}
    payload = json.dumps(envelope, default=str)
    try:
        import redis.asyncio as aioredis  # type: ignore[import-untyped]

        if _pub_client is None:
            _pub_client = aioredis.from_url(
                settings.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
            )
        await _pub_client.publish(_CHANNEL, payload)
        return
    except Exception:
        if _pub_client is not None:
            try:
                await _pub_client.aclose()
            except Exception:
                pass
            _pub_client = None

    await _deliver_local(targets, event)


async def _redis_listener_loop() -> None:
    while True:
        try:
            import redis.asyncio as aioredis  # type: ignore[import-untyped]

            client = aioredis.from_url(
                settings.redis_url,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=1.0,
            )
            pubsub = client.pubsub()
            await pubsub.subscribe(_CHANNEL)
            async for msg in pubsub.listen():
                if msg.get("type") != "message":
                    continue
                try:
                    data = json.loads(msg["data"])
                    await _deliver_local(data.get("targets", []), data.get("event", {}))
                except Exception:
                    logger.exception("Failed to process Redis chat event")
        except asyncio.CancelledError:
            raise
        except Exception:
            await asyncio.sleep(5)


def ensure_redis_listener() -> None:
    global _listener_task
    if _listener_task is None or _listener_task.done():
        try:
            loop = asyncio.get_running_loop()
            _listener_task = loop.create_task(_redis_listener_loop())
        except RuntimeError:
            pass
