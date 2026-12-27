"""add historical tradebook legs, sync jobs, and per-broker trade_details

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-27
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    broker_daily_cols = {c["name"] for c in inspector.get_columns("broker_pnl_daily")}
    if "trade_details" not in broker_daily_cols:
        op.add_column(
            "broker_pnl_daily",
            sa.Column("trade_details", sa.JSON(), nullable=True),
        )

    broker_enum = sa.Enum(
        "UPSTOX",
        "ZERODHA",
        "ANGEL_ONE",
        "DHAN",
        name="broker_name_enum",
        create_type=False,
    )

    tables = set(inspector.get_table_names())
    if "broker_trade_legs" not in tables:
        op.create_table(
            "broker_trade_legs",
            sa.Column("leg_id", sa.Uuid(as_uuid=True), primary_key=True),
            sa.Column(
                "user_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("users.user_id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("broker_name", broker_enum, nullable=False),
            sa.Column("broker_account_id", sa.String(64), nullable=False, server_default=""),
            sa.Column("dedup_key", sa.String(64), nullable=False),
            sa.Column("exchange_trade_id", sa.String(128), nullable=True),
            sa.Column("security_id", sa.String(64), nullable=False),
            sa.Column("symbol", sa.String(64), nullable=False),
            sa.Column("exchange_segment", sa.String(32), nullable=False, server_default="NSE_EQ"),
            sa.Column("product_type", sa.String(32), nullable=False, server_default="CNC"),
            sa.Column("side", sa.String(8), nullable=False),
            sa.Column("quantity", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("price", sa.Double(), nullable=False, server_default="0"),
            sa.Column("sell_price", sa.Double(), nullable=True),
            sa.Column("traded_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("trade_date", sa.Date(), nullable=False),
            sa.Column("entry_date", sa.Date(), nullable=True),
            sa.Column("realized_pnl", sa.Double(), nullable=True),
            sa.Column("raw_payload", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint(
                "user_id",
                "broker_name",
                "broker_account_id",
                "dedup_key",
                name="uq_broker_trade_leg_dedup",
            ),
        )
        op.create_index("ix_broker_trade_legs_user_id", "broker_trade_legs", ["user_id"])
        op.create_index("ix_broker_trade_legs_traded_at", "broker_trade_legs", ["traded_at"])
        op.create_index("ix_broker_trade_legs_trade_date", "broker_trade_legs", ["trade_date"])
        op.create_index(
            "ix_trade_legs_user_broker_date",
            "broker_trade_legs",
            ["user_id", "broker_name", "trade_date"],
        )

    if "broker_sync_jobs" not in tables:
        op.create_table(
            "broker_sync_jobs",
            sa.Column("job_id", sa.Uuid(as_uuid=True), primary_key=True),
            sa.Column(
                "user_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("users.user_id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("broker_name", broker_enum, nullable=False),
            sa.Column("status", sa.String(24), nullable=False, server_default="QUEUED"),
            sa.Column("from_date", sa.Date(), nullable=False),
            sa.Column("to_date", sa.Date(), nullable=False),
            sa.Column("total_chunks", sa.Integer(), nullable=False, server_default="12"),
            sa.Column("completed_chunks", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("trades_fetched", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("days_synced", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("message", sa.String(280), nullable=True),
            sa.Column("error_detail", sa.String(500), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_broker_sync_jobs_user_id", "broker_sync_jobs", ["user_id"])
        op.create_index("ix_broker_sync_jobs_status", "broker_sync_jobs", ["status"])


def downgrade() -> None:
    op.drop_table("broker_sync_jobs")
    op.drop_table("broker_trade_legs")
    op.drop_column("broker_pnl_daily", "trade_details")
