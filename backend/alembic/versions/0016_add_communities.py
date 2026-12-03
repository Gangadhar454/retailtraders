"""add communities and community_members tables

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-03
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "communities",
        sa.Column("community_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.String(280), nullable=True),
        sa.Column("created_by", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["created_by"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("community_id"),
    )
    op.create_index("ix_communities_name", "communities", ["name"])
    op.create_index("ix_communities_created_by", "communities", ["created_by"])
    op.create_index("ix_communities_created_at", "communities", ["created_at"])

    op.create_table(
        "community_members",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("community_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("role", sa.String(16), server_default="member", nullable=False),
        sa.Column(
            "joined_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["community_id"], ["communities.community_id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("community_id", "user_id", name="uq_community_member"),
    )
    op.create_index(
        "ix_community_members_community_id", "community_members", ["community_id"]
    )
    op.create_index("ix_community_members_user_id", "community_members", ["user_id"])

    with op.batch_alter_table("conversations") as batch_op:
        batch_op.add_column(
            sa.Column("community_id", sa.Uuid(as_uuid=True), nullable=True)
        )
        batch_op.create_index("ix_conversations_community_id", ["community_id"])


def downgrade() -> None:
    with op.batch_alter_table("conversations") as batch_op:
        batch_op.drop_index("ix_conversations_community_id")
        batch_op.drop_column("community_id")

    op.drop_table("community_members")
    op.drop_table("communities")
