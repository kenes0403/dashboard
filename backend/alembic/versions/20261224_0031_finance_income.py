"""finance: income entries (expenses.kind)

Revision ID: 0031
Revises: 0030
Create Date: 2026-12-24 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0031"
down_revision: str | None = "0030"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "expenses",
        sa.Column("kind", sa.String(length=10), server_default="expense", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("expenses", "kind")
