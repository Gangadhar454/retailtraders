"""add client_msg_id idempotency key on direct_messages

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-29 18:48:00.000000
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("direct_messages")}

    if "client_msg_id" not in cols:
        with op.batch_alter_table("direct_messages") as batch_op:
            batch_op.add_column(sa.Column("client_msg_id", sa.String(length=64), nullable=True))
            batch_op.create_index("ix_direct_messages_client_msg_id", ["client_msg_id"])
            batch_op.create_unique_constraint(
                "uq_dm_sender_client_msg_id", ["sender_id", "client_msg_id"]
            )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    cols = {c["name"] for c in insp.get_columns("direct_messages")}

    if "client_msg_id" in cols:
        with op.batch_alter_table("direct_messages") as batch_op:
            batch_op.drop_constraint("uq_dm_sender_client_msg_id", type_="unique")
            batch_op.drop_index("ix_direct_messages_client_msg_id")
            batch_op.drop_column("client_msg_id")
