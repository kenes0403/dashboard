from sqlalchemy import ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class PrepProgress(TimestampMixin, Base):
    """The user's mark and notes on one interview question (keyed by its stable id)."""

    __tablename__ = "prep_progress"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    question_id: Mapped[str] = mapped_column(String(200), primary_key=True)
    status: Mapped[str | None] = mapped_column(String(10))  # known | review
    notes: Mapped[str | None] = mapped_column(Text)  # your own story / answer
