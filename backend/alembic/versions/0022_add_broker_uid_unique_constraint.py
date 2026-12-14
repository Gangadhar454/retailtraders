"""add unique constraint on linked_brokers(broker_name, broker_user_id)

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-14
"""
from __future__ import annotations

import logging

import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None

logger = logging.getLogger("alembic.0022")


def upgrade() -> None:
    bind = op.get_bind()
    # Safety check: if legacy duplicate (broker_name, broker_user_id) rows exist,
    # log them and skip hard UNIQUE index so deployment never crashes.
    dup = bind.execute(
        sa.text(
            "SELECT broker_name, UPPER(TRIM(broker_user_id)) AS uid, COUNT(*) AS cnt "
            "FROM linked_brokers "
            "WHERE broker_user_id IS NOT NULL AND TRIM(broker_user_id) != '' "
            "GROUP BY broker_name, UPPER(TRIM(broker_user_id)) "
            "HAVING COUNT(*) > 1 LIMIT 5"
        )
    ).fetchall()
    if dup:
        logger.warning(
            "Skipping uq_linked_brokers_broker_uid because legacy duplicates exist: %s",
            dup,
        )
        return

    inspector = sa.inspect(bind)
    existing_uqs = {uc["name"] for uc in inspector.get_unique_constraints("linked_brokers")}
    existing_idxs = {ix["name"] for ix in inspector.get_indexes("linked_brokers")}
    if (
        "uq_linked_brokers_broker_uid" not in existing_uqs
        and "uq_linked_brokers_broker_uid" not in existing_idxs
    ):
        op.create_unique_constraint(
            "uq_linked_brokers_broker_uid",
            "linked_brokers",
            ["broker_name", "broker_user_id"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_uqs = {uc["name"] for uc in inspector.get_unique_constraints("linked_brokers")}
    if "uq_linked_brokers_broker_uid" in existing_uqs:
        op.drop_constraint(
            "uq_linked_brokers_broker_uid",
            "linked_brokers",
            type_="unique",
        )
