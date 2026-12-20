from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.dashboard.models import MetricKind, TargetDirection

Color = str  # palette token used by the UI: blue, green, orange, ...


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------- Metrics ----------


class MetricIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    unit: str | None = Field(default=None, max_length=20)
    kind: MetricKind = MetricKind.number
    target: float | None = None
    target_direction: TargetDirection = TargetDirection.at_least
    color: Color = "blue"
    habit_id: int | None = None  # logging a value that meets the target checks this habit


class MetricPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    unit: str | None = None
    kind: MetricKind | None = None
    target: float | None = None
    target_direction: TargetDirection | None = None
    color: Color | None = None
    position: int | None = None
    archived: bool | None = None
    habit_id: int | None = None


class MetricOut(ORM):
    id: int
    name: str
    unit: str | None
    kind: MetricKind
    target: float | None
    target_direction: TargetDirection
    color: str
    position: int
    archived: bool
    habit_id: int | None


class EntryIn(BaseModel):
    value: float
    note: str | None = Field(default=None, max_length=500)


class EntryOut(ORM):
    metric_id: int
    date: date
    value: float
    note: str | None


class EntrySaved(EntryOut):
    # set when the metric drives a habit: whether that day's check is now on
    habit_checked: bool | None = None


# ---------- Habits ----------


def _check_days(v: list[int]) -> list[int]:
    days = sorted(set(v))
    if not days or any(d < 1 or d > 7 for d in days):
        raise ValueError("days_of_week: non-empty list of ISO weekdays 1..7")
    return days


# where a quota habit's daily count comes from (None: logged by hand); see dashboard/quota.py
HabitSource = Literal[
    "apps:all", "apps:custom", "apps:devops", "apps:devops:custom", "apps:support"
]


class HabitIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    color: Color = "green"
    days_of_week: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5, 6, 7])
    target: int = Field(default=1, ge=1, le=1000)  # a daily quota when above 1
    source: HabitSource | None = None

    _days = field_validator("days_of_week")(_check_days)


class HabitPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    color: Color | None = None
    days_of_week: list[int] | None = None
    position: int | None = None
    archived: bool | None = None
    target: int | None = Field(default=None, ge=1, le=1000)
    source: HabitSource | None = None  # send null to switch back to hand-logging

    @field_validator("days_of_week")
    @classmethod
    def _days(cls, v: list[int] | None) -> list[int] | None:
        return None if v is None else _check_days(v)


class HabitOut(ORM):
    id: int
    name: str
    color: str
    days_of_week: list[int]
    position: int
    archived: bool
    created_at: datetime
    target: int
    source: HabitSource | None
    # computed for the requested `today` (no defaults: always present in responses)
    due_today: bool
    done_today: bool
    count_today: int  # toward `target` (a plain habit: 1 when done)
    current_streak: int
    best_streak: int
    total_checks: int


class Badge(BaseModel):
    id: str
    name: str
    description: str
    icon: str  # lucide icon name the UI maps
    earned: bool
    progress: int
    goal: int


class ProgressDay(BaseModel):
    date: date
    due: int
    done: int


class HabitProgress(BaseModel):
    """Gamification summary for the habits page."""

    xp: int
    level: int
    title: str
    level_floor: int  # XP where this level started
    next_level: int  # XP needed for the next level
    xp_today: int
    due_today: int
    done_today: int
    perfect_today: bool
    perfect_streak: int  # consecutive perfect days
    best_perfect_streak: int
    perfect_days: int
    best_streak: int  # longest single-habit streak
    total_checks: int
    days: list[ProgressDay]  # last 14 days, oldest first
    badges: list[Badge]


class HabitCountIn(BaseModel):
    count: int = Field(ge=0, le=100_000)


class HabitCheckOut(ORM):
    habit_id: int
    date: date


# ---------- Kanban ----------


class TaskIn(BaseModel):
    column_id: int
    title: str = Field(min_length=1, max_length=300)
    description: str | None = None
    priority: int = Field(default=0, ge=0, le=3)
    due_date: date | None = None


class TaskPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    description: str | None = None
    priority: int | None = Field(default=None, ge=0, le=3)
    due_date: date | None = None


class TaskMove(BaseModel):
    column_id: int
    # neighbours in the target column after the move (None = start / end of column)
    after_task_id: int | None = None  # the card that will be directly ABOVE
    before_task_id: int | None = None  # the card that will be directly BELOW


class TaskOut(ORM):
    id: int
    column_id: int
    title: str
    description: str | None
    priority: int
    due_date: date | None
    position: float
    completed_at: datetime | None
    created_at: datetime


class ColumnIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    is_done: bool = False
    wip_limit: int | None = Field(default=None, ge=1)


class ColumnPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    is_done: bool | None = None
    wip_limit: int | None = Field(default=None, ge=1)
    position: float | None = None


class ColumnOut(ORM):
    id: int
    board_id: int
    name: str
    position: float
    is_done: bool
    wip_limit: int | None
    tasks: list[TaskOut]


class BoardIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    color: Color = Field(default="violet", max_length=20)


class BoardPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    color: Color | None = Field(default=None, max_length=20)
    position: int | None = None


class BoardOut(ORM):
    id: int
    name: str
    color: str
    position: int


class BoardSummary(BoardOut):
    """A project tile: the board with its task counts."""

    open_tasks: int
    done_tasks: int
    overdue_tasks: int


class BoardDetail(BoardOut):
    columns: list[ColumnOut]


# ---------- Today ----------


class TodayTask(TaskOut):
    board_id: int
    board_name: str
    board_color: str
    column_name: str
    overdue: bool


class TodayOut(BaseModel):
    date: date
    tasks: list[TodayTask]  # due today or overdue, every project
    doing: list[TodayTask]  # in a middle column (not the first, not done), every project
    habits_due: int
    habits_done: int
    quotas_due: int  # "must do": habits due today with a target above 1 or an auto count
    quotas_done: int
    metrics_total: int
    metrics_logged: int


# ---------- Quick to-dos ----------


class TodoIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)


class TodoPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    done: bool | None = None


class TodoOut(ORM):
    id: int
    title: str
    done: bool
    position: float
    created_at: datetime
    completed_at: datetime | None
