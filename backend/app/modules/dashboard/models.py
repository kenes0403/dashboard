from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, TimestampMixin


class MetricKind(StrEnum):
    number = "number"  # weight, steps, focus hours...
    bool = "bool"  # "did X today" (value 1/0)
    duration = "duration"  # minutes (sleep, workout)


class TargetDirection(StrEnum):
    at_least = "at_least"  # e.g. sleep >= 8h
    at_most = "at_most"  # e.g. weight <= 75


class Metric(TimestampMixin, Base):
    __tablename__ = "metrics"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    unit: Mapped[str | None] = mapped_column(String(20))
    kind: Mapped[str] = mapped_column(String(20), default=MetricKind.number)
    target: Mapped[float | None] = mapped_column(Float)
    target_direction: Mapped[str] = mapped_column(String(20), default=TargetDirection.at_least)
    color: Mapped[str] = mapped_column(String(20), default="blue")
    position: Mapped[int] = mapped_column(Integer, default=0)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    # a metric can drive a habit: logging a value that meets the target checks the habit
    habit_id: Mapped[int | None] = mapped_column(
        ForeignKey("habits.id", ondelete="SET NULL"), index=True
    )

    entries: Mapped[list["MetricEntry"]] = relationship(
        back_populates="metric", cascade="all, delete-orphan", passive_deletes=True
    )


class MetricEntry(Base):
    __tablename__ = "metric_entries"
    __table_args__ = (UniqueConstraint("metric_id", "date"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    metric_id: Mapped[int] = mapped_column(ForeignKey("metrics.id", ondelete="CASCADE"))
    date: Mapped[date] = mapped_column(Date)
    value: Mapped[float] = mapped_column(Float)
    note: Mapped[str | None] = mapped_column(String(500))

    metric: Mapped[Metric] = relationship(back_populates="entries")


class Habit(TimestampMixin, Base):
    __tablename__ = "habits"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    color: Mapped[str] = mapped_column(String(20), default="green")
    # ISO weekdays the habit is due on: 1=Mon ... 7=Sun. All 7 = daily.
    days_of_week: Mapped[list[int]] = mapped_column(
        ARRAY(SmallInteger), default=lambda: [1, 2, 3, 4, 5, 6, 7]
    )
    position: Mapped[int] = mapped_column(Integer, default=0)
    archived: Mapped[bool] = mapped_column(Boolean, default=False)


class HabitCheck(Base):
    __tablename__ = "habit_checks"

    habit_id: Mapped[int] = mapped_column(
        ForeignKey("habits.id", ondelete="CASCADE"), primary_key=True
    )
    date: Mapped[date] = mapped_column(Date, primary_key=True)


class Board(TimestampMixin, Base):
    __tablename__ = "boards"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    color: Mapped[str] = mapped_column(String(20), default="violet")  # palette token
    position: Mapped[int] = mapped_column(Integer, default=0)

    columns: Mapped[list["BoardColumn"]] = relationship(
        back_populates="board",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="BoardColumn.position",
    )


class BoardColumn(Base):
    __tablename__ = "board_columns"

    id: Mapped[int] = mapped_column(primary_key=True)
    board_id: Mapped[int] = mapped_column(ForeignKey("boards.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    position: Mapped[float] = mapped_column(Float, default=0)
    is_done: Mapped[bool] = mapped_column(Boolean, default=False)  # tasks here count as done
    wip_limit: Mapped[int | None] = mapped_column(Integer)

    board: Mapped[Board] = relationship(back_populates="columns")
    tasks: Mapped[list["Task"]] = relationship(
        back_populates="column",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="Task.position",
    )


class Task(TimestampMixin, Base):
    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(primary_key=True)
    column_id: Mapped[int] = mapped_column(
        ForeignKey("board_columns.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(300))
    description: Mapped[str | None] = mapped_column(Text)
    priority: Mapped[int] = mapped_column(SmallInteger, default=0)  # 0 none .. 3 high
    due_date: Mapped[date | None] = mapped_column(Date, index=True)
    # Fractional ordering in a column: a move is one UPDATE (services.position_between)
    position: Mapped[float] = mapped_column(Float, default=0)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # the sprint it was planned into; done tasks stay with their sprint for history
    sprint_id: Mapped[int | None] = mapped_column(
        ForeignKey("sprints.id", ondelete="SET NULL"), index=True
    )

    column: Mapped[BoardColumn] = relationship(back_populates="tasks")


class SprintPrefs(Base):
    """Sprint settings: the weekday you plan the next sprint on (0 = Monday .. 6 = Sunday).
    The start weekday follows the current sprint's start date (sprints run back to back)."""

    __tablename__ = "sprint_prefs"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    planning_weekday: Mapped[int] = mapped_column(SmallInteger, default=6, server_default="6")


class Sprint(TimestampMixin, Base):
    """A two-week sprint across all projects. Created on demand, back to back; the next
    one can be created early, on planning day."""

    __tablename__ = "sprints"
    __table_args__ = (UniqueConstraint("user_id", "number"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    starts_on: Mapped[date] = mapped_column(Date)
    ends_on: Mapped[date] = mapped_column(Date)  # inclusive: starts_on + 13 days
    goal: Mapped[str | None] = mapped_column(Text)
    # filled when the sprint ends: what was done and what moved to the next one
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    done_count: Mapped[int | None] = mapped_column(Integer)
    carried_count: Mapped[int | None] = mapped_column(Integer)


class QuickTodo(Base):
    """A one-line to-do outside any project board (the To-do widget)."""

    __tablename__ = "quick_todos"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    done: Mapped[bool] = mapped_column(Boolean, default=False)
    position: Mapped[float] = mapped_column(Float, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
