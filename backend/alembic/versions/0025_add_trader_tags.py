"""add trader_tag columns on users

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-29
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    user_cols = {c["name"] for c in inspector.get_columns("users")}

    if "trader_tag" not in user_cols:
        op.add_column("users", sa.Column("trader_tag", sa.String(32), nullable=True))
    if "trader_tag_updated_at" not in user_cols:
        op.add_column(
            "users",
            sa.Column("trader_tag_updated_at", sa.DateTime(timezone=True), nullable=True),
        )
    if "trader_tag_pending" not in user_cols:
        op.add_column(
            "users", sa.Column("trader_tag_pending", sa.String(32), nullable=True)
        )
    if "trader_tag_session_count" not in user_cols:
        op.add_column(
            "users",
            sa.Column(
                "trader_tag_session_count",
                sa.Integer(),
                nullable=False,
                server_default="0",
            ),
        )


def downgrade() -> None:
    op.drop_column("users", "trader_tag_session_count")
    op.drop_column("users", "trader_tag_pending")
    op.drop_column("users", "trader_tag_updated_at")
    op.drop_column("users", "trader_tag")
