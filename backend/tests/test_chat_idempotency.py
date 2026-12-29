from __future__ import annotations

import asyncio
import uuid

from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.core.database import AsyncSessionLocal, init_models
from app.core.security import create_access_token
from app.main import app
from app.models import DirectMessage, User


async def _run_test() -> None:
    await init_models()
    async with AsyncSessionLocal() as db:
        u1 = User(
            user_id=uuid.uuid4(),
            email=f"idem1_{uuid.uuid4().hex[:6]}@example.com",
            display_name="Idem One",
            username=f"idem1_{uuid.uuid4().hex[:6]}",
            avatar_seed="I1",
        )
        u2 = User(
            user_id=uuid.uuid4(),
            email=f"idem2_{uuid.uuid4().hex[:6]}@example.com",
            display_name="Idem Two",
            username=f"idem2_{uuid.uuid4().hex[:6]}",
            avatar_seed="I2",
        )
        db.add_all([u1, u2])
        await db.commit()

        token = create_access_token(str(u1.user_id), {"username": u1.username})
        client_msg_id = str(uuid.uuid4())

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            headers = {"Authorization": f"Bearer {token}"}
            payload = {"body": "hello idempotent", "client_msg_id": client_msg_id}
            r1 = await client.post(f"/api/v1/messages/with/{u2.username}", json=payload, headers=headers)
            r2 = await client.post(f"/api/v1/messages/with/{u2.username}", json=payload, headers=headers)

            assert r1.status_code == 200, r1.text
            assert r2.status_code == 200, r2.text
            d1 = r1.json()
            d2 = r2.json()
            assert d1["message_id"] == d2["message_id"]
            assert d1["client_msg_id"] == client_msg_id

        count = await db.scalar(
            select(func.count(DirectMessage.message_id)).where(
                DirectMessage.sender_id == u1.user_id,
                DirectMessage.client_msg_id == client_msg_id,
            )
        )
        assert count == 1, f"Expected 1 row, got {count}"

        await db.delete(u1)
        await db.delete(u2)
        await db.commit()


if __name__ == "__main__":
    asyncio.run(_run_test())
    print("CHAT IDEMPOTENCY TEST PASSED")
