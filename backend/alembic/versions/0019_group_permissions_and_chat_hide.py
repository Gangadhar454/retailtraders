"""add group posting permissions, announcement flag, and chat hide/delete timestamps

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-04
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "conversations",
        sa.Column("description", sa.String(length=280), nullable=True),
    )
    op.add_column(
        "conversations",
        sa.Column(
            "is_announcement",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "conversations",
        sa.Column(
            "post_permission",
            sa.String(length=24),
            nullable=False,
            server_default="everyone",
        ),
    )
    op.add_column(
        "conversations",
        sa.Column("user1_deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "conversations",
        sa.Column("user2_deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "conversation_members",
        sa.Column(
            "can_send",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "conversation_members",
        sa.Column("hidden_at", sa.DateTime(timezone=True), nullable=True),
    )

    # Lock down existing community announcement channels to admins-only by default
    op.execute(
        "UPDATE conversations "
        "SET is_announcement = TRUE, post_permission = 'admins' "
        "WHERE community_id IS NOT NULL AND name LIKE '%Announcements%'"
    )


def downgrade() -> None:
    op.drop_column("conversation_members", "hidden_at")
    op.drop_column("conversation_members", "can_send")
    op.drop_column("conversations", "user2_deleted_at")
    op.drop_column("conversations", "user1_deleted_at")
    op.drop_column("conversations", "post_permission")
    op.drop_column("conversations", "is_announcement")
    op.drop_column("conversations", "description")
