"""Daily quotas: habits that need N of something a day ("apply to 10 jobs").

A quota is counted either by hand (habit_counts) or automatically from the
applications tracker (`source`). Either way the habit's check for a day is on
exactly when the count reached the target, so streaks, XP and badges keep
working off habit_checks alone.
"""

from collections.abc import Iterable
from datetime import date

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.applications.models import Application
from app.modules.dashboard.models import Habit, HabitCheck, HabitCount

# source -> (track or None for any, only applications sent with a custom resume)
SOURCES: dict[str, tuple[str | None, bool]] = {
    "apps:all": (None, False),
    "apps:custom": (None, True),
    "apps:devops": ("devops", False),
    "apps:devops:custom": ("devops", True),
    "apps:support": ("support", False),
}


async def _app_counts(
    db: AsyncSession, user_id: int, source: str, days: Iterable[date] | None
) -> dict[date, int]:
    track, custom = SOURCES[source]
    q = (
        select(Application.applied_on, func.count())
        .where(Application.user_id == user_id, Application.applied_on.is_not(None))
        .group_by(Application.applied_on)
    )
    if track:
        q = q.where(Application.track == track)
    if custom:
        q = q.where(Application.custom_resume.is_(True))
    if days is not None:
        q = q.where(Application.applied_on.in_(list(days)))
    return {d: n for d, n in (await db.execute(q)).all() if d is not None}


async def counts_on(db: AsyncSession, habits: list[Habit], day: date) -> dict[int, int]:
    """Each habit's count for one day (a plain habit counts 1 when checked)."""
    ids = [h.id for h in habits]
    out = dict.fromkeys(ids, 0)
    if not ids:
        return out
    checked = set(
        await db.scalars(
            select(HabitCheck.habit_id).where(HabitCheck.habit_id.in_(ids), HabitCheck.date == day)
        )
    )
    rows = await db.execute(
        select(HabitCount.habit_id, HabitCount.count).where(
            HabitCount.habit_id.in_(ids), HabitCount.date == day
        )
    )
    logged = {hid: n for hid, n in rows.all()}
    by_source: dict[str, int] = {}
    for h in habits:
        if h.source in SOURCES:
            if h.source not in by_source:
                got = await _app_counts(db, h.user_id, h.source, [day])
                by_source[h.source] = got.get(day, 0)
            out[h.id] = by_source[h.source]
        elif h.id in logged:
            out[h.id] = logged[h.id]
        else:
            out[h.id] = h.target if h.id in checked else 0
    return out


async def _set_check(db: AsyncSession, habit_id: int, day: date, on: bool) -> None:
    if on:
        await db.execute(
            insert(HabitCheck).values(habit_id=habit_id, date=day).on_conflict_do_nothing()
        )
    else:
        await db.execute(
            delete(HabitCheck).where(HabitCheck.habit_id == habit_id, HabitCheck.date == day)
        )


async def sync_habit(db: AsyncSession, habit: Habit) -> None:
    """Recompute every check of a quota habit (after creating it or changing its rules)."""
    if habit.source in SOURCES:
        counts = await _app_counts(db, habit.user_id, habit.source, None)
        await db.execute(delete(HabitCheck).where(HabitCheck.habit_id == habit.id))
    else:
        rows = await db.execute(
            select(HabitCount.date, HabitCount.count).where(HabitCount.habit_id == habit.id)
        )
        counts = {d: n for d, n in rows.all()}
    for d, n in counts.items():
        await _set_check(db, habit.id, d, n >= habit.target)


async def sync_applications(db: AsyncSession, user_id: int, days: Iterable[date | None]) -> None:
    """Applications changed on these days: refresh the checks of habits counting them."""
    days = {d for d in days if d is not None}
    if not days:
        return
    habits = list(
        await db.scalars(
            select(Habit).where(Habit.user_id == user_id, Habit.source.in_(list(SOURCES)))
        )
    )
    for h in habits:
        assert h.source is not None
        counts = await _app_counts(db, user_id, h.source, days)
        for d in days:
            await _set_check(db, h.id, d, counts.get(d, 0) >= h.target)


async def log_count(db: AsyncSession, habit: Habit, day: date, count: int) -> None:
    """Hand-log how many were done on a day; the check follows the target."""
    if count > 0:
        stmt = insert(HabitCount).values(habit_id=habit.id, date=day, count=count)
        await db.execute(
            stmt.on_conflict_do_update(
                index_elements=[HabitCount.habit_id, HabitCount.date], set_={"count": count}
            )
        )
    else:
        await db.execute(
            delete(HabitCount).where(HabitCount.habit_id == habit.id, HabitCount.date == day)
        )
    await _set_check(db, habit.id, day, count >= habit.target)
