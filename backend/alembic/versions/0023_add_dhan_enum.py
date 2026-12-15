"""add Dhan to broker and P&L source enums

Revision ID: 0023
Revises: 0022
Create Date: 2026-12-15
"""
from __future__ import annotations

from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TYPE broker_name_enum ADD VALUE IF NOT EXISTS 'DHAN'")
        op.execute("ALTER TYPE pnl_source_enum ADD VALUE IF NOT EXISTS 'DHAN'")
    elif bind.dialect.name == "mysql":
        op.execute(
            "ALTER TABLE linked_brokers MODIFY COLUMN broker_name "
            "ENUM('UPSTOX', 'ZERODHA', 'ANGEL_ONE', 'DHAN') NOT NULL"
        )
        op.execute(
            "ALTER TABLE pnl_records MODIFY COLUMN source "
            "ENUM('MANUAL', 'UPSTOX', 'ZERODHA', 'ANGEL_ONE', 'DHAN') NOT NULL"
        )
        op.execute(
            "ALTER TABLE broker_pnl_daily MODIFY COLUMN broker_name "
            "ENUM('UPSTOX', 'ZERODHA', 'ANGEL_ONE', 'DHAN') NOT NULL"
        )


def downgrade() -> None:
    pass
