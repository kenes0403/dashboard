"""undo 0028: no application tracks / custom resume, no habit quotas

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-24 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0029"
down_revision: str | None = "0028"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_table("habit_counts")
    op.drop_column("habits", "source")
    op.drop_column("habits", "target")
    op.drop_column("applications", "custom_resume")
    op.drop_column("applications", "track")


def downgrade() -> None:
    op.add_column(
        "applications",
        sa.Column("track", sa.String(length=20), server_default="devops", nullable=False),
    )
    op.add_column(
        "applications",
        sa.Column("custom_resume", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column("habits", sa.Column("target", sa.Integer(), server_default="1", nullable=False))
    op.add_column("habits", sa.Column("source", sa.String(length=40), nullable=True))
    op.create_table(
        "habit_counts",
        sa.Column("habit_id", sa.Integer(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["habit_id"], ["habits.id"], name=op.f("fk_habit_counts_habit_id_habits"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("habit_id", "date", name=op.f("pk_habit_counts")),
    )
