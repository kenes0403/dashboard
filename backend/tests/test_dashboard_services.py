from datetime import date, timedelta

from app.modules.dashboard.services import (
    POSITION_STEP,
    best_streak,
    current_streak,
    habit_xp,
    level_floor,
    level_of,
    longest_run,
    perfect_days,
    position_between,
    run_ending,
)

DAILY = [1, 2, 3, 4, 5, 6, 7]
WEEKDAYS = [1, 2, 3, 4, 5]
MON = date(2026, 11, 9)  # a Monday


def days(*offsets: int, base: date = MON) -> set[date]:
    return {base + timedelta(days=o) for o in offsets}


def test_streak_counts_today_when_checked():
    assert current_streak(days(-2, -1, 0), DAILY, MON) == 3


def test_streak_alive_until_end_of_day():
    # today not checked yet -> streak continues from yesterday
    assert current_streak(days(-2, -1), DAILY, MON) == 2


def test_streak_broken_by_missed_day():
    assert current_streak(days(-3, -1), DAILY, MON) == 1


def test_streak_skips_unscheduled_days():
    # Fri(-3) + Mon(0) on a weekdays habit are consecutive scheduled days
    assert current_streak(days(-3, 0), WEEKDAYS, MON) == 2


def test_streak_zero_without_checks():
    assert current_streak(set(), DAILY, MON) == 0


def test_best_streak():
    assert best_streak(days(-10, -9, -8, -5, -4), DAILY) == 3
    assert best_streak(days(-3, 0, 1), WEEKDAYS) == 3


def test_position_between():
    assert position_between(None, None) == POSITION_STEP
    assert position_between(1024, None) == 2048
    assert position_between(None, 1024) == 0
    assert position_between(1024, 2048) == 1536
    assert position_between(1.0, 1.0 + 1e-9) is None


# ---------- gamification ----------


def test_levels_grow_quadratically():
    assert [level_floor(n) for n in (1, 2, 3, 4)] == [0, 100, 300, 600]
    assert level_of(0) == 1
    assert level_of(99) == 1
    assert level_of(100) == 2
    assert level_of(650) == 4


def test_habit_xp_rewards_streaks():
    # three days in a row: 10, 12, 14
    assert habit_xp(days(0, 1, 2), DAILY) == 36
    # a gap resets the bonus
    assert habit_xp(days(0, 2), DAILY) == 20
    # a check on an unscheduled day (Saturday for weekdays) is worth a little
    assert habit_xp(days(5), WEEKDAYS) == 5


def test_perfect_days_need_every_due_habit():
    a = (days(0, 1, 2), DAILY, MON)
    b = (days(0, 2), DAILY, MON)
    assert perfect_days([a, b], MON, MON + timedelta(days=2)) == [MON, MON + timedelta(days=2)]
    # a habit created later does not count before it existed
    c = (days(2), DAILY, MON + timedelta(days=2))
    assert perfect_days([a, c], MON, MON + timedelta(days=2)) == sorted(days(0, 1, 2))
    assert perfect_days([], MON, MON) == []


def test_runs():
    assert run_ending(days(0, 1, 2), MON + timedelta(days=2)) == 3
    # today not done yet: the run up to yesterday still counts
    assert run_ending(days(0, 1), MON + timedelta(days=2)) == 2
    assert run_ending(days(0), MON + timedelta(days=2)) == 0
    assert longest_run(days(0, 1, 3, 4, 5)) == 3
    assert longest_run(set()) == 0
