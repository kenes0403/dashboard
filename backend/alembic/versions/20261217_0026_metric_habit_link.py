"""dashboard: a metric can drive a habit

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-17 22:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0026"
down_revision: str | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("metrics", sa.Column("habit_id", sa.Integer(), nullable=True))
    op.create_index(op.f("ix_metrics_habit_id"), "metrics", ["habit_id"], unique=False)
    op.create_foreign_key(
        op.f("fk_metrics_habit_id_habits"),
        "metrics",
        "habits",
        ["habit_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("fk_metrics_habit_id_habits"), "metrics", type_="foreignkey")
    op.drop_index(op.f("ix_metrics_habit_id"), table_name="metrics")
    op.drop_column("metrics", "habit_id")
