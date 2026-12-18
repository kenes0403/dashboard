"""Education: courses, books and other learning resources with their progress."""

from datetime import date

from sqlalchemy import Date, Float, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin

KINDS = ("course", "book", "video", "article", "docs", "lab", "other")
STATUSES = ("backlog", "in_progress", "done")
UNITS = ("%", "pages", "lessons", "chapters", "hours", "videos")


class LearningResource(TimestampMixin, Base):
    __tablename__ = "learning_resources"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    kind: Mapped[str] = mapped_column(String(20), default="course")
    category: Mapped[str | None] = mapped_column(String(60))  # Kubernetes, AWS, Python...
    platform: Mapped[str | None] = mapped_column(String(60))  # Udemy, KodeKloud, O'Reilly...
    author: Mapped[str | None] = mapped_column(String(200))
    url: Mapped[str | None] = mapped_column(String(1000))
    notes: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="backlog")
    position: Mapped[int] = mapped_column(Integer, default=0)
    # progress is `progress` of `total` in `unit`: 42 of 100 %, or page 120 of 320
    progress: Mapped[float] = mapped_column(Float, default=0)
    total: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str] = mapped_column(String(20), default="%")
    started_on: Mapped[date | None] = mapped_column(Date)
    finished_on: Mapped[date | None] = mapped_column(Date)


class LearningLog(Base):
    """How far a resource moved on a day: summed into pages read, days studied and so on."""

    __tablename__ = "learning_log"
    __table_args__ = (UniqueConstraint("resource_id", "day"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    resource_id: Mapped[int] = mapped_column(
        ForeignKey("learning_resources.id", ondelete="CASCADE"), index=True
    )
    day: Mapped[date] = mapped_column(Date)
    amount: Mapped[float] = mapped_column(Float, default=0)
