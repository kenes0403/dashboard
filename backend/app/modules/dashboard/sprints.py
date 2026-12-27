"""Two-week sprints across all projects.

Sprints run back to back from a Monday and are created when first needed. Planning a task
into the sprint sets tasks.sprint_id. When a sprint ends, its stats are frozen and every
unfinished task moves on to the next sprint; done tasks stay with the sprint they were
finished in.
"""

import re
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.dashboard import services
from app.modules.dashboard.models import Board, BoardColumn, Sprint, Task
from app.modules.dashboard.router import _owned_task
from app.modules.dashboard.schemas import TaskOut

router = APIRouter(prefix="/dashboard/sprints", tags=["sprints"])

LENGTH = 14  # days
Lane = Literal["todo", "doing", "done"]
DOING = re.compile(r"progress|doing|review|wip|active", re.I)


# ------------------------------------------------------------------ schemas


class SprintTask(TaskOut):
    board_id: int
    board_name: str
    board_color: str
    column_name: str
    lane: Lane
    overdue: bool


class BurnPoint(BaseModel):
    day: date
    remaining: int


class SprintSummary(BaseModel):
    id: int
    number: int
    starts_on: date
    ends_on: date
    goal: str | None
    current: bool
    total: int  # tasks in the sprint (for a closed one: done + carried over)
    done: int
    carried: int  # moved on to the next sprint unfinished (closed sprints)


class SprintDetail(SprintSummary):
    day: int  # 1..14 for the current sprint
    days_left: int
    tasks: list[SprintTask]
    burndown: list[BurnPoint]  # remaining open tasks at the end of each day so far


class SprintPatch(BaseModel):
    goal: str | None = Field(default=None, max_length=2000)


class PlanIn(BaseModel):
    in_sprint: bool


# ------------------------------------------------------------------ rollover


def first_monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


async def _close(db: AsyncSession, sprint: Sprint, nxt: Sprint) -> None:
    """Freeze the sprint's stats and carry its unfinished tasks to `nxt`."""
    rows = list(
        await db.execute(
            select(Task.id, BoardColumn.is_done)
            .join(BoardColumn, Task.column_id == BoardColumn.id)
            .where(Task.sprint_id == sprint.id)
        )
    )
    open_ids = [tid for tid, done in rows if not done]
    sprint.done_count = len(rows) - len(open_ids)
    sprint.carried_count = len(open_ids)
    sprint.closed_at = datetime.now(UTC)
    if open_ids:
        await db.execute(update(Task).where(Task.id.in_(open_ids)).values(sprint_id=nxt.id))


async def current_sprint(db: AsyncSession, user: User, today: date) -> Sprint:
    """The sprint containing `today`, creating it (and closing the previous one) if needed."""
    last = await db.scalar(
        select(Sprint).where(Sprint.user_id == user.id).order_by(Sprint.starts_on.desc()).limit(1)
    )
    if last is None:
        start = first_monday(today)
        s = Sprint(
            user_id=user.id, number=1, starts_on=start, ends_on=start + timedelta(days=LENGTH - 1)
        )
        db.add(s)
        await db.commit()
        return s
    if last.ends_on >= today:
        return last
    # skip whole empty periods if the app wasn't opened for a while, keeping the cadence
    gap = (today - last.ends_on - timedelta(days=1)).days // LENGTH
    start = last.ends_on + timedelta(days=1 + gap * LENGTH)
    nxt = Sprint(
        user_id=user.id,
        number=last.number + 1,
        starts_on=start,
        ends_on=start + timedelta(days=LENGTH - 1),
    )
    db.add(nxt)
    await db.flush()
    await _close(db, last, nxt)
    await db.commit()
    return nxt


# ------------------------------------------------------------------ views


async def _counts(db: AsyncSession, sprint_ids: list[int]) -> dict[int, tuple[int, int]]:
    """sprint id -> (tasks, done tasks) as they are now."""
    rows = await db.execute(
        select(
            Task.sprint_id,
            func.count(Task.id),
            func.count(Task.id).filter(BoardColumn.is_done.is_(True)),
        )
        .join(BoardColumn, Task.column_id == BoardColumn.id)
        .where(Task.sprint_id.in_(sprint_ids))
        .group_by(Task.sprint_id)
    )
    return {sid: (total, done) for sid, total, done in rows if sid is not None}


def _summary(s: Sprint, cur: Sprint, counts: dict[int, tuple[int, int]]) -> SprintSummary:
    total, done = counts.get(s.id, (0, 0))
    if s.closed_at is not None:
        done, carried = s.done_count or 0, s.carried_count or 0
        total = done + carried
    else:
        carried = 0
    return SprintSummary(
        id=s.id,
        number=s.number,
        starts_on=s.starts_on,
        ends_on=s.ends_on,
        goal=s.goal,
        current=s.id == cur.id,
        total=total,
        done=done,
        carried=carried,
    )


def _lane(col: BoardColumn) -> Lane:
    if col.is_done:
        return "done"
    if DOING.search(col.name):
        return "doing"
    return "todo"


def _sprint_task(t: Task, c: BoardColumn, b: Board, today: date) -> SprintTask:
    return SprintTask(
        **TaskOut.model_validate(t).model_dump(),
        board_id=b.id,
        board_name=b.name,
        board_color=b.color,
        column_name=c.name,
        lane=_lane(c),
        overdue=not c.is_done and t.due_date is not None and t.due_date < today,
    )


async def _detail(
    db: AsyncSession, user: User, s: Sprint, cur: Sprint, today: date
) -> SprintDetail:
    rows = list(
        await db.execute(
            select(Task, BoardColumn, Board)
            .join(BoardColumn, Task.column_id == BoardColumn.id)
            .join(Board, BoardColumn.board_id == Board.id)
            .where(Task.sprint_id == s.id, Board.user_id == user.id)
            .order_by(Task.priority.desc(), Task.due_date.asc().nulls_last(), Task.id)
        )
    )
    tasks = [_sprint_task(t, c, b, today) for t, c, b in rows]
    total = len(tasks)
    done_days = [
        t.completed_at.date() if t.completed_at else s.starts_on for t in tasks if t.lane == "done"
    ]
    burn: list[BurnPoint] = []
    d = s.starts_on
    last = min(today, s.ends_on)
    while d <= last:
        burn.append(BurnPoint(day=d, remaining=total - sum(1 for x in done_days if x <= d)))
        d += timedelta(days=1)
    base = _summary(s, cur, await _counts(db, [s.id]))
    return SprintDetail(
        **base.model_dump(),
        day=max(1, min(LENGTH, (today - s.starts_on).days + 1)),
        days_left=max(0, (s.ends_on - today).days),
        tasks=tasks,
        burndown=burn,
    )


@router.get("/current", response_model=SprintDetail)
async def get_current(
    today: date | None = Query(default=None, description="Client's local date"),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SprintDetail:
    """This sprint with its tasks (lane = todo / doing / done) and burndown so far."""
    day = today or date.today()
    s = await current_sprint(db, user, day)
    return await _detail(db, user, s, s, day)


@router.get("/backlog", response_model=list[SprintTask])
async def backlog(
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[SprintTask]:
    """Open tasks from every project that aren't in the current sprint, to plan from."""
    day = today or date.today()
    cur = await current_sprint(db, user, day)
    rows = await db.execute(
        select(Task, BoardColumn, Board)
        .join(BoardColumn, Task.column_id == BoardColumn.id)
        .join(Board, BoardColumn.board_id == Board.id)
        .where(
            Board.user_id == user.id,
            BoardColumn.is_done.is_(False),
            (Task.sprint_id.is_(None)) | (Task.sprint_id != cur.id),
        )
        .order_by(
            Board.position,
            Board.id,
            Task.priority.desc(),
            Task.due_date.asc().nulls_last(),
            Task.position,
        )
    )
    return [_sprint_task(t, c, b, day) for t, c, b in rows]


@router.get("", response_model=list[SprintSummary])
async def list_sprints(
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[SprintSummary]:
    """Every sprint, newest first, with done / carried-over counts."""
    cur = await current_sprint(db, user, today or date.today())
    rows = list(
        await db.scalars(
            select(Sprint).where(Sprint.user_id == user.id).order_by(Sprint.starts_on.desc())
        )
    )
    counts = await _counts(db, [s.id for s in rows])
    return [_summary(s, cur, counts) for s in rows]


@router.get("/{sprint_id}", response_model=SprintDetail)
async def get_sprint(
    sprint_id: int,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SprintDetail:
    day = today or date.today()
    cur = await current_sprint(db, user, day)
    s = await db.get(Sprint, sprint_id)
    if s is None or s.user_id != user.id:
        raise HTTPException(404, "Sprint not found")
    return await _detail(db, user, s, cur, day)


@router.patch("/{sprint_id}", response_model=SprintSummary)
async def update_sprint(
    sprint_id: int,
    body: SprintPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SprintSummary:
    """Set the sprint goal."""
    s = await db.get(Sprint, sprint_id)
    if s is None or s.user_id != user.id:
        raise HTTPException(404, "Sprint not found")
    s.goal = (body.goal or "").strip() or None
    await db.commit()
    cur = await current_sprint(db, user, date.today())
    return _summary(s, cur, await _counts(db, [s.id]))


@router.put("/tasks/{task_id}", response_model=TaskOut)
async def plan_task(
    task_id: int,
    body: PlanIn,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Task:
    """Add a task to the current sprint, or take it back to the backlog."""
    task = await _owned_task(db, task_id, user)
    if body.in_sprint:
        task.sprint_id = (await current_sprint(db, user, today or date.today())).id
    else:
        task.sprint_id = None
    await db.commit()
    await db.refresh(task)
    return task


@router.post("/tasks/{task_id}/start", response_model=TaskOut)
async def start_task(
    task_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Task:
    """Move a task to its board's "in progress" column (by name; else the last open column)."""
    task = await _owned_task(db, task_id, user)
    col = await db.get(BoardColumn, task.column_id)
    assert col is not None
    cols = list(
        await db.scalars(
            select(BoardColumn)
            .where(BoardColumn.board_id == col.board_id, BoardColumn.is_done.is_(False))
            .order_by(BoardColumn.position)
        )
    )
    target = next((c for c in cols if DOING.search(c.name)), cols[-1] if cols else None)
    if target is None:
        raise HTTPException(409, "This board has no open column")
    if task.column_id != target.id:
        last = await db.scalar(select(func.max(Task.position)).where(Task.column_id == target.id))
        task.column_id = target.id
        task.position = services.position_between(last, None) or (last or 0) + 1
        task.completed_at = None
        await db.commit()
        await db.refresh(task)
    return task
