from __future__ import annotations

import logging
import time
import uuid
from datetime import datetime, timezone

from app.core.config import settings

logger = logging.getLogger("netpnl.presence")

_LAST_SEEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days

# In-memory fallback when Redis is not running locally
_MEM_ONLINE: dict[str, float] = {}
_MEM_LAST_SEEN: dict[str, datetime] = {}

_redis_client = None
_redis_retry_after = 0.0


async def _get_redis():
    global _redis_client, _redis_retry_after
    now = time.monotonic()
    if _redis_client is not None:
        return _redis_client
    if now < _redis_retry_after:
        return None
    try:
        import redis.asyncio as aioredis  # type: ignore[import-untyped]

        client = aioredis.from_url(
            settings.redis_url,
            encoding="utf-8",
            decode_responses=True,
            socket_connect_timeout=0.5,
            socket_timeout=0.5,
        )
        await client.ping()
        _redis_client = client
        logger.info("Connected to Redis presence cache at %s", settings.redis_url)
        return _redis_client
    except Exception:
        _redis_retry_after = now + 30.0
        return None


def _online_key(uid: uuid.UUID) -> str:
    return f"presence:online:{uid}"


def _last_seen_key(uid: uuid.UUID) -> str:
    return f"presence:last_seen:{uid}"


async def mark_online(user_id: uuid.UUID) -> None:
    """Mark `user_id` as online with a TTL and update their last_seen_at timestamp."""
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    uid_str = str(user_id)

    client = await _get_redis()
    if client is not None:
        try:
            pipe = client.pipeline()
            pipe.setex(_online_key(user_id), settings.presence_ttl_seconds, "1")
            pipe.setex(_last_seen_key(user_id), _LAST_SEEN_TTL_SECONDS, now_iso)
            await pipe.execute()
            return
        except Exception:
            global _redis_client, _redis_retry_after
            _redis_client = None
            _redis_retry_after = time.monotonic() + 30.0

    # Fallback to in-memory TTL store
    _MEM_ONLINE[uid_str] = time.monotonic() + settings.presence_ttl_seconds
    _MEM_LAST_SEEN[uid_str] = now_dt


async def mark_offline(user_id: uuid.UUID) -> None:
    """Immediately mark `user_id` offline and record last_seen_at = now."""
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    uid_str = str(user_id)

    client = await _get_redis()
    if client is not None:
        try:
            pipe = client.pipeline()
            pipe.delete(_online_key(user_id))
            pipe.setex(_last_seen_key(user_id), _LAST_SEEN_TTL_SECONDS, now_iso)
            await pipe.execute()
            return
        except Exception:
            global _redis_client, _redis_retry_after
            _redis_client = None
            _redis_retry_after = time.monotonic() + 30.0

    _MEM_ONLINE.pop(uid_str, None)
    _MEM_LAST_SEEN[uid_str] = now_dt


async def get_presence_batch(
    user_ids: list[uuid.UUID],
) -> dict[uuid.UUID, tuple[bool, datetime | None]]:
    """Return `{user_id: (is_online, last_seen_at)}` for a list of users in one batch."""
    if not user_ids:
        return {}

    unique_ids = list(dict.fromkeys(user_ids))
    client = await _get_redis()
    if client is not None:
        try:
            online_keys = [_online_key(uid) for uid in unique_ids]
            last_seen_keys = [_last_seen_key(uid) for uid in unique_ids]
            values = await client.mget(online_keys + last_seen_keys)
            n = len(unique_ids)
            result: dict[uuid.UUID, tuple[bool, datetime | None]] = {}
            for i, uid in enumerate(unique_ids):
                is_on = values[i] is not None
                raw_ts = values[n + i]
                ts: datetime | None = None
                if raw_ts:
                    try:
                        ts = datetime.fromisoformat(raw_ts)
                    except ValueError:
                        ts = None
                result[uid] = (is_on, ts)
            return result
        except Exception:
            global _redis_client, _redis_retry_after
            _redis_client = None
            _redis_retry_after = time.monotonic() + 30.0

    # In-memory fallback
    now_mono = time.monotonic()
    result = {}
    for uid in unique_ids:
        uid_str = str(uid)
        exp = _MEM_ONLINE.get(uid_str, 0.0)
        is_on = exp > now_mono
        result[uid] = (is_on, _MEM_LAST_SEEN.get(uid_str))
    return result


async def get_presence(user_id: uuid.UUID) -> tuple[bool, datetime | None]:
    batch = await get_presence_batch([user_id])
    return batch.get(user_id, (False, None))
