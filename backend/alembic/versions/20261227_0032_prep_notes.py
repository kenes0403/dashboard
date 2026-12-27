"""prep: notes per question, mark optional

The Scripts section was removed from the app; its table is kept so nothing written
there is lost.

Revision ID: 0032
Revises: 0031
Create Date: 2026-12-27 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0032"
down_revision: str | None = "0031"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("prep_progress", sa.Column("notes", sa.Text(), nullable=True))
    op.alter_column("prep_progress", "status", existing_type=sa.String(10), nullable=True)


def downgrade() -> None:
    op.execute("DELETE FROM prep_progress WHERE status IS NULL")
    op.alter_column("prep_progress", "status", existing_type=sa.String(10), nullable=False)
    op.drop_column("prep_progress", "notes")
