"""Education: a board of courses, books and other resources, progress tracking and stats."""

from datetime import date, timedelta
from typing import Literal, get_args

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, HttpUrl, field_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.dashboard.services import longest_run, run_ending
from app.modules.education.models import LearningLog, LearningResource

router = APIRouter(prefix="/education", tags=["education"])

Kind = Literal["course", "book", "video", "article", "docs", "lab", "other"]
# "shelf" is the library: saved for some day, hidden from the board until dragged out
Status = Literal["shelf", "backlog", "in_progress", "done"]
WAITING = ("shelf", "backlog")
Unit = Literal["%", "pages", "lessons", "chapters", "hours", "videos"]


def _blank_to_none(v: str | None) -> str | None:
    return v.strip() or None if isinstance(v, str) else v


class ResourceIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    kind: Kind = "course"
    category: str | None = Field(default=None, max_length=60)
    platform: str | None = Field(default=None, max_length=60)
    author: str | None = Field(default=None, max_length=200)
    url: HttpUrl | None = None
    notes: str | None = Field(default=None, max_length=20_000)
    status: Status = "backlog"
    progress: float = Field(default=0, ge=0)
    total: float | None = Field(default=None, gt=0)
    unit: Unit = "%"

    _clean = field_validator("category", "platform", "author", "notes", mode="before")(
        _blank_to_none
    )


class ResourcePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    kind: Kind | None = None
    category: str | None = Field(default=None, max_length=60)
    platform: str | None = Field(default=None, max_length=60)
    author: str | None = Field(default=None, max_length=200)
    url: HttpUrl | None = None
    notes: str | None = Field(default=None, max_length=20_000)
    status: Status | None = None
    total: float | None = Field(default=None, gt=0)
    unit: Unit | None = None

    _clean = field_validator("category", "platform", "author", "notes", mode="before")(
        _blank_to_none
    )


class ResourceOut(BaseModel):
    id: int
    title: str
    kind: Kind
    category: str | None
    platform: str | None
    author: str | None
    url: str | None
    notes: str | None
    status: Status
    position: int
    progress: float
    total: float | None
    unit: Unit
    percent: float | None
    started_on: date | None
    finished_on: date | None


class BulkIn(BaseModel):
    """Many resources at once, one title per line, sharing type, platform and topic."""

    titles: list[str] = Field(min_length=1, max_length=300)
    kind: Kind = "course"
    platform: str | None = Field(default=None, max_length=60)
    category: str | None = Field(default=None, max_length=60)
    status: Status = "shelf"

    _clean = field_validator("platform", "category", mode="before")(_blank_to_none)


class ProgressIn(BaseModel):
    value: float = Field(ge=0)


class MoveIn(BaseModel):
    status: Status
    index: int = Field(ge=0)


class ActivityDay(BaseModel):
    date: date
    pages: float
    sessions: int


class EducationStats(BaseModel):
    in_progress: int
    backlog: int
    shelf: int  # waiting in the library
    done: int
    courses_done_year: int
    books_done_year: int
    pages_week: float
    study_days_week: int  # days this week (Mon..today) with any progress
    percent_week: float  # percent points gained this week, summed over resources
    pages_month: float
    pages_year: float
    avg_progress: float | None  # of what's in progress, percent
    study_streak: int  # days in a row with any progress
    best_study_streak: int
    days: list[ActivityDay]  # last 30 days


def percent(r: LearningResource) -> float | None:
    total = 100.0 if r.unit == "%" else r.total
    if not total:
        return 100.0 if r.status == "done" else None
    return round(min(100.0, r.progress / total * 100), 1)


def _out(r: LearningResource) -> ResourceOut:
    fields = {k: getattr(r, k) for k in ResourceOut.model_fields if k != "percent"}
    return ResourceOut(**fields, percent=percent(r))


def _cap(r: LearningResource) -> float | None:
    return 100.0 if r.unit == "%" else r.total


def set_status(r: LearningResource, status: str, today: date) -> None:
    """Status change with its side effects: start and finish dates, a full bar when done."""
    if status not in WAITING and r.started_on is None:
        r.started_on = today
    if status == "done":
        r.finished_on = r.finished_on or today
        cap = _cap(r)
        if cap is not None and r.progress < cap:
            r.progress = cap
    else:
        r.finished_on = None
    r.status = status


async def _owned(db: AsyncSession, rid: int, user: User) -> LearningResource:
    r = await db.get(LearningResource, rid)
    if r is None or r.user_id != user.id:
        raise HTTPException(404, "Resource not found")
    return r


async def _column(db: AsyncSession, user: User, status: str) -> list[LearningResource]:
    return list(
        await db.scalars(
            select(LearningResource)
            .where(LearningResource.user_id == user.id, LearningResource.status == status)
            .order_by(LearningResource.position, LearningResource.id)
        )
    )


async def _place(
    db: AsyncSession, user: User, r: LearningResource, status: str, index: int
) -> None:
    """Put r at `index` of the `status` column and renumber it (columns are short)."""
    col = [x for x in await _column(db, user, status) if x.id != r.id]
    col.insert(min(index, len(col)), r)
    for i, x in enumerate(col):
        x.position = i


@router.get("/resources", response_model=list[ResourceOut])
async def list_resources(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[ResourceOut]:
    rows = await db.scalars(
        select(LearningResource)
        .where(LearningResource.user_id == user.id)
        .order_by(LearningResource.status, LearningResource.position, LearningResource.id)
    )
    return [_out(r) for r in rows]


@router.post("/resources", response_model=ResourceOut, status_code=201)
async def create_resource(
    body: ResourceIn,
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> ResourceOut:
    day = today or date.today()
    data = body.model_dump(exclude={"status"})
    data["url"] = str(body.url) if body.url else None
    r = LearningResource(user_id=user.id, **data)
    db.add(r)
    set_status(r, body.status, day)
    if body.status in WAITING and body.progress > 0:
        set_status(r, "in_progress", day)
    await db.flush()
    await _place(db, user, r, r.status, 0)  # new items go on top
    await db.commit()
    await db.refresh(r)
    return _out(r)


@router.post("/resources/bulk", response_model=list[ResourceOut], status_code=201)
async def bulk_create(
    body: BulkIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[ResourceOut]:
    """Add a pasted list; blank lines and titles already on the board are skipped."""
    existing = {
        t.casefold()
        for t in await db.scalars(
            select(LearningResource.title).where(LearningResource.user_id == user.id)
        )
    }
    new: list[LearningResource] = []
    for raw in body.titles:
        title = raw.strip().lstrip("-•*").strip()[:300]
        if not title or title.casefold() in existing:
            continue
        existing.add(title.casefold())
        new.append(
            LearningResource(
                user_id=user.id,
                title=title,
                kind=body.kind,
                platform=body.platform,
                category=body.category,
                unit="pages" if body.kind == "book" else "%",
                status=body.status,
            )
        )
    if not new:
        return []
    col = await _column(db, user, body.status)
    db.add_all(new)
    for i, r in enumerate([*new, *col]):  # the pasted list goes on top, in order
        r.position = i
    await db.commit()
    for r in new:
        await db.refresh(r)
    return [_out(r) for r in new]


@router.patch("/resources/{rid}", response_model=ResourceOut)
async def update_resource(
    rid: int,
    body: ResourcePatch,
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> ResourceOut:
    r = await _owned(db, rid, user)
    data = body.model_dump(exclude_unset=True, exclude={"status"})
    if "url" in data:
        data["url"] = str(body.url) if body.url else None
    for k, v in data.items():
        setattr(r, k, v)
    if body.status is not None and body.status != r.status:
        set_status(r, body.status, today or date.today())
        await _place(db, user, r, r.status, 0)
    await db.commit()
    await db.refresh(r)
    return _out(r)


@router.delete("/resources/{rid}", status_code=204)
async def delete_resource(
    rid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned(db, rid, user))
    await db.commit()
    return Response(status_code=204)


@router.post("/resources/{rid}/move", response_model=ResourceOut)
async def move_resource(
    rid: int,
    body: MoveIn,
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> ResourceOut:
    r = await _owned(db, rid, user)
    if body.status != r.status:
        set_status(r, body.status, today or date.today())
    await _place(db, user, r, body.status, body.index)
    await db.commit()
    await db.refresh(r)
    return _out(r)


@router.put("/resources/{rid}/progress", response_model=ResourceOut)
async def set_progress(
    rid: int,
    body: ProgressIn,
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> ResourceOut:
    """Where I am now (page 120, 42 %); logs the step and moves the card if it starts or ends."""
    day = today or date.today()
    r = await _owned(db, rid, user)
    cap = _cap(r)
    value = min(body.value, cap) if cap is not None else body.value
    delta = value - r.progress
    r.progress = value

    if delta:
        stmt = insert(LearningLog).values(resource_id=r.id, day=day, amount=delta)
        await db.execute(
            stmt.on_conflict_do_update(
                index_elements=["resource_id", "day"],
                set_={"amount": LearningLog.amount + stmt.excluded.amount},
            )
        )

    finished = cap is not None and value >= cap
    if finished and r.status != "done":
        set_status(r, "done", day)
        await _place(db, user, r, "done", 0)
    elif not finished and r.status == "done" or value > 0 and r.status in WAITING:
        set_status(r, "in_progress", day)
        await _place(db, user, r, "in_progress", 0)
    await db.commit()
    await db.refresh(r)
    return _out(r)


@router.get("/stats", response_model=EducationStats)
async def stats(
    today: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> EducationStats:
    day = today or date.today()
    items = list(
        await db.scalars(select(LearningResource).where(LearningResource.user_id == user.id))
    )
    by_id = {r.id: r for r in items}
    logs = (
        await db.execute(
            select(LearningLog.resource_id, LearningLog.day, LearningLog.amount)
            .join(LearningResource)
            .where(LearningResource.user_id == user.id, LearningLog.day <= day)
        )
    ).all()

    # net of roll-backs: reading 20 pages and stepping back to page 1 counts as 1
    def pages(since: date) -> float:
        return max(0.0, sum(a for rid, d, a in logs if d >= since and by_id[rid].unit == "pages"))

    year_start = day.replace(month=1, day=1)
    done_year = [r for r in items if r.finished_on and year_start <= r.finished_on <= day]
    active = [p for r in items if r.status == "in_progress" if (p := percent(r)) is not None]
    studied = {d for _, d, a in logs if a > 0}
    monday = day - timedelta(days=day.weekday())

    def gained(rid: int, amount: float) -> float:
        cap = _cap(by_id[rid])
        return amount / cap * 100 if cap else 0.0

    days = []
    for i in range(29, -1, -1):
        d = day - timedelta(days=i)
        on_day = [(rid, a) for rid, dd, a in logs if dd == d and a > 0]
        days.append(
            ActivityDay(
                date=d,
                pages=sum(a for rid, a in on_day if by_id[rid].unit == "pages"),
                sessions=len(on_day),
            )
        )

    count = {s: sum(r.status == s for r in items) for s in get_args(Status)}
    return EducationStats(
        in_progress=count["in_progress"],
        backlog=count["backlog"],
        shelf=count["shelf"],
        done=count["done"],
        courses_done_year=sum(r.kind == "course" for r in done_year),
        books_done_year=sum(r.kind == "book" for r in done_year),
        pages_week=pages(monday),
        study_days_week=sum(monday <= d <= day for d in studied),
        percent_week=round(max(0.0, sum(gained(rid, a) for rid, d, a in logs if d >= monday)), 1),
        pages_month=pages(day.replace(day=1)),
        pages_year=pages(year_start),
        avg_progress=round(sum(active) / len(active), 1) if active else None,
        study_streak=run_ending(studied, day),
        best_study_streak=longest_run(studied),
        days=days,
    )
