from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    name: Mapped[str | None] = mapped_column(String(200))
    picture_url: Mapped[str | None] = mapped_column(String(1000))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # optional PIN asked when switching to this account on a shared device (scrypt, salted)
    pin_hash: Mapped[str | None] = mapped_column(String(200))
    pin_failures: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    pin_locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # sections this person hid from their menu (nav keys, e.g. "interviews")
    hidden_sections: Mapped[list[str]] = mapped_column(JSON, default=list, server_default="[]")
    # Phase 3: encrypted Google refresh token (Docs/Drive scopes) will be added here


class HouseholdMember(Base):
    """Someone the owner (ALLOWED_EMAIL) let in: a separate account of their own that
    shares Finance and sees the owner's calendar."""

    __tablename__ = "household_members"

    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
