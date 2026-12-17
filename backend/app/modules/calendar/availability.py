"""My availability: free time inside working hours, as text to paste to a recruiter.

Busy time = timed calendar events + weekly routines (e.g. school runs), each widened by the
buffer. All-day events do not block time (birthdays, holidays, "working from home").
"""

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.calendar.models import AvailabilityPrefs, CalendarEvent, Routine

router = APIRouter(prefix="/calendar", tags=["calendar"])

GRID = 30  # free slots start and end on the half hour
MAX_DAYS = 31
WEEKDAYS = [1, 2, 3, 4, 5]


def _zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as e:
        raise HTTPException(422, f"Unknown time zone: {name}") from e


def _days(v: list[int]) -> list[int]:
    if any(d < 1 or d > 7 for d in v):
        raise ValueError("weekdays are 1 (Mon) … 7 (Sun)")
    return sorted(set(v))


# ------------------------------------------------------------------ schemas


class PrefsIO(BaseModel):
    timezone: str = Field(default="America/Chicago", max_length=64)
    work_start: time = time(8, 0)
    work_end: time = time(17, 0)
    work_days: list[int] = Field(default_factory=lambda: list(WEEKDAYS), max_length=7)
    min_slot_min: int = Field(default=30, ge=15, le=240)
    buffer_min: int = Field(default=0, ge=0, le=60)

    _check_days = field_validator("work_days")(_days)

    @model_validator(mode="after")
    def _order(self) -> "PrefsIO":
        if self.work_end <= self.work_start:
            raise ValueError("work_end must be after work_start")
        _zone(self.timezone)
        return self


class RoutineIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    days: list[int] = Field(min_length=1, max_length=7)
    start_time: time
    end_time: time
    color: str = Field(default="orange", max_length=20)

    _check_days = field_validator("days")(_days)

    @model_validator(mode="after")
    def _order(self) -> "RoutineIn":
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class RoutineOut(RoutineIn):
    id: int


class Slot(BaseModel):
    start: datetime
    end: datetime


class DayFree(BaseModel):
    date: date
    slots: list[Slot]


class AvailabilityOut(BaseModel):
    timezone: str
    tz_label: str  # e.g. "CST"
    days: list[DayFree]
    text: str


# ------------------------------------------------------------------ computation


@dataclass
class Busy:
    start: datetime
    end: datetime


def _ceil(dt: datetime, step: int = GRID) -> datetime:
    m = dt.hour * 60 + dt.minute + (1 if dt.second or dt.microsecond else 0)
    up = -(-m // step) * step
    base = dt.replace(hour=0, minute=0, second=0, microsecond=0)
    return base + timedelta(minutes=up)


def _floor(dt: datetime, step: int = GRID) -> datetime:
    m = dt.hour * 60 + dt.minute
    base = dt.replace(hour=0, minute=0, second=0, microsecond=0)
    return base + timedelta(minutes=m // step * step)


def free_slots(
    day: date,
    prefs: PrefsIO,
    busy: list[Busy],
    now: datetime,
) -> list[Slot]:
    """Free intervals of one day inside working hours, on the half-hour grid."""
    tz = _zone(prefs.timezone)
    if day.isoweekday() not in prefs.work_days:
        return []
    lo = datetime.combine(day, prefs.work_start, tz)
    hi = datetime.combine(day, prefs.work_end, tz)
    lo = max(lo, _ceil(now.astimezone(tz)))
    pad = timedelta(minutes=prefs.buffer_min)
    blocks = sorted(
        (max(b.start - pad, lo), min(b.end + pad, hi))
        for b in busy
        if b.start - pad < hi and b.end + pad > lo
    )
    out: list[Slot] = []
    cur = lo
    for s, e in [*blocks, (hi, hi)]:
        a, b = _ceil(cur.astimezone(tz)), _floor(s.astimezone(tz))
        if (b - a) >= timedelta(minutes=prefs.min_slot_min):
            out.append(Slot(start=a, end=b))
        cur = max(cur, e)
    return out


def _clock(dt: datetime, meridiem: bool = True) -> str:
    h = dt.hour % 12 or 12
    s = f"{h}" if dt.minute == 0 else f"{h}:{dt.minute:02d}"
    return f"{s} {'AM' if dt.hour < 12 else 'PM'}" if meridiem else s


def fmt_slot(s: Slot) -> str:
    same = (s.start.hour < 12) == (s.end.hour < 12)
    return f"{_clock(s.start, not same)}–{_clock(s.end)}"


def as_text(days: list[DayFree], tz_label: str) -> str:
    lines = [f"Here is my availability (all times {tz_label}):"]
    rows = [d for d in days if d.slots]
    for d in rows:
        lines.append(f"• {d.date:%a, %b} {d.date.day}: " + ", ".join(fmt_slot(s) for s in d.slots))
    if not rows:
        lines.append("No open time in this range — happy to suggest other dates.")
    return "\n".join(lines)


async def _prefs(db: AsyncSession, user: User) -> PrefsIO:
    row = await db.get(AvailabilityPrefs, user.id)
    if row is None:
        return PrefsIO()
    return PrefsIO(
        timezone=row.timezone,
        work_start=row.work_start,
        work_end=row.work_end,
        work_days=list(row.work_days),
        min_slot_min=row.min_slot_min,
        buffer_min=row.buffer_min,
    )


async def compute(
    db: AsyncSession,
    user: User,
    start: date,
    end: date,
    tz_name: str | None = None,
    now: datetime | None = None,
) -> AvailabilityOut:
    """Free time from `start` to `end` (inclusive dates)."""
    if end < start:
        raise HTTPException(422, "end is before start")
    if (end - start).days >= MAX_DAYS:
        raise HTTPException(422, f"range is limited to {MAX_DAYS} days")
    prefs = await _prefs(db, user)
    if tz_name:
        prefs.timezone = tz_name
    tz = _zone(prefs.timezone)
    now = now or datetime.now(UTC)

    t0 = datetime.combine(start, time.min, tz)
    t1 = datetime.combine(end + timedelta(days=1), time.min, tz)
    events = await db.scalars(
        select(CalendarEvent).where(
            CalendarEvent.user_id == user.id,
            CalendarEvent.deleted.is_(False),
            CalendarEvent.all_day.is_(False),
            CalendarEvent.start_at < t1,
            CalendarEvent.end_at > t0,
        )
    )
    busy = [Busy(e.start_at, e.end_at) for e in events if e.start_at and e.end_at]
    routines = list(await db.scalars(select(Routine).where(Routine.user_id == user.id)))

    days: list[DayFree] = []
    d = start
    while d <= end:
        today_busy = busy + [
            Busy(datetime.combine(d, r.start_time, tz), datetime.combine(d, r.end_time, tz))
            for r in routines
            if d.isoweekday() in r.days
        ]
        days.append(DayFree(date=d, slots=free_slots(d, prefs, today_busy, now)))
        d += timedelta(days=1)
    label = datetime.combine(start, time(12), tz).tzname() or prefs.timezone
    return AvailabilityOut(
        timezone=prefs.timezone, tz_label=label, days=days, text=as_text(days, label)
    )


# ------------------------------------------------------------------ endpoints


@router.get("/availability", response_model=AvailabilityOut)
async def availability(
    start: date,
    end: date,
    tz: str | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> AvailabilityOut:
    """Free time inside working hours, minus events and routines, plus ready-to-paste text."""
    return await compute(db, user, start, end, tz)


@router.get("/availability/prefs", response_model=PrefsIO)
async def get_prefs(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> PrefsIO:
    return await _prefs(db, user)


@router.put("/availability/prefs", response_model=PrefsIO)
async def put_prefs(
    body: PrefsIO, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> PrefsIO:
    row = await db.get(AvailabilityPrefs, user.id)
    if row is None:
        row = AvailabilityPrefs(user_id=user.id)
        db.add(row)
    for k, v in body.model_dump().items():
        setattr(row, k, v)
    await db.commit()
    return body


def _routine_out(r: Routine) -> RoutineOut:
    return RoutineOut(
        id=r.id,
        title=r.title,
        days=list(r.days),
        start_time=r.start_time,
        end_time=r.end_time,
        color=r.color,
    )


async def _routine(db: AsyncSession, user: User, rid: int) -> Routine:
    r = await db.get(Routine, rid)
    if r is None or r.user_id != user.id:
        raise HTTPException(404, "Routine not found")
    return r


@router.get("/routines", response_model=list[RoutineOut])
async def list_routines(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[RoutineOut]:
    rows = await db.scalars(
        select(Routine).where(Routine.user_id == user.id).order_by(Routine.start_time, Routine.id)
    )
    return [_routine_out(r) for r in rows]


@router.post("/routines", response_model=RoutineOut, status_code=201)
async def create_routine(
    body: RoutineIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> RoutineOut:
    r = Routine(user_id=user.id, **body.model_dump())
    db.add(r)
    await db.commit()
    return _routine_out(r)


@router.put("/routines/{rid}", response_model=RoutineOut)
async def update_routine(
    rid: int,
    body: RoutineIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> RoutineOut:
    r = await _routine(db, user, rid)
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    await db.commit()
    return _routine_out(r)


@router.delete("/routines/{rid}", status_code=204)
async def delete_routine(
    rid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _routine(db, user, rid))
    await db.commit()
    return Response(status_code=204)
