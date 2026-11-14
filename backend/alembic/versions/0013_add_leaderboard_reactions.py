"""add leaderboard_reactions table for cumulative standing reactions

Revision ID: 0013
Revises: 0012
Create Date: 2026-11-14
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "leaderboard_reactions",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("reaction_type", sa.String(20), nullable=False),
        sa.Column("client_id", sa.String(64), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.user_id"],
            name="fk_leaderboard_reactions_user_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_leaderboard_reactions"),
        sa.UniqueConstraint(
            "user_id",
            "client_id",
            "reaction_type",
            name="uq_leaderboard_reaction_client",
        ),
    )
    op.create_index(
        "ix_leaderboard_reactions_user_id", "leaderboard_reactions", ["user_id"]
    )
    op.create_index(
        "ix_leaderboard_reactions_client_id", "leaderboard_reactions", ["client_id"]
    )
    op.create_index(
        "ix_leaderboard_reactions_reaction_type", "leaderboard_reactions", ["reaction_type"]
    )
    op.create_index(
        "ix_leaderboard_reactions_user_type",
        "leaderboard_reactions",
        ["user_id", "reaction_type"],
    )
    op.execute(sa.text("DELETE FROM post_reactions WHERE reaction_type NOT IN ('clap', 'healing')"))


def downgrade() -> None:
    op.drop_index("ix_leaderboard_reactions_user_type", table_name="leaderboard_reactions")
    op.drop_index("ix_leaderboard_reactions_reaction_type", table_name="leaderboard_reactions")
    op.drop_index("ix_leaderboard_reactions_client_id", table_name="leaderboard_reactions")
    op.drop_index("ix_leaderboard_reactions_user_id", table_name="leaderboard_reactions")
    op.drop_table("leaderboard_reactions")
