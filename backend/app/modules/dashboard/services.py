"""Pure helpers for the dashboard module (no DB access): streaks and card ordering."""

from collections.abc import Collection, Sequence
from datetime import date, timedelta

POSITION_STEP = 1024.0
MIN_GAP = 1e-6


def is_due(day: date, days_of_week: Collection[int]) -> bool:
    return day.isoweekday() in days_of_week


def _prev_due(day: date, days_of_week: Collection[int]) -> date:
    day -= timedelta(days=1)
    while not is_due(day, days_of_week):
        day -= timedelta(days=1)
    return day


def current_streak(checks: set[date], days_of_week: Collection[int], today: date) -> int:
    """Consecutive *scheduled* days that were checked, ending today.

    If today is due but not checked yet, the streak is still alive and is counted
    from the previous scheduled day (you have until midnight). Checks on
    non-scheduled days don't break or extend the streak.
    """
    if not days_of_week:
        return 0
    day = today
    if not is_due(day, days_of_week) or day not in checks:
        day = _prev_due(day, days_of_week)
    streak = 0
    while day in checks:
        streak += 1
        day = _prev_due(day, days_of_week)
    return streak


def best_streak(checks: set[date], days_of_week: Collection[int]) -> int:
    if not checks or not days_of_week:
        return 0
    best = run = 0
    prev: date | None = None
    for d in sorted(c for c in checks if is_due(c, days_of_week)):
        run = run + 1 if prev is not None and _prev_due(d, days_of_week) == prev else 1
        best = max(best, run)
        prev = d
    return best


def position_between(above: float | None, below: float | None) -> float | None:
    """Fractional index between two neighbours; None means the column must be renumbered."""
    if above is None and below is None:
        return POSITION_STEP
    if above is None:
        assert below is not None
        return below - POSITION_STEP
    if below is None:
        return above + POSITION_STEP
    if below - above < MIN_GAP:
        return None
    return (above + below) / 2


# ------------------------------------------------------------------ habit gamification

XP_CHECK = 10  # a scheduled check-in
XP_EXTRA = 5  # a check on a day the habit isn't scheduled
XP_STREAK_STEP = 2  # bonus per streak day, capped
STREAK_BONUS_CAP = 10
XP_PERFECT_DAY = 20  # every habit due that day was done

LEVEL_TITLES = [
    "Rookie",
    "Starter",
    "Consistent",
    "Committed",
    "Disciplined",
    "Focused",
    "Relentless",
    "Unstoppable",
    "Master",
    "Legend",
]


def level_floor(level: int) -> int:
    """Total XP needed to reach a level (1 → 0, 2 → 100, 3 → 300, 4 → 600, …)."""
    return 50 * (level - 1) * level


def level_of(xp: int) -> int:
    level = 1
    while level_floor(level + 1) <= xp:
        level += 1
    return level


def habit_xp(checks: set[date], days_of_week: Collection[int]) -> int:
    """XP from one habit's check-ins: base points plus a growing streak bonus."""
    xp = 0
    run = 0
    prev: date | None = None
    for d in sorted(checks):
        if not days_of_week or not is_due(d, days_of_week):
            xp += XP_EXTRA
            continue
        run = run + 1 if prev is not None and _prev_due(d, days_of_week) == prev else 1
        prev = d
        xp += XP_CHECK + XP_STREAK_STEP * min(run - 1, STREAK_BONUS_CAP)
    return xp


def perfect_days(
    habits: Sequence[tuple[set[date], Collection[int], date]], first: date, last: date
) -> list[date]:
    """Days in [first, last] on which every habit due (and already created) was checked.

    `habits` holds (checks, days_of_week, created_on) per active habit.
    """
    out: list[date] = []
    d = first
    while d <= last:
        due = [c for c, dow, born in habits if born <= d and is_due(d, dow)]
        if due and all(d in c for c in due):
            out.append(d)
        d += timedelta(days=1)
    return out


def run_ending(days: set[date], today: date) -> int:
    """Consecutive days in `days` ending today (or yesterday, if today isn't in yet)."""
    d = today if today in days else today - timedelta(days=1)
    n = 0
    while d in days:
        n += 1
        d -= timedelta(days=1)
    return n


def longest_run(days: set[date]) -> int:
    best = run = 0
    prev: date | None = None
    for d in sorted(days):
        run = run + 1 if prev is not None and d - prev == timedelta(days=1) else 1
        best = max(best, run)
        prev = d
    return best
