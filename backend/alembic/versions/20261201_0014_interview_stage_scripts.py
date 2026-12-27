"""scripts: interview stages (hiring manager, technical, behavioral, final, offer)

Existing users get the new starter scripts once; "Questions to ask the hiring manager"
moves from the screening tab to the hiring manager tab.
Job radar, resume and application tables are left in place (data kept, no code uses them).

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-01
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NEW = ("hiring_manager", "technical", "behavioral", "final", "offer")


def upgrade() -> None:
    # The Scripts module was removed later (0032); a fresh database has no users here anyway.
    try:
        from app.modules.scripts.stages import STAGE_SCRIPTS
    except ImportError:
        STAGE_SCRIPTS = []

    conn = op.get_bind()
    conn.execute(
        sa.text(
            "UPDATE scripts SET category = 'hiring_manager' "
            "WHERE category = 'screening' AND title = 'Questions to ask the hiring manager'"
        )
    )
    users = conn.execute(
        sa.text("SELECT user_id, max(position) FROM scripts GROUP BY user_id")
    ).all()
    for user_id, top in users:
        for i, (cat, title, body) in enumerate(STAGE_SCRIPTS, start=(top or 0) + 1):
            conn.execute(
                sa.text(
                    "INSERT INTO scripts (user_id, category, title, body, position, "
                    "created_at, updated_at) VALUES (:u, :c, :t, :b, :p, now(), now())"
                ),
                dict(u=user_id, c=cat, t=title, b=body, p=i),
            )


def downgrade() -> None:
    op.execute(
        sa.text("DELETE FROM scripts WHERE category IN :cats").bindparams(
            sa.bindparam("cats", NEW, expanding=True)
        )
    )
