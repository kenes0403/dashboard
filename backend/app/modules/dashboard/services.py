"""Pure helpers for the dashboard module (no DB access): streaks and card ordering."""

from collections.abc import Collection, Sequence
from dataclasses import dataclass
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


# ------------------------------------------------------------------ habit rating (Elo)
#
# Every day with habits due is a match. Do every habit due that day and you win: +25 Elo,
# plus a win-streak bonus. Miss some and you lose Elo in proportion to what you missed,
# down to -25 for a day with nothing done. Elo maps to levels 1-10.

SEASON_START = date(2026, 12, 28)  # the rating counts from here; older check-ins feed medals
ELO_START = 800
ELO_FLOOR = 100
ELO_WIN = 25
ELO_LOSS = 25  # for a day with nothing done; partial days lose less
WIN_STREAK_STEP = 2  # bonus per win in a row, capped
WIN_STREAK_CAP = 10

# lowest Elo of each level, 1..10
LEVEL_ELO = [0, 500, 700, 850, 1000, 1150, 1300, 1500, 1750, 2000]


def level_for(elo: int) -> int:
    return max(n for n, floor in enumerate(LEVEL_ELO, start=1) if elo >= floor)


@dataclass(frozen=True)
class Match:
    day: date
    due: int
    done: int
    delta: int
    elo: int  # after the match

    @property
    def win(self) -> bool:
        return self.done >= self.due


def match_delta(due: int, done: int, win_streak: int) -> int:
    """Elo change for a day; `win_streak` counts wins before this day."""
    if done >= due:
        return ELO_WIN + min(WIN_STREAK_STEP * win_streak, WIN_STREAK_CAP)
    return -round(ELO_LOSS * (1 - done / due))


def play(days: Sequence[tuple[date, int, int]]) -> list[Match]:
    """Run the season: (day, due, done) per day with something due, oldest first."""
    elo, streak, out = ELO_START, 0, []
    for d, due, done in days:
        if due <= 0:
            continue
        delta = match_delta(due, done, streak)
        new = max(ELO_FLOOR, elo + delta)
        out.append(Match(d, due, done, new - elo, new))
        elo = new
        streak = streak + 1 if done >= due else 0
    return out


def win_streaks(matches: Sequence[Match]) -> tuple[int, int]:
    """(current, best) wins in a row."""
    best = run = 0
    for m in matches:
        run = run + 1 if m.win else 0
        best = max(best, run)
    return run, best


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
