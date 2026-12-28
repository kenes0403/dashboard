"""certifications: paths, certifications and their roadmap steps

Revision ID: 0035
Revises: 0034
Create Date: 2026-12-28 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0035"
down_revision: str | None = "0034"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

def _ts() -> list[sa.Column]:
    return [
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False
        ),
    ]


def upgrade() -> None:
    op.create_table(
        "cert_paths",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("color", sa.String(20), nullable=False, server_default="blue"),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        *_ts(),
    )
    op.create_index("ix_cert_paths_user_id", "cert_paths", ["user_id"])
    op.create_table(
        "certifications",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("path_id", sa.Integer(), sa.ForeignKey("cert_paths.id", ondelete="SET NULL")),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("code", sa.String(30)),
        sa.Column("issuer", sa.String(100)),
        sa.Column("color", sa.String(20), nullable=False, server_default="blue"),
        sa.Column("image_url", sa.String(1000)),
        sa.Column("status", sa.String(20), nullable=False, server_default="planned"),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("target_date", sa.Date()),
        sa.Column("passed_on", sa.Date()),
        sa.Column("expires_on", sa.Date()),
        sa.Column("valid_months", sa.Integer()),
        sa.Column("credential_id", sa.String(200)),
        sa.Column("credential_url", sa.String(1000)),
        sa.Column("notes", sa.Text()),
        *_ts(),
    )
    op.create_index("ix_certifications_user_id", "certifications", ["user_id"])
    op.create_index("ix_certifications_path_id", "certifications", ["path_id"])
    op.create_table(
        "cert_steps",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "cert_id",
            sa.Integer(),
            sa.ForeignKey("certifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False, server_default="other"),
        sa.Column("url", sa.String(1000)),
        sa.Column("done", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("done_on", sa.Date()),
        sa.Column("position", sa.Integer(), nullable=False, server_default="0"),
    )
    op.create_index("ix_cert_steps_cert_id", "cert_steps", ["cert_id"])


def downgrade() -> None:
    op.drop_table("cert_steps")
    op.drop_table("certifications")
    op.drop_table("cert_paths")
