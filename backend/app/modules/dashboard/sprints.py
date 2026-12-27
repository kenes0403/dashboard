"""Two-week sprints across all projects.

Sprints run back to back; the first starts on the Monday of the week you first open it,
and you can move the current sprint's start date (later sprints follow its weekday).
On planning day (Sunday by default) the next sprint is there to plan into. Planning a task
sets tasks.sprint_id. When a sprint ends its stats are frozen and every unfinished task
moves on to the next sprint; done tasks stay with the sprint they were finished in.
"""

import re
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.dashboard import services
from app.modules.dashboard.models import Board, BoardColumn, Sprint, SprintPrefs, Task
from app.modules.dashboard.router import _owned, _owned_task
from app.modules.dashboard.schemas import TaskOut

router = APIRouter(prefix="/dashboard/sprints", tags=["sprints"])

LENGTH = 14  # days
DEFAULT_PLANNING = 6  # Sunday
Lane = Literal["todo", "doing", "done"]
Target = Literal["current", "next", "backlog"]
DOING = re.compile(r"progress|doing|review|wip|active", re.I)
TODO = re.compile(r"^\s*to ?do\s*$", re.I)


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
    upcoming: bool  # the next sprint, planned ahead
    total: int  # tasks in the sprint (for a closed one: done + carried over)
    done: int
    carried: int  # moved on to the next sprint unfinished (closed sprints)


class SprintDetail(SprintSummary):
    day: int  # 1..14 for the current sprint, 0 for an upcoming one
    days_left: int
    tasks: list[SprintTask]
    burndown: list[BurnPoint]  # remaining open tasks at the end of each day so far


class CurrentOut(SprintDetail):
    planning_weekday: int  # 0 = Monday .. 6 = Sunday
    planning_day: bool  # today is planning day: time to plan the next sprint
    next: SprintSummary | None  # the next sprint once it exists (planning day or later)


class SprintPatch(BaseModel):
    goal: str | None = Field(default=None, max_length=2000)
    # move the start of the current sprint (it must still contain today); the end follows
    starts_on: date | None = None


class PlanIn(BaseModel):
    target: Target = "current"


class NewSprintTask(BaseModel):
    board_id: int
    title: str = Field(min_length=1, max_length=300)
    target: Literal["current", "next"] = "current"


class SprintSettings(BaseModel):
    planning_weekday: int = Field(ge=0, le=6)


# ------------------------------------------------------------------ sprint lifecycle


def first_monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


async def _planning_weekday(db: AsyncSession, user: User) -> int:
    v = await db.scalar(select(SprintPrefs.planning_weekday).where(SprintPrefs.user_id == user.id))
    return DEFAULT_PLANNING if v is None else v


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


def _new(user: User, number: int, start: date) -> Sprint:
    return Sprint(
        user_id=user.id, number=number, starts_on=start, ends_on=start + timedelta(days=LENGTH - 1)
    )


async def _sprints(db: AsyncSession, user: User) -> list[Sprint]:
    return list(
        await db.scalars(select(Sprint).where(Sprint.user_id == user.id).order_by(Sprint.number))
    )


async def _ensure_current(db: AsyncSession, user: User, today: date) -> Sprint:
    rows = await _sprints(db, user)
    cur = next((s for s in rows if s.starts_on <= today <= s.ends_on), None)
    if cur is None:
        last = rows[-1] if rows else None
        if last is None:
            cur = _new(user, 1, first_monday(today))
        elif last.starts_on > today:
            # the newest sprint starts later (start moved forward): nothing to create
            return last
        else:
            # skip whole empty periods if the app wasn't opened for a while, keep the cadence
            gap = (today - last.ends_on - timedelta(days=1)).days // LENGTH
            cur = _new(user, last.number + 1, last.ends_on + timedelta(days=1 + gap * LENGTH))
        db.add(cur)
        await db.flush()
        rows.append(cur)
    # close everything that has ended, carrying its open tasks into the current sprint
    for s in rows:
        if s.closed_at is None and s.ends_on < today:
            await _close(db, s, cur)
    await db.commit()
    return cur


async def current_sprint(db: AsyncSession, user: User, today: date) -> Sprint:
    """The sprint containing `today`, creating it (and closing ended ones) if needed.

    Two requests can race to create the same sprint: the loser retries and reads it."""
    try:
        return await _ensure_current(db, user, today)
    except IntegrityError:
        await db.rollback()
        return await _ensure_current(db, user, today)


async def next_sprint(db: AsyncSession, user: User, cur: Sprint, create: bool) -> Sprint | None:
    nxt = await db.scalar(
        select(Sprint).where(Sprint.user_id == user.id, Sprint.number == cur.number + 1)
    )
    if nxt is None and create:
        nxt = _new(user, cur.number + 1, cur.ends_on + timedelta(days=1))
        db.add(nxt)
        try:
            await db.commit()
        except IntegrityError:
            await db.rollback()
            return await next_sprint(db, user, cur, create=False)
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
        upcoming=s.number > cur.number,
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


def _with_board():  # noqa: ANN202
    return (
        select(Task, BoardColumn, Board)
        .join(BoardColumn, Task.column_id == BoardColumn.id)
        .join(Board, BoardColumn.board_id == Board.id)
    )


async def _detail(
    db: AsyncSession, user: User, s: Sprint, cur: Sprint, today: date
) -> SprintDetail:
    rows = await db.execute(
        _with_board()
        .where(Task.sprint_id == s.id, Board.user_id == user.id)
        .order_by(Task.priority.desc(), Task.due_date.asc().nulls_last(), Task.id)
    )
    tasks = [_sprint_task(t, c, b, today) for t, c, b in rows]
    total = len(tasks)
    done_days = [
        t.completed_at.date() if t.completed_at else s.starts_on for t in tasks if t.lane == "done"
    ]
    burn: list[BurnPoint] = []
    d, last = s.starts_on, min(today, s.ends_on)
    while d <= last:
        burn.append(BurnPoint(day=d, remaining=total - sum(1 for x in done_days if x <= d)))
        d += timedelta(days=1)
    base = _summary(s, cur, await _counts(db, [s.id]))
    started = today >= s.starts_on
    return SprintDetail(
        **base.model_dump(),
        day=max(1, min(LENGTH, (today - s.starts_on).days + 1)) if started else 0,
        days_left=max(0, (s.ends_on - today).days),
        tasks=tasks,
        burndown=burn,
    )


@router.get("/current", response_model=CurrentOut)
async def get_current(
    today: date | None = Query(default=None, description="Client's local date"),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> CurrentOut:
    """This sprint with its tasks (lane = todo / doing / done) and burndown so far, plus the
    next sprint once it exists. On planning day the next sprint is created, ready to plan."""
    day = today or date.today()
    cur = await current_sprint(db, user, day)
    planning = await _planning_weekday(db, user)
    planning_day = day.weekday() == planning
    nxt = await next_sprint(db, user, cur, create=planning_day)
    detail = await _detail(db, user, cur, cur, day)
    return CurrentOut(
        **detail.model_dump(),
        planning_weekday=planning,
        planning_day=planning_day,
        next=_summary(nxt, cur, await _counts(db, [nxt.id])) if nxt else None,
    )


@router.get("/backlog", response_model=list[SprintTask])
async def backlog(
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[SprintTask]:
    """Open tasks from every project that aren't in this sprint or the next one."""
    day = today or date.today()
    cur = await current_sprint(db, user, day)
    nxt = await next_sprint(db, user, cur, create=False)
    planned = [cur.id] + ([nxt.id] if nxt else [])
    rows = await db.execute(
        _with_board()
        .where(
            Board.user_id == user.id,
            BoardColumn.is_done.is_(False),
            Task.sprint_id.is_(None) | Task.sprint_id.not_in(planned),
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


@router.get("/prefs", response_model=SprintSettings)
async def get_prefs(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> SprintSettings:
    return SprintSettings(planning_weekday=await _planning_weekday(db, user))


@router.put("/prefs", response_model=SprintSettings)
async def set_prefs(
    body: SprintSettings,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SprintSettings:
    """Which weekday is planning day (0 = Monday .. 6 = Sunday)."""
    stmt = insert(SprintPrefs).values(user_id=user.id, planning_weekday=body.planning_weekday)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=["user_id"], set_={"planning_weekday": body.planning_weekday}
        )
    )
    await db.commit()
    return body


@router.get("", response_model=list[SprintSummary])
async def list_sprints(
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[SprintSummary]:
    """Every sprint, newest first, with done / carried-over counts."""
    cur = await current_sprint(db, user, today or date.today())
    rows = (await _sprints(db, user))[::-1]
    counts = await _counts(db, [s.id for s in rows])
    return [_summary(s, cur, counts) for s in rows]


async def _owned_sprint(db: AsyncSession, sprint_id: int, user: User) -> Sprint:
    s = await db.get(Sprint, sprint_id)
    if s is None or s.user_id != user.id:
        raise HTTPException(404, "Sprint not found")
    return s


@router.get("/{sprint_id}", response_model=SprintDetail)
async def get_sprint(
    sprint_id: int,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SprintDetail:
    day = today or date.today()
    cur = await current_sprint(db, user, day)
    return await _detail(db, user, await _owned_sprint(db, sprint_id, user), cur, day)


@router.patch("/{sprint_id}", response_model=SprintSummary)
async def update_sprint(
    sprint_id: int,
    body: SprintPatch,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SprintSummary:
    """Set the goal, or move the start of the current sprint. Moving the start shifts the
    sprint's end and the next sprint with it, and sets the weekday later sprints start on."""
    day = today or date.today()
    s = await _owned_sprint(db, sprint_id, user)
    fields = body.model_fields_set
    if "goal" in fields:
        s.goal = (body.goal or "").strip() or None
    if "starts_on" in fields and body.starts_on and body.starts_on != s.starts_on:
        cur = await current_sprint(db, user, day)
        if s.id != cur.id:
            raise HTTPException(400, "Only the current sprint's start can be moved")
        start = body.starts_on
        if not (start <= day < start + timedelta(days=LENGTH)):
            raise HTTPException(400, "The sprint must still include today")
        prev = await db.scalar(
            select(Sprint).where(Sprint.user_id == user.id, Sprint.number == s.number - 1)
        )
        if prev is not None:
            if start <= prev.starts_on:
                raise HTTPException(400, "That's before the previous sprint started")
            prev.ends_on = min(prev.ends_on, start - timedelta(days=1))
        s.starts_on, s.ends_on = start, start + timedelta(days=LENGTH - 1)
        nxt = await next_sprint(db, user, s, create=False)
        if nxt is not None:
            nxt.starts_on = s.ends_on + timedelta(days=1)
            nxt.ends_on = nxt.starts_on + timedelta(days=LENGTH - 1)
    await db.commit()
    cur = await current_sprint(db, user, day)
    return _summary(s, cur, await _counts(db, [s.id]))


async def _target_sprint(db: AsyncSession, user: User, target: Target, day: date) -> int | None:
    if target == "backlog":
        return None
    cur = await current_sprint(db, user, day)
    if target == "current":
        return cur.id
    nxt = await next_sprint(db, user, cur, create=True)
    assert nxt is not None
    return nxt.id


@router.put("/tasks/{task_id}", response_model=TaskOut)
async def plan_task(
    task_id: int,
    body: PlanIn,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Task:
    """Put a task into this sprint, the next one, or back to the backlog."""
    task = await _owned_task(db, task_id, user)
    task.sprint_id = await _target_sprint(db, user, body.target, today or date.today())
    await db.commit()
    await db.refresh(task)
    return task


@router.post("/tasks", response_model=TaskOut, status_code=201)
async def create_sprint_task(
    body: NewSprintTask,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Task:
    """Create a task in a project's "To do" column (else its first open column) and plan it."""
    board = await _owned(db, Board, body.board_id, user)
    cols = list(
        await db.scalars(
            select(BoardColumn)
            .where(BoardColumn.board_id == board.id, BoardColumn.is_done.is_(False))
            .order_by(BoardColumn.position)
        )
    )
    col = next((c for c in cols if TODO.match(c.name)), cols[0] if cols else None)
    if col is None:
        raise HTTPException(409, "This project has no open column")
    last = await db.scalar(select(func.max(Task.position)).where(Task.column_id == col.id))
    task = Task(
        column_id=col.id,
        title=body.title.strip(),
        position=services.position_between(last, None) or (last or 0) + 1,
        sprint_id=await _target_sprint(db, user, body.target, today or date.today()),
    )
    db.add(task)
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
