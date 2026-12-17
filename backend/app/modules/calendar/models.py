from datetime import date, datetime, time

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    SmallInteger,
    String,
    Text,
    Time,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class CalendarEvent(TimestampMixin, Base):
    """An event in LifeOS's own calendar.

    LifeOS is the source of truth for what the app shows; Google is a sync peer.
    `google_calendar_id` NULL means the event lives only in LifeOS. Otherwise the worker
    pushes local edits (`dirty`) and deletions (`deleted`, kept as a tombstone until
    Google confirms) and pulls Google's changes for the calendars the user shows.
    """

    __tablename__ = "calendar_events"
    __table_args__ = (
        UniqueConstraint("user_id", "google_calendar_id", "google_event_id"),
        Index("ix_calendar_events_user_start_at", "user_id", "start_at"),
        Index("ix_calendar_events_user_start_date", "user_id", "start_date"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(String(1000))
    all_day: Mapped[bool] = mapped_column(Boolean, default=False)
    # timed events
    start_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    end_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # all-day events; end is exclusive like Google's
    start_date: Mapped[date | None] = mapped_column(Date)
    end_date: Mapped[date | None] = mapped_column(Date)
    color: Mapped[str | None] = mapped_column(String(20))  # palette token for LifeOS events

    google_calendar_id: Mapped[str | None] = mapped_column(String(300))
    google_event_id: Mapped[str | None] = mapped_column(String(300))
    html_link: Mapped[str | None] = mapped_column(String(1000))
    meet_url: Mapped[str | None] = mapped_column(String(1000))
    editable: Mapped[bool] = mapped_column(Boolean, default=True)  # False: read-only calendar
    dirty: Mapped[bool] = mapped_column(Boolean, default=False)  # local change not in Google yet
    deleted: Mapped[bool] = mapped_column(Boolean, default=False)  # tombstone, delete in Google


class AvailabilityPrefs(Base):
    """Working hours used for "my availability" and shaded on the calendar grid."""

    __tablename__ = "availability_prefs"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    timezone: Mapped[str] = mapped_column(String(64), default="America/Chicago")
    work_start: Mapped[time] = mapped_column(Time, default=time(8, 0))
    work_end: Mapped[time] = mapped_column(Time, default=time(17, 0))
    work_days: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger))  # ISO: 1 Mon … 7 Sun
    min_slot_min: Mapped[int] = mapped_column(SmallInteger, default=30)
    buffer_min: Mapped[int] = mapped_column(SmallInteger, default=0)


class Routine(Base):
    """A weekly recurring block, e.g. school drop-off on weekdays 7:30-8:30.

    Lives only in LifeOS (not synced to Google); drawn on the calendar and counted as busy.
    Times are wall-clock in the user's time zone.
    """

    __tablename__ = "calendar_routines"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    days: Mapped[list[int]] = mapped_column(ARRAY(SmallInteger))  # ISO weekdays
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)
    color: Mapped[str] = mapped_column(String(20), default="orange")
