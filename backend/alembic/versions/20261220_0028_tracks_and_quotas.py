"""applications: two tracks + custom resume; habits: daily quotas

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-20 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0028"
down_revision: str | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# same rule as app.modules.applications.service.guess_track, frozen here
DEVOPS = r"devops|dev ops|\msre\M|site reliability|platform|cloud|kubernetes|infrastructure"
SUPPORT = (
    r"support|system administrator|systems administrator|sysadmin|help ?desk|service desk"
    r"|desktop|it specialist|it technician|technical specialist|\mnoc\M"
)


def upgrade() -> None:
    op.add_column(
        "applications",
        sa.Column("track", sa.String(length=20), server_default="devops", nullable=False),
    )
    op.add_column(
        "applications",
        sa.Column("custom_resume", sa.Boolean(), server_default="false", nullable=False),
    )
    op.execute(
        f"UPDATE applications SET track = 'support' "
        f"WHERE title ~* '{SUPPORT}' AND title !~* '{DEVOPS}'"
    )
    op.add_column("habits", sa.Column("target", sa.Integer(), server_default="1", nullable=False))
    op.add_column("habits", sa.Column("source", sa.String(length=40), nullable=True))
    op.create_table(
        "habit_counts",
        sa.Column("habit_id", sa.Integer(), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["habit_id"],
            ["habits.id"],
            name=op.f("fk_habit_counts_habit_id_habits"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("habit_id", "date", name=op.f("pk_habit_counts")),
    )


def downgrade() -> None:
    op.drop_table("habit_counts")
    op.drop_column("habits", "source")
    op.drop_column("habits", "target")
    op.drop_column("applications", "custom_resume")
    op.drop_column("applications", "track")
