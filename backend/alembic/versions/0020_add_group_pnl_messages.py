"""add pnl_record_id and pnl_snapshot to direct_messages

Revision ID: 0020
Revises: 0019
Create Date: 2026-12-04
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "direct_messages",
        sa.Column("pnl_record_id", sa.Uuid(as_uuid=True), nullable=True),
    )
    op.add_column(
        "direct_messages",
        sa.Column("pnl_snapshot", sa.Text(), nullable=True),
    )
    op.create_index(
        "ix_direct_messages_pnl_record_id",
        "direct_messages",
        ["pnl_record_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_direct_messages_pnl_record_id", table_name="direct_messages")
    op.drop_column("direct_messages", "pnl_snapshot")
    op.drop_column("direct_messages", "pnl_record_id")
