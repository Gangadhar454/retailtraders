from __future__ import annotations

from collections.abc import AsyncGenerator

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings


class Base(DeclarativeBase):
    pass


engine = create_async_engine(
    settings.database_url,
    echo=settings.sql_echo,
    pool_pre_ping=True,
    **(
        {"pool_size": 10, "max_overflow": 15, "pool_recycle": 1800}
        if not settings.database_url.startswith("sqlite")
        else {}
    ),
)

if settings.database_url.startswith("sqlite"):

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_sqlite_foreign_keys(dbapi_connection, _connection_record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def init_models() -> None:
    """Create tables directly. Alembic owns migrations in production."""
    from app import models  # noqa: F401  (ensure metadata is populated)

    if not settings.auto_create_tables:
        return

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Self-healing for is_simulated columns across MySQL and SQLite
        try:
            if settings.database_url.startswith("sqlite"):
                await conn.execute(text("ALTER TABLE users ADD COLUMN is_simulated BOOLEAN DEFAULT 0"))
            else:
                await conn.execute(text("ALTER TABLE users ADD COLUMN is_simulated BOOLEAN DEFAULT FALSE"))
        except Exception:
            pass
        try:
            if settings.database_url.startswith("sqlite"):
                await conn.execute(text("ALTER TABLE users ADD COLUMN google_id VARCHAR(128)"))
            else:
                await conn.execute(text("ALTER TABLE users ADD COLUMN google_id VARCHAR(128) UNIQUE"))
        except Exception:
            pass
        try:
            await conn.execute(text("ALTER TABLE users ADD COLUMN avatar_url TEXT"))
        except Exception:
            pass
        try:
            if settings.database_url.startswith("sqlite"):
                await conn.execute(text("ALTER TABLE users ADD COLUMN is_manual_blocked BOOLEAN DEFAULT 0"))
            else:
                await conn.execute(text("ALTER TABLE users ADD COLUMN is_manual_blocked BOOLEAN DEFAULT FALSE"))
        except Exception:
            pass
        try:
            if settings.database_url.startswith("sqlite"):
                await conn.execute(text("ALTER TABLE linked_brokers ADD COLUMN is_simulated BOOLEAN DEFAULT 0"))
            else:
                await conn.execute(text("ALTER TABLE linked_brokers ADD COLUMN is_simulated BOOLEAN DEFAULT FALSE"))
        except Exception:
            pass
        try:
            if settings.database_url.startswith("sqlite"):
                await conn.execute(text("ALTER TABLE pnl_records ADD COLUMN is_simulated BOOLEAN DEFAULT 0"))
            else:
                await conn.execute(text("ALTER TABLE pnl_records ADD COLUMN is_simulated BOOLEAN DEFAULT FALSE"))
        except Exception:
            pass
        for col_sql in (
            "ALTER TABLE users ADD COLUMN trader_tag VARCHAR(32)",
            "ALTER TABLE users ADD COLUMN trader_tag_updated_at DATETIME",
            "ALTER TABLE users ADD COLUMN trader_tag_pending VARCHAR(32)",
            "ALTER TABLE users ADD COLUMN trader_tag_session_count INTEGER DEFAULT 0",
            "ALTER TABLE direct_messages ADD COLUMN client_msg_id VARCHAR(64)",
        ):
            try:
                await conn.execute(text(col_sql))
            except Exception:
                pass
