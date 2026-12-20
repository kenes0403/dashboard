"""Dashboard API: metrics, habits, kanban boards and the "today" summary.

All endpoints are mounted under /dashboard and require the logged-in user (see main.py).
Dates are calendar days in the user's local time: the client passes `today`/dates explicitly.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.dashboard import quota, services
from app.modules.dashboard.models import (
    Board,
    BoardColumn,
    Habit,
    HabitCheck,
    Metric,
    MetricEntry,
    QuickTodo,
    Task,
)
from app.modules.dashboard.schemas import (
    Badge,
    BoardDetail,
    BoardIn,
    BoardOut,
    BoardPatch,
    BoardSummary,
    ColumnIn,
    ColumnOut,
    ColumnPatch,
    EntryIn,
    EntryOut,
    EntrySaved,
    HabitCheckOut,
    HabitCountIn,
    HabitIn,
    HabitOut,
    HabitPatch,
    HabitProgress,
    MetricIn,
    MetricOut,
    MetricPatch,
    ProgressDay,
    TaskIn,
    TaskMove,
    TaskOut,
    TaskPatch,
    TodayOut,
    TodayTask,
    TodoIn,
    TodoOut,
    TodoPatch,
)

router = APIRouter(prefix="/dashboard", tags=["dashboard"])

DEFAULT_COLUMNS = [("Backlog", False), ("To do", False), ("In progress", False), ("Done", True)]


def _today(today: date | None) -> date:
    return today or date.today()


async def _owned[M: (Metric, Habit, Board)](
    db: AsyncSession, model: type[M], obj_id: int, user: User
) -> M:
    obj = await db.get(model, obj_id)
    if obj is None or obj.user_id != user.id:
        raise HTTPException(404, f"{model.__name__} not found")
    return obj


async def _owned_column(db: AsyncSession, column_id: int, user: User) -> BoardColumn:
    col = await db.scalar(
        select(BoardColumn).join(Board).where(BoardColumn.id == column_id, Board.user_id == user.id)
    )
    if col is None:
        raise HTTPException(404, "Column not found")
    return col


async def _owned_task(db: AsyncSession, task_id: int, user: User) -> Task:
    task = await db.scalar(
        select(Task)
        .join(BoardColumn)
        .join(Board)
        .where(Task.id == task_id, Board.user_id == user.id)
    )
    if task is None:
        raise HTTPException(404, "Task not found")
    return task


def _apply(obj: Any, patch: Any) -> None:
    for k, v in patch.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)


# =============================== Metrics ===============================


@router.get("/metrics", response_model=list[MetricOut])
async def list_metrics(
    include_archived: bool = False,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[Metric]:
    q = select(Metric).where(Metric.user_id == user.id).order_by(Metric.position, Metric.id)
    if not include_archived:
        q = q.where(Metric.archived.is_(False))
    return list(await db.scalars(q))


@router.post("/metrics", response_model=MetricOut, status_code=201)
async def create_metric(
    body: MetricIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Metric:
    if body.habit_id is not None:
        await _owned(db, Habit, body.habit_id, user)
    pos = await db.scalar(
        select(func.coalesce(func.max(Metric.position), -1) + 1).where(Metric.user_id == user.id)
    )
    metric = Metric(user_id=user.id, position=pos, **body.model_dump())
    db.add(metric)
    await db.commit()
    return metric


@router.patch("/metrics/{metric_id}", response_model=MetricOut)
async def update_metric(
    metric_id: int,
    body: MetricPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Metric:
    metric = await _owned(db, Metric, metric_id, user)
    if body.habit_id is not None:
        await _owned(db, Habit, body.habit_id, user)
    _apply(metric, body)
    await db.commit()
    return metric


@router.delete("/metrics/{metric_id}", status_code=204)
async def delete_metric(
    metric_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned(db, Metric, metric_id, user))
    await db.commit()
    return Response(status_code=204)


@router.get("/metrics/entries", response_model=list[EntryOut])
async def list_entries(
    start: date,
    end: date,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[MetricEntry]:
    q = (
        select(MetricEntry)
        .join(Metric)
        .where(Metric.user_id == user.id, MetricEntry.date.between(start, end))
        .order_by(MetricEntry.date)
    )
    return list(await db.scalars(q))


def meets_target(metric: Metric, value: float) -> bool:
    """Does a logged value count as "done" for the habit the metric drives?"""
    if metric.target is None:
        return value > 0
    if metric.target_direction == "at_most":
        return value <= metric.target
    return value >= metric.target


async def _sync_habit(
    db: AsyncSession, metric: Metric, day: date, value: float | None
) -> bool | None:
    """Check or uncheck the linked habit for that day; None when the metric drives none."""
    if metric.habit_id is None:
        return None
    done = value is not None and meets_target(metric, value)
    if done:
        await db.execute(
            insert(HabitCheck).values(habit_id=metric.habit_id, date=day).on_conflict_do_nothing()
        )
    else:
        await db.execute(
            delete(HabitCheck).where(HabitCheck.habit_id == metric.habit_id, HabitCheck.date == day)
        )
    return done


@router.put("/metrics/{metric_id}/entries/{day}", response_model=EntrySaved)
async def upsert_entry(
    metric_id: int,
    day: date,
    body: EntryIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> EntrySaved:
    metric = await _owned(db, Metric, metric_id, user)
    stmt = (
        insert(MetricEntry)
        .values(metric_id=metric_id, date=day, value=body.value, note=body.note)
        .on_conflict_do_update(
            index_elements=["metric_id", "date"],
            set_={"value": body.value, "note": body.note},
        )
        .returning(MetricEntry)
    )
    entry = (await db.scalars(stmt)).one()
    checked = await _sync_habit(db, metric, day, body.value)
    await db.commit()
    out = EntrySaved.model_validate(entry)
    out.habit_checked = checked
    return out


@router.delete("/metrics/{metric_id}/entries/{day}", status_code=204)
async def delete_entry(
    metric_id: int,
    day: date,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Response:
    metric = await _owned(db, Metric, metric_id, user)
    await db.execute(
        delete(MetricEntry).where(MetricEntry.metric_id == metric_id, MetricEntry.date == day)
    )
    await _sync_habit(db, metric, day, None)
    await db.commit()
    return Response(status_code=204)


# =============================== Habits ===============================


def is_quota(habit: Habit) -> bool:
    """A "must do": needs several a day, or is counted from the applications tracker."""
    return habit.target > 1 or habit.source is not None


def _habit_out(habit: Habit, checks: set[date], today: date, count: int) -> HabitOut:
    return HabitOut(
        id=habit.id,
        name=habit.name,
        color=habit.color,
        days_of_week=habit.days_of_week,
        position=habit.position,
        archived=habit.archived,
        created_at=habit.created_at,
        target=habit.target,
        source=habit.source,  # type: ignore[arg-type]
        due_today=services.is_due(today, habit.days_of_week),
        done_today=today in checks,
        count_today=count,
        current_streak=services.current_streak(checks, habit.days_of_week, today),
        best_streak=services.best_streak(checks, habit.days_of_week),
        total_checks=len(checks),
    )


async def _habits_out(db: AsyncSession, habits: list[Habit], today: date) -> list[HabitOut]:
    checks = await _checks_by_habit(db, [h.id for h in habits])
    counts = await quota.counts_on(db, habits, today)
    return [_habit_out(h, checks[h.id], today, counts[h.id]) for h in habits]


async def _checks_by_habit(db: AsyncSession, habit_ids: list[int]) -> dict[int, set[date]]:
    result: dict[int, set[date]] = {h: set() for h in habit_ids}
    if habit_ids:
        rows = await db.execute(
            select(HabitCheck.habit_id, HabitCheck.date).where(HabitCheck.habit_id.in_(habit_ids))
        )
        for hid, d in rows:
            result[hid].add(d)
    return result


@router.get("/habits", response_model=list[HabitOut])
async def list_habits(
    today: date | None = None,
    include_archived: bool = False,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[HabitOut]:
    q = select(Habit).where(Habit.user_id == user.id).order_by(Habit.position, Habit.id)
    if not include_archived:
        q = q.where(Habit.archived.is_(False))
    return await _habits_out(db, list(await db.scalars(q)), _today(today))


@router.post("/habits", response_model=HabitOut, status_code=201)
async def create_habit(
    body: HabitIn,
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> HabitOut:
    pos = await db.scalar(
        select(func.coalesce(func.max(Habit.position), -1) + 1).where(Habit.user_id == user.id)
    )
    habit = Habit(user_id=user.id, position=pos, **body.model_dump())
    db.add(habit)
    await db.flush()
    if habit.source:  # applications already sent count from day one
        await quota.sync_habit(db, habit)
    await db.commit()
    return (await _habits_out(db, [habit], _today(today)))[0]


@router.patch("/habits/{habit_id}", response_model=HabitOut)
async def update_habit(
    habit_id: int,
    body: HabitPatch,
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> HabitOut:
    habit = await _owned(db, Habit, habit_id, user)
    rules = (habit.target, habit.source)
    _apply(habit, body)
    if (habit.target, habit.source) != rules:
        await quota.sync_habit(db, habit)
    await db.commit()
    return (await _habits_out(db, [habit], _today(today)))[0]


@router.delete("/habits/{habit_id}", status_code=204)
async def delete_habit(
    habit_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned(db, Habit, habit_id, user))
    await db.commit()
    return Response(status_code=204)


BADGES = [
    # (id, name, description, icon, stat, goal)
    ("streak_3", "Warm-up", "A 3-day streak on any habit", "flame", "best_streak", 3),
    ("streak_7", "On fire", "A 7-day streak", "flame", "best_streak", 7),
    ("streak_30", "Iron will", "A 30-day streak", "shield", "best_streak", 30),
    ("streak_100", "Centurion", "A 100-day streak", "crown", "best_streak", 100),
    ("perfect_1", "Perfect day", "Every habit due today, done", "star", "perfect_days", 1),
    ("perfect_7", "Perfect week", "7 perfect days in a row", "sparkles", "best_perfect", 7),
    ("checks_50", "Fifty", "50 check-ins", "check", "total_checks", 50),
    ("checks_250", "Habit machine", "250 check-ins", "zap", "total_checks", 250),
    ("level_5", "Disciplined", "Reach level 5", "trophy", "level", 5),
]


@router.get("/habits/progress", response_model=HabitProgress)
async def habit_progress(
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> HabitProgress:
    """XP, level, perfect days and badges, computed from all check-ins."""
    day = _today(today)
    habits = list(
        await db.scalars(select(Habit).where(Habit.user_id == user.id, Habit.archived.is_(False)))
    )
    checks = await _checks_by_habit(db, [h.id for h in habits])
    past = {h.id: {d for d in checks[h.id] if d <= day} for h in habits}

    def born(h: Habit) -> date:
        first = min(past[h.id], default=day)
        return min(h.created_at.date(), first)

    rows = [(past[h.id], h.days_of_week, born(h)) for h in habits]
    start = min((b for _, _, b in rows), default=day)
    perfect = set(services.perfect_days(rows, start, day))

    def total_xp(upto: date) -> int:
        xp = sum(
            services.habit_xp({d for d in past[h.id] if d <= upto}, h.days_of_week) for h in habits
        )
        return xp + services.XP_PERFECT_DAY * len([d for d in perfect if d <= upto])

    xp = total_xp(day)
    xp_today = xp - total_xp(day - timedelta(days=1))
    level = services.level_of(xp)
    due_today = [h for h in habits if services.is_due(day, h.days_of_week)]
    done_today = [h for h in due_today if day in past[h.id]]
    best_streak = max((services.best_streak(past[h.id], h.days_of_week) for h in habits), default=0)
    total_checks = sum(len(c) for c in past.values())

    stats = {
        "best_streak": best_streak,
        "perfect_days": len(perfect),
        "best_perfect": services.longest_run(perfect),
        "total_checks": total_checks,
        "level": level,
    }
    days = []
    for i in range(13, -1, -1):
        d = day - timedelta(days=i)
        due = [c for c, dow, b in rows if b <= d and services.is_due(d, dow)]
        days.append(ProgressDay(date=d, due=len(due), done=sum(d in c for c in due)))
    return HabitProgress(
        xp=xp,
        level=level,
        title=services.LEVEL_TITLES[min(level, len(services.LEVEL_TITLES)) - 1],
        level_floor=services.level_floor(level),
        next_level=services.level_floor(level + 1),
        xp_today=xp_today,
        due_today=len(due_today),
        done_today=len(done_today),
        perfect_today=day in perfect,
        perfect_streak=services.run_ending(perfect, day),
        best_perfect_streak=stats["best_perfect"],
        perfect_days=len(perfect),
        best_streak=best_streak,
        total_checks=total_checks,
        days=days,
        badges=[
            Badge(
                id=bid,
                name=name,
                description=desc,
                icon=icon,
                earned=stats[stat] >= goal,
                progress=min(stats[stat], goal),
                goal=goal,
            )
            for bid, name, desc, icon, stat, goal in BADGES
        ],
    )


@router.get("/habits/checks", response_model=list[HabitCheckOut])
async def list_checks(
    start: date,
    end: date,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[HabitCheck]:
    q = (
        select(HabitCheck)
        .join(Habit)
        .where(Habit.user_id == user.id, HabitCheck.date.between(start, end))
        .order_by(HabitCheck.date)
    )
    return list(await db.scalars(q))


@router.put("/habits/{habit_id}/checks/{day}", status_code=204)
async def check_habit(
    habit_id: int,
    day: date,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Response:
    habit = _hand_logged(await _owned(db, Habit, habit_id, user))
    if habit.target > 1:  # ticking a quota off means "did them all"
        await quota.log_count(db, habit, day, habit.target)
    else:
        await db.execute(
            insert(HabitCheck).values(habit_id=habit_id, date=day).on_conflict_do_nothing()
        )
    await db.commit()
    return Response(status_code=204)


@router.delete("/habits/{habit_id}/checks/{day}", status_code=204)
async def uncheck_habit(
    habit_id: int,
    day: date,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Response:
    habit = _hand_logged(await _owned(db, Habit, habit_id, user))
    await quota.log_count(db, habit, day, 0)
    await db.commit()
    return Response(status_code=204)


def _hand_logged(habit: Habit) -> Habit:
    if habit.source is not None:
        raise HTTPException(409, "This habit is counted from Applications automatically")
    return habit


@router.put("/habits/{habit_id}/count/{day}", status_code=204)
async def set_habit_count(
    habit_id: int,
    day: date,
    body: HabitCountIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Response:
    """Log how many of a quota were done that day; the habit is done once it hits the target."""
    habit = _hand_logged(await _owned(db, Habit, habit_id, user))
    await quota.log_count(db, habit, day, body.count)
    await db.commit()
    return Response(status_code=204)


# =============================== Kanban ===============================


async def _create_board(db: AsyncSession, user: User, name: str, color: str = "violet") -> Board:
    pos = await db.scalar(
        select(func.coalesce(func.max(Board.position), -1) + 1).where(Board.user_id == user.id)
    )
    board = Board(user_id=user.id, name=name, color=color, position=pos)
    board.columns = [
        BoardColumn(name=n, is_done=done, position=(i + 1) * services.POSITION_STEP)
        for i, (n, done) in enumerate(DEFAULT_COLUMNS)
    ]
    db.add(board)
    await db.flush()
    return board


@router.get("/boards", response_model=list[BoardSummary])
async def list_boards(
    today: date | None = Query(default=None, description="Client's local date"),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[BoardSummary]:
    """Projects with their task counts (open / done / overdue)."""
    q = select(Board).where(Board.user_id == user.id).order_by(Board.position, Board.id)
    boards = list(await db.scalars(q))
    if not boards:  # first visit: give the user a ready-to-use board
        boards = [await _create_board(db, user, "Tasks")]
        await db.commit()
    day = _today(today)
    done_col = BoardColumn.is_done.is_(True)
    open_col = BoardColumn.is_done.is_(False)
    rows = await db.execute(
        select(
            BoardColumn.board_id,
            func.count().filter(open_col),
            func.count().filter(done_col),
            func.count().filter(open_col, Task.due_date < day),
        )
        .select_from(Task)
        .join(BoardColumn)
        .where(BoardColumn.board_id.in_([b.id for b in boards]))
        .group_by(BoardColumn.board_id)
    )
    counts = {bid: (o, d, od) for bid, o, d, od in rows}
    return [
        BoardSummary(
            **BoardOut.model_validate(b).model_dump(),
            open_tasks=counts.get(b.id, (0, 0, 0))[0],
            done_tasks=counts.get(b.id, (0, 0, 0))[1],
            overdue_tasks=counts.get(b.id, (0, 0, 0))[2],
        )
        for b in boards
    ]


@router.post("/boards", response_model=BoardOut, status_code=201)
async def create_board(
    body: BoardIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Board:
    board = await _create_board(db, user, body.name, body.color)
    await db.commit()
    return board


@router.patch("/boards/{board_id}", response_model=BoardOut)
async def update_board(
    board_id: int,
    body: BoardPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Board:
    board = await _owned(db, Board, board_id, user)
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is not None:
            setattr(board, k, v)
    await db.commit()
    return board


@router.delete("/boards/{board_id}", status_code=204)
async def delete_board(
    board_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned(db, Board, board_id, user))
    await db.commit()
    return Response(status_code=204)


@router.get("/boards/{board_id}", response_model=BoardDetail)
async def get_board(
    board_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Board:
    board = await db.scalar(
        select(Board)
        .where(Board.id == board_id, Board.user_id == user.id)
        .options(selectinload(Board.columns).selectinload(BoardColumn.tasks))
    )
    if board is None:
        raise HTTPException(404, "Board not found")
    return board


@router.post("/boards/{board_id}/columns", response_model=ColumnOut, status_code=201)
async def create_column(
    board_id: int,
    body: ColumnIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> BoardColumn:
    await _owned(db, Board, board_id, user)
    last = await db.scalar(
        select(func.max(BoardColumn.position)).where(BoardColumn.board_id == board_id)
    )
    col = BoardColumn(
        board_id=board_id, position=services.position_between(last, None), **body.model_dump()
    )
    col.tasks = []  # new column: avoid a lazy load when serialising
    db.add(col)
    await db.commit()
    return col


@router.patch("/columns/{column_id}", response_model=ColumnOut)
async def update_column(
    column_id: int,
    body: ColumnPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> BoardColumn:
    col = await _owned_column(db, column_id, user)
    _apply(col, body)
    await db.commit()
    await db.refresh(col, ["tasks"])
    return col


@router.delete("/columns/{column_id}", status_code=204)
async def delete_column(
    column_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    col = await _owned_column(db, column_id, user)
    if await db.scalar(select(func.count()).where(Task.column_id == column_id)):
        raise HTTPException(409, "Column is not empty: move or delete its tasks first")
    await db.delete(col)
    await db.commit()
    return Response(status_code=204)


@router.post("/tasks", response_model=TaskOut, status_code=201)
async def create_task(
    body: TaskIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Task:
    col = await _owned_column(db, body.column_id, user)
    last = await db.scalar(select(func.max(Task.position)).where(Task.column_id == col.id))
    data = body.model_dump()
    task = Task(**data, position=services.position_between(last, None))
    if col.is_done:
        task.completed_at = datetime.now(UTC)
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return task


@router.patch("/tasks/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: int,
    body: TaskPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Task:
    task = await _owned_task(db, task_id, user)
    _apply(task, body)
    await db.commit()
    await db.refresh(task)
    return task


async def _neighbour_position(
    db: AsyncSession, task_id: int | None, column_id: int, moving_id: int
) -> float | None:
    if task_id is None:
        return None
    if task_id == moving_id:
        raise HTTPException(400, "A task cannot be its own neighbour")
    pos = await db.scalar(
        select(Task.position).where(Task.id == task_id, Task.column_id == column_id)
    )
    if pos is None:
        raise HTTPException(400, f"Neighbour task {task_id} is not in the target column")
    return pos


@router.post("/tasks/{task_id}/move", response_model=TaskOut)
async def move_task(
    task_id: int,
    body: TaskMove,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Task:
    task = await _owned_task(db, task_id, user)
    col = await _owned_column(db, body.column_id, user)

    above = await _neighbour_position(db, body.after_task_id, col.id, task.id)
    below = await _neighbour_position(db, body.before_task_id, col.id, task.id)
    if above is None and below is None and (body.after_task_id or body.before_task_id) is None:
        # dropped into a column without specifying neighbours -> append at the end
        above = await db.scalar(
            select(func.max(Task.position)).where(Task.column_id == col.id, Task.id != task.id)
        )

    pos = services.position_between(above, below)
    if pos is None:
        # gap exhausted: renumber the column, then retry with the fresh positions
        siblings = list(
            await db.scalars(
                select(Task)
                .where(Task.column_id == col.id, Task.id != task.id)
                .order_by(Task.position)
            )
        )
        for i, t in enumerate(siblings):
            t.position = (i + 1) * services.POSITION_STEP
        await db.flush()
        above = await _neighbour_position(db, body.after_task_id, col.id, task.id)
        below = await _neighbour_position(db, body.before_task_id, col.id, task.id)
        pos = services.position_between(above, below)
        assert pos is not None

    task.column_id = col.id
    task.position = pos
    if col.is_done and task.completed_at is None:
        task.completed_at = datetime.now(UTC)
    elif not col.is_done:
        task.completed_at = None
    await db.commit()
    await db.refresh(task)
    return task


@router.post("/tasks/{task_id}/complete", response_model=TaskOut)
async def complete_task(
    task_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Task:
    """Move a task to the end of its own board's done column."""
    task = await _owned_task(db, task_id, user)
    col = await db.get(BoardColumn, task.column_id)
    assert col is not None
    done = await db.scalar(
        select(BoardColumn)
        .where(BoardColumn.board_id == col.board_id, BoardColumn.is_done.is_(True))
        .order_by(BoardColumn.position)
        .limit(1)
    )
    if done is None:
        raise HTTPException(409, "This board has no done column")
    if task.column_id != done.id:
        last = await db.scalar(select(func.max(Task.position)).where(Task.column_id == done.id))
        task.column_id = done.id
        task.position = services.position_between(last, None) or (last or 0) + 1
        task.completed_at = datetime.now(UTC)
        await db.commit()
        await db.refresh(task)
    return task


@router.delete("/tasks/{task_id}", status_code=204)
async def delete_task(
    task_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned_task(db, task_id, user))
    await db.commit()
    return Response(status_code=204)


# =============================== Today ===============================


@router.get("/today", response_model=TodayOut)
async def today_summary(
    today: date | None = Query(default=None, description="Client's local date"),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> TodayOut:
    day = _today(today)

    rows = await db.execute(
        select(Task, BoardColumn, Board)
        .select_from(Task)
        .join(BoardColumn, Task.column_id == BoardColumn.id)
        .join(Board, BoardColumn.board_id == Board.id)
        .where(Board.user_id == user.id, BoardColumn.is_done.is_(False))
        .order_by(Task.due_date.nulls_last(), Task.priority.desc(), Task.position)
    )
    first_col = dict(
        (
            await db.execute(
                select(BoardColumn.board_id, func.min(BoardColumn.position))
                .join(Board)
                .where(Board.user_id == user.id)
                .group_by(BoardColumn.board_id)
            )
        ).all()
    )

    def today_task(t: Task, col: BoardColumn, board: Board) -> TodayTask:
        return TodayTask(
            **TaskOut.model_validate(t).model_dump(),
            board_id=board.id,
            board_name=board.name,
            board_color=board.color,
            column_name=col.name,
            overdue=t.due_date is not None and t.due_date < day,
        )

    tasks: list[TodayTask] = []
    doing: list[TodayTask] = []
    for t, col, board in rows:
        if t.due_date is not None and t.due_date <= day:
            tasks.append(today_task(t, col, board))
        elif col.position > first_col.get(board.id, col.position):
            doing.append(today_task(t, col, board))

    habits = list(
        await db.scalars(select(Habit).where(Habit.user_id == user.id, Habit.archived.is_(False)))
    )
    due = [h for h in habits if services.is_due(day, h.days_of_week)]
    checked = set(
        await db.scalars(
            select(HabitCheck.habit_id).where(
                HabitCheck.habit_id.in_([h.id for h in due] or [-1]), HabitCheck.date == day
            )
        )
    )
    quotas = [h for h in due if is_quota(h)]

    metrics_total = await db.scalar(
        select(func.count()).where(Metric.user_id == user.id, Metric.archived.is_(False))
    )
    metrics_logged = await db.scalar(
        select(func.count())
        .select_from(MetricEntry)
        .join(Metric)
        .where(Metric.user_id == user.id, Metric.archived.is_(False), MetricEntry.date == day)
    )

    return TodayOut(
        date=day,
        tasks=tasks,
        doing=doing,
        habits_due=len(due),
        habits_done=len(checked),
        quotas_due=len(quotas),
        quotas_done=sum(h.id in checked for h in quotas),
        metrics_total=metrics_total or 0,
        metrics_logged=metrics_logged or 0,
    )


# =============================== Quick to-dos ===============================


async def _owned_todo(db: AsyncSession, todo_id: int, user: User) -> QuickTodo:
    t = await db.get(QuickTodo, todo_id)
    if t is None or t.user_id != user.id:
        raise HTTPException(404, "To-do not found")
    return t


@router.get("/todos", response_model=list[TodoOut])
async def list_todos(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[QuickTodo]:
    """Open to-dos first (newest on top), then done ones (most recent first)."""
    return list(
        await db.scalars(
            select(QuickTodo)
            .where(QuickTodo.user_id == user.id)
            .order_by(
                QuickTodo.done,
                QuickTodo.position.desc(),
                QuickTodo.completed_at.desc().nulls_last(),
            )
        )
    )


@router.post("/todos", response_model=TodoOut, status_code=201)
async def create_todo(
    body: TodoIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> QuickTodo:
    top = await db.scalar(
        select(func.coalesce(func.max(QuickTodo.position), 0)).where(QuickTodo.user_id == user.id)
    )
    t = QuickTodo(user_id=user.id, title=body.title.strip(), position=(top or 0) + 1)
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return t


@router.patch("/todos/{todo_id}", response_model=TodoOut)
async def update_todo(
    todo_id: int,
    body: TodoPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> QuickTodo:
    t = await _owned_todo(db, todo_id, user)
    if body.title is not None:
        t.title = body.title.strip()
    if body.done is not None and body.done != t.done:
        t.done = body.done
        t.completed_at = datetime.now(UTC) if body.done else None
    await db.commit()
    await db.refresh(t)
    return t


@router.delete("/todos/{todo_id}", status_code=204)
async def delete_todo(
    todo_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned_todo(db, todo_id, user))
    await db.commit()
    return Response(status_code=204)


@router.delete("/todos", status_code=204)
async def clear_done_todos(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    """Remove every finished to-do."""
    await db.execute(
        delete(QuickTodo).where(QuickTodo.user_id == user.id, QuickTodo.done.is_(True))
    )
    await db.commit()
    return Response(status_code=204)
