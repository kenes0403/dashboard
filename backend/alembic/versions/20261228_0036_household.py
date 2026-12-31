"""household members; who logged an expense

Revision ID: 0036
Revises: 0035
"""

import sqlalchemy as sa

from alembic import op

revision = "0036"
down_revision = "0035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "household_members",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "owner_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("email", sa.String(320), nullable=False, unique=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    )
    op.create_index("ix_household_members_owner_id", "household_members", ["owner_id"])
    op.add_column(
        "expenses",
        sa.Column(
            "added_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True
        ),
    )
    # everything logged so far was logged by the owner
    op.execute("UPDATE expenses SET added_by_id = user_id")


def downgrade() -> None:
    op.drop_column("expenses", "added_by_id")
    op.drop_index("ix_household_members_owner_id", table_name="household_members")
    op.drop_table("household_members")
