"""Job applications: what I applied to (imported from Jobright CSV or added by hand)."""

from datetime import date

from sqlalchemy import Boolean, Date, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin

STATUSES = ("applied", "interview", "offer", "rejected", "withdrawn")
# Statuses that deserve an interview card with AI prep
INTERVIEWING = ("interview", "offer")


class Application(TimestampMixin, Base):
    __tablename__ = "applications"
    __table_args__ = (UniqueConstraint("user_id", "key"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # Dedupe key: the posting URL, or company|title|date when there is none.
    # Re-importing the same export updates rows instead of duplicating them.
    key: Mapped[str] = mapped_column(String(1100))
    company: Mapped[str] = mapped_column(String(200))
    title: Mapped[str] = mapped_column(String(300))
    location: Mapped[str | None] = mapped_column(String(300))
    work_model: Mapped[str | None] = mapped_column(String(50))  # Remote / Hybrid / Onsite
    salary: Mapped[str | None] = mapped_column(String(100))
    url: Mapped[str | None] = mapped_column(String(1000))
    applied_on: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(20), default="applied")
    status_on: Mapped[date | None] = mapped_column(Date)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    job_closed: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(50), default="manual")  # jobright | manual
    # Raw status from the last import: a manual status change survives re-imports
    # until the source itself reports a different status.
    import_status: Mapped[str | None] = mapped_column(String(50))
    interview_id: Mapped[int | None] = mapped_column(
        ForeignKey("interview_processes.id", ondelete="SET NULL")
    )
