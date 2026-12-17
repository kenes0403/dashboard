from datetime import date, datetime, time
from typing import Any

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    Text,
    Time,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class AppSecret(Base):
    """Server-generated secrets (Fernet-encrypted with SECRET_KEY), e.g. the VAPID key."""

    __tablename__ = "app_secrets"

    name: Mapped[str] = mapped_column(String(50), primary_key=True)
    value_enc: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PushSubscription(Base):
    """One browser / installed PWA that receives Web Push."""

    __tablename__ = "push_subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(200))
    auth: Mapped[str] = mapped_column(String(100))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class PushPrefs(Base):
    """Which notifications the user wants, plus the pending focus-timer alarm."""

    __tablename__ = "push_prefs"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    prefs: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    # focus timer: the alarm fires only if this token still matches (pause/reset clears it)
    timer_token: Mapped[str | None] = mapped_column(String(40))
    timer_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    timer_job_id: Mapped[int | None] = mapped_column(Integer)


class PushSent(Base):
    """Dedupe log: a reminder with the same key is sent once."""

    __tablename__ = "push_sent"

    key: Mapped[str] = mapped_column(String(300), primary_key=True)
    sent_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Reminder(Base):
    """A push at a set local time: weekly on `days`, or once on `on_date` (e.g. "Time for bed")."""

    __tablename__ = "push_reminders"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(100))
    body: Mapped[str | None] = mapped_column(String(200))
    at: Mapped[time] = mapped_column(Time)
    days: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger))  # ISO weekdays; ignored if on_date
    on_date: Mapped[date | None] = mapped_column(Date)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
