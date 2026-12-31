"""PIN for switching accounts on a shared device

Revision ID: 0037
Revises: 0036
"""

import sqlalchemy as sa

from alembic import op

revision = "0037"
down_revision = "0036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("pin_hash", sa.String(200), nullable=True))
    op.add_column(
        "users", sa.Column("pin_failures", sa.Integer(), server_default="0", nullable=False)
    )
    op.add_column(
        "users", sa.Column("pin_locked_until", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("users", "pin_locked_until")
    op.drop_column("users", "pin_failures")
    op.drop_column("users", "pin_hash")
