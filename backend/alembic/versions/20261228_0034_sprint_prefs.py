"""sprint_prefs: planning weekday

Revision ID: 0034
Revises: 0033
Create Date: 2026-12-28 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0034"
down_revision: str | None = "0033"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "sprint_prefs",
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("planning_weekday", sa.SmallInteger(), server_default="6", nullable=False),
    )


def downgrade() -> None:
    op.drop_table("sprint_prefs")
