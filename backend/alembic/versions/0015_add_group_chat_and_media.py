"""add group chat, conversation_members, and media columns

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-02
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("conversations") as batch_op:
        batch_op.add_column(
            sa.Column("type", sa.String(16), server_default="dm", nullable=False)
        )
        batch_op.add_column(sa.Column("name", sa.String(80), nullable=True))
        batch_op.add_column(sa.Column("avatar_url", sa.Text(), nullable=True))
        batch_op.add_column(
            sa.Column("created_by", sa.Uuid(as_uuid=True), nullable=True)
        )
        batch_op.alter_column(
            "user1_id", existing_type=sa.Uuid(as_uuid=True), nullable=True
        )
        batch_op.alter_column(
            "user2_id", existing_type=sa.Uuid(as_uuid=True), nullable=True
        )
        batch_op.create_index("ix_conversations_type", ["type"])

    op.create_table(
        "conversation_members",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("conversation_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("role", sa.String(16), server_default="member", nullable=False),
        sa.Column("last_read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "joined_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["conversation_id"], ["conversations.conversation_id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.user_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("conversation_id", "user_id", name="uq_conv_member"),
    )
    op.create_index(
        "ix_conversation_members_conversation_id",
        "conversation_members",
        ["conversation_id"],
    )
    op.create_index(
        "ix_conversation_members_user_id", "conversation_members", ["user_id"]
    )

    with op.batch_alter_table("direct_messages") as batch_op:
        batch_op.alter_column(
            "recipient_id", existing_type=sa.Uuid(as_uuid=True), nullable=True
        )
        batch_op.add_column(
            sa.Column(
                "message_type", sa.String(16), server_default="text", nullable=False
            )
        )
        batch_op.add_column(sa.Column("media_url", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("thumbnail_url", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("duration_sec", sa.Integer(), nullable=True))
        batch_op.add_column(
            sa.Column("reply_to_id", sa.Uuid(as_uuid=True), nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("direct_messages") as batch_op:
        batch_op.drop_column("reply_to_id")
        batch_op.drop_column("duration_sec")
        batch_op.drop_column("thumbnail_url")
        batch_op.drop_column("media_url")
        batch_op.drop_column("message_type")
        batch_op.alter_column(
            "recipient_id", existing_type=sa.Uuid(as_uuid=True), nullable=False
        )

    op.drop_table("conversation_members")

    with op.batch_alter_table("conversations") as batch_op:
        batch_op.drop_index("ix_conversations_type")
        batch_op.alter_column(
            "user2_id", existing_type=sa.Uuid(as_uuid=True), nullable=False
        )
        batch_op.alter_column(
            "user1_id", existing_type=sa.Uuid(as_uuid=True), nullable=False
        )
        batch_op.drop_column("created_by")
        batch_op.drop_column("avatar_url")
        batch_op.drop_column("name")
        batch_op.drop_column("type")
