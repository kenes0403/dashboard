"""projects: board color, quick to-dos, labels folded into descriptions

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-17 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0022"
down_revision: str | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "boards",
        sa.Column("color", sa.String(length=20), server_default="violet", nullable=False),
    )
    op.create_table(
        "quick_todos",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("done", sa.Boolean(), nullable=False),
        sa.Column("position", sa.Float(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["user_id"], ["users.id"], name=op.f("fk_quick_todos_user_id_users"), ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_quick_todos")),
    )
    op.create_index(op.f("ix_quick_todos_user_id"), "quick_todos", ["user_id"], unique=False)

    # Labels are replaced by projects (boards). Keep what was there as a line in the description.
    op.execute(
        """
        UPDATE tasks
        SET description = concat_ws(E'\\n\\n', nullif(description, ''),
                                    'Labels: ' || array_to_string(labels, ', '))
        WHERE cardinality(labels) > 0
        """
    )
    op.drop_column("tasks", "labels")


def downgrade() -> None:
    op.add_column(
        "tasks",
        sa.Column(
            "labels",
            postgresql.ARRAY(sa.String(length=40)),
            server_default="{}",
            nullable=False,
        ),
    )
    op.drop_index(op.f("ix_quick_todos_user_id"), table_name="quick_todos")
    op.drop_table("quick_todos")
    op.drop_column("boards", "color")
