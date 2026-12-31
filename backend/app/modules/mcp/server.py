"""MCP connector: lets Claude (Code, Desktop, ...) read and update LifeOS.

Served as Streamable HTTP at /mcp (https://<host>/api/mcp behind Caddy). Every request must
carry `Authorization: Bearer <personal access token>` (created on the Settings page). The
tools call the same handlers as the REST API, so ownership checks and side effects (AI
interview briefs, done-column bookkeeping) are identical.
"""

from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal

from fastapi import HTTPException
from mcp.server.mcpserver import Context, MCPServer
from mcp.server.mcpserver.exceptions import ToolError
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from app.auth.deps import household_owner, is_allowed
from app.auth.models import User
from app.db import SessionLocal
from app.modules.applications import router as apps
from app.modules.calendar import availability as avail
from app.modules.calendar import router as cal
from app.modules.dashboard import router as dash
from app.modules.dashboard import sprints as spr
from app.modules.dashboard.schemas import (
    BoardIn,
    TaskIn,
    TaskMove,
    TaskOut,
    TaskPatch,
    TodoIn,
    TodoOut,
    TodoPatch,
)
from app.modules.education import certs as crt
from app.modules.education import router as edu
from app.modules.finance import router as fin
from app.modules.interviews import router as iv
from app.modules.mcp.models import ApiToken
from app.modules.mcp.tokens import hash_token
from app.modules.push import reminders as rem
from app.modules.shopping import router as shop

USER_KEY = "lifeos.user_id"

mcp = MCPServer(
    name="LifeOS",
    instructions=(
        "LifeOS is the user's personal dashboard. Projects are Trello-style boards with columns"
        " (Backlog, To do, In progress, Done) and tasks; work is planned in two-week sprints "
        "across all projects (tasks not in the sprint are the backlog). Quick to-dos are a "
        "separate flat checklist for small errands. Applications is the job-application "
        "tracker; moving an application to interview/offer creates an interview card with an AI"
        " company brief. Call list_projects / get_board first to learn ids. Dates are ISO "
        "(YYYY-MM-DD). Priority: 0 none, 1 low, 2 medium, 3 high. Reminders are push "
        "notifications to the user's phone at a local time. Education is a board of courses, "
        "books and other study resources (To learn = backlog, In progress, Done) with progress;"
        " status shelf is the Library, a hidden list of saved courses. Certifications lists the"
        " certificates the user holds (with expiry) and roadmaps of exams in order, each with"
        " preparation steps. Finance tracks expenses,"
        " income and recurring payments (subscriptions, rent) in two separate wallets, USD and "
        "KZT (tenge), never converted into each other."
    ),
)


# ------------------------------------------------------------------ plumbing


@asynccontextmanager
async def _session(ctx: Context) -> AsyncIterator[tuple[AsyncSession, User]]:
    request = ctx.request_context.request
    scope = getattr(request, "scope", None) or {}
    uid = scope.get(USER_KEY)
    if uid is None:
        raise ToolError("Not authenticated")
    async with SessionLocal() as db:
        user = await db.get(User, uid)
        if user is None:
            raise ToolError("Not authenticated")
        try:
            yield db, user
        except HTTPException as e:
            raise ToolError(str(e.detail)) from e


def _dump(obj: Any, model: type[BaseModel]) -> dict[str, Any]:
    return model.model_validate(obj).model_dump(mode="json")


def _task(t: Any) -> dict[str, Any]:
    d = _dump(t, TaskOut)
    d.pop("position", None)
    return d


async def _column_of(db: AsyncSession, user: User, project_id: int, column: str | None) -> int:
    """Resolve a column of a project by (case-insensitive) name; default: first column."""
    board = await dash.get_board(board_id=project_id, user=user, db=db)
    cols = sorted(board.columns, key=lambda c: c.position)
    if not cols:
        raise ToolError("This project has no columns")
    if column is None:
        return cols[0].id
    for c in cols:
        if c.name.casefold() == column.strip().casefold() or str(c.id) == column.strip():
            return c.id
    names = ", ".join(c.name for c in cols)
    raise ToolError(f"No column '{column}' in this project. Columns: {names}")


# ------------------------------------------------------------------ projects & tasks


@mcp.tool()
async def list_projects(ctx: Context, today: date | None = None) -> list[dict[str, Any]]:
    """List projects (kanban boards) with open / done / overdue task counts."""
    async with _session(ctx) as (db, user):
        boards = await dash.list_boards(today=today, user=user, db=db)
        return [b.model_dump(mode="json", exclude={"position"}) for b in boards]


@mcp.tool()
async def get_board(ctx: Context, project_id: int, include_done: bool = False) -> dict[str, Any]:
    """A project's columns and their tasks, in board order. Done columns are summarised
    (task count only) unless include_done is true."""
    async with _session(ctx) as (db, user):
        board = await dash.get_board(board_id=project_id, user=user, db=db)
        cols = []
        for c in sorted(board.columns, key=lambda c: c.position):
            tasks = sorted(c.tasks, key=lambda t: t.position)
            col: dict[str, Any] = {"id": c.id, "name": c.name, "is_done": c.is_done}
            if c.is_done and not include_done:
                col["task_count"] = len(tasks)
            else:
                col["tasks"] = [_task(t) for t in tasks]
            cols.append(col)
        return {"id": board.id, "name": board.name, "color": board.color, "columns": cols}


@mcp.tool()
async def create_project(ctx: Context, name: str, color: str = "violet") -> dict[str, Any]:
    """Create a project board with the default columns. Colors: blue, green, orange, red,
    violet, pink, teal, yellow, gray."""
    async with _session(ctx) as (db, user):
        board = await dash.create_board(body=BoardIn(name=name, color=color), user=user, db=db)
        return {"id": board.id, "name": board.name, "color": board.color}


@mcp.tool()
async def add_task(
    ctx: Context,
    project_id: int,
    title: str,
    column: str | None = None,
    description: str | None = None,
    priority: int = 0,
    due_date: date | None = None,
) -> dict[str, Any]:
    """Add a task to a project. `column` is a column name (e.g. "To do"); default: the first
    column (Backlog)."""
    async with _session(ctx) as (db, user):
        col_id = await _column_of(db, user, project_id, column)
        body = TaskIn(
            column_id=col_id,
            title=title,
            description=description,
            priority=priority,
            due_date=due_date,
        )
        return _task(await dash.create_task(body=body, user=user, db=db))


@mcp.tool()
async def update_task(
    ctx: Context,
    task_id: int,
    title: str | None = None,
    description: str | None = None,
    priority: int | None = None,
    due_date: date | None = None,
    clear_due_date: bool = False,
) -> dict[str, Any]:
    """Edit a task. Only the fields you pass change; clear_due_date removes the due date."""
    fields: dict[str, Any] = {
        k: v
        for k, v in {
            "title": title,
            "description": description,
            "priority": priority,
            "due_date": due_date,
        }.items()
        if v is not None
    }
    if clear_due_date:
        fields["due_date"] = None
    async with _session(ctx) as (db, user):
        body = TaskPatch(**fields)
        return _task(await dash.update_task(task_id=task_id, body=body, user=user, db=db))


@mcp.tool()
async def move_task(ctx: Context, task_id: int, column: str) -> dict[str, Any]:
    """Move a task to the end of another column of its project (by column name or id)."""
    async with _session(ctx) as (db, user):
        task = await dash._owned_task(db, task_id, user)
        src = await dash._owned_column(db, task.column_id, user)
        col_id = await _column_of(db, user, src.board_id, column)
        body = TaskMove(column_id=col_id)
        return _task(await dash.move_task(task_id=task_id, body=body, user=user, db=db))


@mcp.tool()
async def complete_task(ctx: Context, task_id: int) -> dict[str, Any]:
    """Mark a task done (moves it to its project's Done column)."""
    async with _session(ctx) as (db, user):
        return _task(await dash.complete_task(task_id=task_id, user=user, db=db))


@mcp.tool()
async def current_sprint(ctx: Context, day: date | None = None) -> dict[str, Any]:
    """This two-week sprint: number, dates, goal, days left, its tasks from every project
    (lane todo / doing / done), progress, planning day and the next sprint if it exists.
    Unfinished tasks roll over automatically."""
    async with _session(ctx) as (db, user):
        out = await spr.get_current(today=day, user=user, db=db)
        return out.model_dump(mode="json", exclude={"burndown"})


@mcp.tool()
async def plan_task(
    ctx: Context, task_id: int, target: Literal["current", "next", "backlog"] = "current"
) -> dict[str, Any]:
    """Put a task into the current sprint, the next one (planned ahead), or the backlog."""
    async with _session(ctx) as (db, user):
        body = spr.PlanIn(target=target)
        return _task(await spr.plan_task(task_id=task_id, body=body, today=None, user=user, db=db))


@mcp.tool()
async def set_sprint_goal(ctx: Context, goal: str) -> dict[str, Any]:
    """Set the goal of the current sprint."""
    async with _session(ctx) as (db, user):
        cur = await spr.current_sprint(db, user, date.today())
        out = await spr.update_sprint(
            sprint_id=cur.id, body=spr.SprintPatch(goal=goal), today=None, user=user, db=db
        )
        return out.model_dump(mode="json")


@mcp.tool()
async def delete_task(ctx: Context, task_id: int) -> str:
    """Delete a task permanently."""
    async with _session(ctx) as (db, user):
        await dash.delete_task(task_id=task_id, user=user, db=db)
        return "deleted"


@mcp.tool()
async def today(ctx: Context, day: date | None = None) -> dict[str, Any]:
    """The Today view: tasks due today or overdue, tasks in progress, and habits."""
    async with _session(ctx) as (db, user):
        out = await dash.today_summary(today=day, user=user, db=db)
        return out.model_dump(mode="json")


@mcp.tool()
async def my_availability(
    ctx: Context, start: date | None = None, days: int = 7, timezone: str | None = None
) -> dict[str, Any]:
    """Free time inside working hours (calendar events and routines such as school runs are
    busy) from `start` (default today) for `days` days, plus ready-to-paste text for a
    recruiter. Working hours and time zone come from the user's availability settings."""
    first = start or date.today()
    async with _session(ctx) as (db, user):
        out = await avail.compute(
            db, user, first, first + timedelta(days=max(1, min(days, 31)) - 1), timezone
        )
        return out.model_dump(mode="json")


# ------------------------------------------------------------------ quick to-dos


@mcp.tool()
async def list_todos(ctx: Context, include_done: bool = False) -> list[dict[str, Any]]:
    """Quick to-dos (the small checklist), newest first."""
    async with _session(ctx) as (db, user):
        todos = await dash.list_todos(user=user, db=db)
        return [_dump(t, TodoOut) for t in todos if include_done or not t.done]


@mcp.tool()
async def add_todo(ctx: Context, title: str) -> dict[str, Any]:
    """Add a quick to-do."""
    async with _session(ctx) as (db, user):
        t = await dash.create_todo(body=TodoIn(title=title), user=user, db=db)
        return _dump(t, TodoOut)


@mcp.tool()
async def set_todo_done(ctx: Context, todo_id: int, done: bool = True) -> dict[str, Any]:
    """Tick (or untick) a quick to-do."""
    async with _session(ctx) as (db, user):
        t = await dash.update_todo(todo_id=todo_id, body=TodoPatch(done=done), user=user, db=db)
        return _dump(t, TodoOut)


@mcp.tool()
async def delete_todo(ctx: Context, todo_id: int) -> str:
    """Delete a quick to-do."""
    async with _session(ctx) as (db, user):
        await dash.delete_todo(todo_id=todo_id, user=user, db=db)
        return "deleted"


# ------------------------------------------------------------------ phone reminders


@mcp.tool()
async def list_reminders(ctx: Context) -> list[dict[str, Any]]:
    """Push reminders to the user's phone (e.g. "Time for bed" at 22:30 every day)."""
    async with _session(ctx) as (db, user):
        rows = await rem.list_reminders(user=user, db=db)
        return [rem.ReminderOut.model_validate(r).model_dump(mode="json") for r in rows]


@mcp.tool()
async def add_reminder(
    ctx: Context,
    title: str,
    at: str,
    days: list[int] | None = None,
    on_date: date | None = None,
    body: str | None = None,
) -> dict[str, Any]:
    """Add a phone push reminder at local time `at` ("HH:MM", 24h). Weekly on `days`
    (ISO 1=Mon … 7=Sun; default every day), or once on `on_date`."""
    try:
        hh, mm = (int(x) for x in at.strip().split(":")[:2])
        when = time(hh, mm)
    except ValueError as e:
        raise ToolError("at must be HH:MM, e.g. 22:30") from e
    async with _session(ctx) as (db, user):
        payload = rem.ReminderIn(
            title=title,
            body=body,
            at=when,
            days=days if days is not None else (list(rem.EVERY_DAY) if on_date is None else []),
            on_date=on_date,
        )
        r = await rem.create_reminder(body=payload, user=user, db=db)
        return rem.ReminderOut.model_validate(r).model_dump(mode="json")


@mcp.tool()
async def delete_reminder(ctx: Context, reminder_id: int) -> str:
    """Delete a phone reminder."""
    async with _session(ctx) as (db, user):
        await rem.delete_reminder(rid=reminder_id, user=user, db=db)
        return "deleted"


# ------------------------------------------------------------------ education

LearnKind = Literal["course", "book", "video", "article", "docs", "lab", "other"]
LearnStatus = Literal["shelf", "backlog", "in_progress", "done"]
LearnUnit = Literal["%", "pages", "lessons", "chapters", "hours", "videos"]


@mcp.tool()
async def list_learning(
    ctx: Context, status: LearnStatus | None = None, category: str | None = None
) -> list[dict[str, Any]]:
    """Learning resources on the Education board (courses, books, videos...) with progress:
    `percent` done, or `progress` of `total` in `unit` (e.g. page 120 of 320)."""
    async with _session(ctx) as (db, user):
        rows = await edu.list_resources(user=user, db=db)
        return [
            r.model_dump(mode="json")
            for r in rows
            if (status is None or r.status == status)
            and (category is None or (r.category or "").lower() == category.lower())
        ]


@mcp.tool()
async def add_learning_resource(
    ctx: Context,
    title: str,
    kind: LearnKind = "course",
    category: str | None = None,
    platform: str | None = None,
    url: str | None = None,
    author: str | None = None,
    unit: LearnUnit = "%",
    total: float | None = None,
    notes: str | None = None,
    status: LearnStatus = "backlog",
) -> dict[str, Any]:
    """Add a course, book or other study resource to the Education board. Courses track
    percent (unit "%"); for a book use unit "pages" and total = number of pages.
    `category` is the topic (Kubernetes, AWS...); `platform` is where it lives
    (Udemy, KodeKloud...)."""
    async with _session(ctx) as (db, user):
        try:
            body = edu.ResourceIn(
                title=title,
                kind=kind,
                category=category,
                platform=platform,
                url=url,  # type: ignore[arg-type]
                author=author,
                unit=unit,
                total=total,
                notes=notes,
                status=status,
            )
        except ValueError as e:
            raise ToolError(str(e)) from e
        r = await edu.create_resource(body=body, user=user, db=db)
        return r.model_dump(mode="json")


@mcp.tool()
async def update_learning_progress(ctx: Context, resource_id: int, value: float) -> dict[str, Any]:
    """Set where the user is now: percent for courses, page number for books, etc.
    Reaching the total moves it to Done; the first progress moves it to In progress."""
    async with _session(ctx) as (db, user):
        body = edu.ProgressIn(value=value)
        r = await edu.set_progress(rid=resource_id, body=body, user=user, db=db)
        return r.model_dump(mode="json")


# ------------------------------------------------------------------ certifications

CertStatus = Literal["planned", "preparing", "passed"]
StepKind = Literal["course", "mock", "simulator", "practice", "lab", "book", "exam", "other"]
Template = Literal["kubestronaut", "aws", "terraform"]


def _cert_brief(c: crt.CertOut) -> dict[str, Any]:
    d = c.model_dump(mode="json")
    d.pop("position", None)
    d.pop("color", None)
    d.pop("image_url", None)
    return d


async def _path_id(db: AsyncSession, user: User, roadmap: str | int | None) -> int | None:
    """A roadmap by id or (case-insensitive) name."""
    if roadmap is None or roadmap == "":
        return None
    rows = list(await db.scalars(select(crt.CertPath).where(crt.CertPath.user_id == user.id)))
    for p in rows:
        if (
            str(p.id) == str(roadmap).strip()
            or p.name.casefold() == str(roadmap).strip().casefold()
        ):
            return p.id
    names = ", ".join(p.name for p in rows) or "none yet"
    raise ToolError(f"No roadmap '{roadmap}'. Roadmaps: {names}")


@mcp.tool()
async def list_certifications(ctx: Context, day: date | None = None) -> dict[str, Any]:
    """Certifications: roadmaps (exams in order, with `passed` of `total`), every
    certification with its state (planned, preparing, active, expiring within 90 days,
    expired), dates and preparation steps, and counts. `days_left` is days to expiry for a
    passed exam, or to the exam date for one being prepared."""
    async with _session(ctx) as (db, user):
        b = await crt.board(today=day, user=user, db=db)
        by_id = {c.id: c for c in b.certs}
        return {
            "stats": b.stats.model_dump(),
            "roadmaps": [
                {
                    "id": p.id,
                    "name": p.name,
                    "passed": p.passed,
                    "total": p.total,
                    "exams": [by_id[i].code or by_id[i].name for i in p.cert_ids],
                }
                for p in b.paths
            ],
            "certifications": [_cert_brief(c) for c in b.certs],
        }


@mcp.tool()
async def add_certification(
    ctx: Context,
    name: str,
    code: str | None = None,
    issuer: str | None = None,
    status: CertStatus = "passed",
    passed_on: date | None = None,
    expires_on: date | None = None,
    valid_months: int | None = None,
    exam_date: date | None = None,
    credential_id: str | None = None,
    credential_url: str | None = None,
    badge_image_url: str | None = None,
    roadmap: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    """Add a certification the user holds (status "passed", with passed_on and either
    expires_on or valid_months, e.g. 24 for CNCF, 36 for AWS) or one they're going for
    ("planned" / "preparing", optionally with exam_date). `roadmap` puts it at the end of a
    roadmap, by name or id."""
    async with _session(ctx) as (db, user):
        try:
            body = crt.CertIn(
                name=name,
                code=code,
                issuer=issuer,
                status=status,
                passed_on=passed_on,
                expires_on=expires_on,
                valid_months=valid_months,
                target_date=exam_date,
                credential_id=credential_id,
                credential_url=credential_url,  # type: ignore[arg-type]
                image_url=badge_image_url,  # type: ignore[arg-type]
                path_id=await _path_id(db, user, roadmap),
                notes=notes,
            )
        except ValueError as e:
            raise ToolError(str(e)) from e
        if expires_on is None:
            body.model_fields_set.discard("expires_on")
        return _cert_brief(await crt.create_cert(body=body, today=None, user=user, db=db))


@mcp.tool()
async def update_certification(
    ctx: Context,
    cert_id: int,
    name: str | None = None,
    code: str | None = None,
    issuer: str | None = None,
    status: CertStatus | None = None,
    passed_on: date | None = None,
    expires_on: date | None = None,
    valid_months: int | None = None,
    exam_date: date | None = None,
    credential_id: str | None = None,
    credential_url: str | None = None,
    badge_image_url: str | None = None,
    roadmap: str | None = None,
    notes: str | None = None,
) -> dict[str, Any]:
    """Change a certification; only the fields given change. Mark an exam passed with
    status="passed" and passed_on (the expiry follows from valid_months unless expires_on
    is given). Set exam_date when the exam is booked. `roadmap` moves it to a roadmap."""
    given = {
        "name": name,
        "code": code,
        "issuer": issuer,
        "status": status,
        "passed_on": passed_on,
        "expires_on": expires_on,
        "valid_months": valid_months,
        "target_date": exam_date,
        "credential_id": credential_id,
        "credential_url": credential_url,
        "image_url": badge_image_url,
        "notes": notes,
    }
    async with _session(ctx) as (db, user):
        fields: dict[str, Any] = {k: v for k, v in given.items() if v is not None}
        if roadmap is not None:
            fields["path_id"] = await _path_id(db, user, roadmap)
        try:
            body = crt.CertPatch.model_validate(fields)
        except ValueError as e:
            raise ToolError(str(e)) from e
        out = await crt.update_cert(cert_id=cert_id, body=body, today=None, user=user, db=db)
        return _cert_brief(out)


@mcp.tool()
async def delete_certification(ctx: Context, cert_id: int) -> str:
    """Delete a certification and its steps."""
    async with _session(ctx) as (db, user):
        await crt.delete_cert(cert_id=cert_id, user=user, db=db)
        return "deleted"


@mcp.tool()
async def add_cert_step(
    ctx: Context, cert_id: int, title: str, kind: StepKind = "other", url: str | None = None
) -> dict[str, Any]:
    """Add a preparation step at the end of a certification's roadmap, e.g. a course
    (kind "course"), mock exams ("mock"), the killer.sh simulator ("simulator")."""
    async with _session(ctx) as (db, user):
        try:
            body = crt.StepIn(title=title, kind=kind, url=url)  # type: ignore[arg-type]
        except ValueError as e:
            raise ToolError(str(e)) from e
        out = await crt.add_step(cert_id=cert_id, body=body, user=user, db=db)
        return out.model_dump(mode="json")


@mcp.tool()
async def set_cert_step_done(ctx: Context, step_id: int, done: bool = True) -> dict[str, Any]:
    """Tick a preparation step off (or undo it). The first step done marks the exam as
    being prepared."""
    async with _session(ctx) as (db, user):
        body = crt.StepPatch(done=done)
        out = await crt.update_step(step_id=step_id, body=body, today=None, user=user, db=db)
        return out.model_dump(mode="json")


@mcp.tool()
async def delete_cert_step(ctx: Context, step_id: int) -> str:
    async with _session(ctx) as (db, user):
        await crt.delete_step(step_id=step_id, user=user, db=db)
        return "deleted"


@mcp.tool()
async def start_roadmap(
    ctx: Context, template: Template | None = None, name: str | None = None
) -> dict[str, Any]:
    """Start a certification roadmap: from a template (kubestronaut: KCNA, KCSA, CKAD, CKA,
    CKS; aws: CLF, SAA, SOA, DOP; terraform), which adds the exams in order with
    preparation steps, or an empty one with your `name`. Exams the user already has with
    the same code join the roadmap."""
    async with _session(ctx) as (db, user):
        if template:
            p = await crt.apply_template(key=template, user=user, db=db)
        elif name and name.strip():
            p = await crt.create_path(body=crt.PathIn(name=name.strip()), user=user, db=db)
        else:
            raise ToolError("Give a template or a name")
        return {"id": p.id, "name": p.name}


@mcp.tool()
async def order_roadmap(ctx: Context, roadmap: str, cert_ids: list[int]) -> str:
    """Set the order of a roadmap's exams (cert ids, first to last)."""
    async with _session(ctx) as (db, user):
        pid = await _path_id(db, user, roadmap)
        assert pid is not None
        await crt.order_path(path_id=pid, body=crt.OrderIn(ids=cert_ids), user=user, db=db)
        return "ok"


# ------------------------------------------------------------------ family & shopping


async def _store(db: AsyncSession, owner: User, store: str | None) -> int | None:
    """A store by name (case-insensitive) or id; None means "anywhere"."""
    if store is None or not store.strip():
        return None
    rows = await shop._stores(db, owner)
    key = store.strip().casefold()
    for st in rows:
        if str(st.id) == key or st.name.casefold() == key:
            return st.id
    names = ", ".join(st.name for st in rows)
    raise ToolError(f"No store '{store}'. Stores: {names} (add_shopping_store adds one)")


@mcp.tool()
async def family(ctx: Context) -> dict[str, Any]:
    """Who is in the household, who the signed-in person is, and what is shared."""
    from app.auth.household import get_household

    async with _session(ctx) as (db, user):
        return (await get_household(user=user, db=db)).model_dump(mode="json")


@mcp.tool()
async def family_schedule(
    ctx: Context, start: date | None = None, days: int = 7
) -> list[dict[str, Any]]:
    """The other household members' calendar events (read-only) from `start` (default
    today) for `days` days (max 31)."""
    async with _session(ctx) as (db, user):
        day = start or date.today()
        lo = datetime.combine(day, time.min, tzinfo=UTC)
        hi = lo + timedelta(days=max(1, min(days, 31)))
        out = await cal.partner_events(start=lo, end=hi, user=user, db=db)
        return [p.model_dump(mode="json") for p in out]


@mcp.tool()
async def shopping_list(ctx: Context, include_bought: bool = False) -> dict[str, Any]:
    """The shared shopping list: items to buy grouped by store (plus "Anywhere"), with
    quantity and note; `include_bought` adds the bought ones."""
    async with _session(ctx) as (db, user):
        owner = await household_owner(db, user)
        lst = await shop.get_list(owner=owner, db=db)
        names = {st.id: st.name for st in lst.stores}
        groups: dict[str, list[dict[str, Any]]] = {st.name: [] for st in lst.stores}
        groups["Anywhere"] = []
        bought = []
        for i in lst.items:
            d = {"id": i.id, "name": i.name, "qty": i.qty, "note": i.note}
            if i.done:
                bought.append(d)
            else:
                groups[names.get(i.store_id or -1, "Anywhere")].append(d)
        out: dict[str, Any] = {"to_buy": {k: v for k, v in groups.items() if v}}
        if include_bought:
            out["bought"] = bought
        return out


@mcp.tool()
async def add_shopping_items(
    ctx: Context, items: list[str], store: str | None = None, qty: str | None = None
) -> list[dict[str, Any]]:
    """Add items to the shared shopping list, e.g. ["milk", "eggs"], at a store (Costco,
    H-E-B, Target... by name) or anywhere. `qty` applies to every item ("2", "1 gal").
    An item already on the list (or bought before) comes back instead of a duplicate."""
    async with _session(ctx) as (db, user):
        owner = await household_owner(db, user)
        sid = await _store(db, owner, store)
        out = []
        for name in items:
            if not name.strip():
                continue
            body = shop.ItemIn(name=name.strip()[:200], qty=qty, store_id=sid)
            it = await shop.add_item(body=body, owner=owner, me=user, db=db)
            out.append(_dump(it, shop.ItemOut))
        return out


@mcp.tool()
async def update_shopping_item(
    ctx: Context,
    item_id: int,
    bought: bool | None = None,
    name: str | None = None,
    qty: str | None = None,
    note: str | None = None,
    store: str | None = None,
) -> dict[str, Any]:
    """Mark an item bought (or back to buy), rename it, change quantity, note or store."""
    async with _session(ctx) as (db, user):
        owner = await household_owner(db, user)
        fields: dict[str, Any] = {
            k: v for k, v in {"name": name, "qty": qty, "note": note}.items() if v is not None
        }
        if bought is not None:
            fields["done"] = bought
        if store is not None:
            fields["store_id"] = await _store(db, owner, store)
        body = shop.ItemPatch.model_validate(fields)
        it = await shop.update_item(item_id=item_id, body=body, owner=owner, db=db)
        return _dump(it, shop.ItemOut)


@mcp.tool()
async def remove_shopping_item(ctx: Context, item_id: int) -> str:
    async with _session(ctx) as (db, user):
        await shop.delete_item(item_id=item_id, owner=await household_owner(db, user), db=db)
        return "deleted"


@mcp.tool()
async def clear_bought_items(ctx: Context, store: str | None = None) -> str:
    """Delete the bought items, of one store or all."""
    async with _session(ctx) as (db, user):
        owner = await household_owner(db, user)
        body = shop.ClearIn(store_id=await _store(db, owner, store))
        await shop.clear_bought(body=body, owner=owner, db=db)
        return "cleared"


@mcp.tool()
async def add_shopping_store(ctx: Context, name: str, color: str = "blue") -> dict[str, Any]:
    """Add a store to the shopping list (e.g. Walmart, Trader Joe's)."""
    async with _session(ctx) as (db, user):
        owner = await household_owner(db, user)
        st = await shop.add_store(body=shop.StoreIn(name=name, color=color), owner=owner, db=db)
        return _dump(st, shop.StoreOut)


# ------------------------------------------------------------------ finance

Currency = Literal["USD", "KZT"]
FinCategory = Literal[
    "housing",
    "utilities",
    "groceries",
    "eating_out",
    "transport",
    "subscriptions",
    "health",
    "education",
    "kids",
    "shopping",
    "travel",
    "entertainment",
    "gifts",
    "other",
    "salary",
    "freelance",
    "bonus",
    "refund",
    "investment",
]


@mcp.tool()
async def add_expense(
    ctx: Context,
    title: str,
    amount: float,
    currency: Currency = "KZT",
    category: FinCategory = "other",
    spent_on: date | None = None,
    notes: str | None = None,
    kind: Literal["expense", "income"] = "expense",
) -> dict[str, Any]:
    """Log an expense, or income with kind="income" (categories salary, freelance, bonus,
    refund, investment, gifts, other). currency USD or KZT (tenge, ₸): dollars and tenge
    are separate wallets, never mixed. spent_on defaults to today. Rent goes to housing;
    phone, internet, electricity to utilities."""
    async with _session(ctx) as (db, user):
        try:
            body = fin.ExpenseIn(
                kind=kind,
                title=title,
                amount=round(amount, 2),  # type: ignore[arg-type]
                currency=currency,
                category=category,
                spent_on=spent_on,
                notes=notes,
            )
        except ValueError as e:
            raise ToolError(str(e)) from e
        return _dump(
            await fin.create_expense(
                body=body, user=await household_owner(db, user), me=user, db=db
            ),
            fin.ExpenseOut,
        )


@mcp.tool()
async def list_expenses(
    ctx: Context, month: str | None = None, currency: Currency | None = None
) -> list[dict[str, Any]]:
    """Expenses and income (`kind`) of a month (YYYY-MM, default this month), newest first,
    optionally one currency only."""
    async with _session(ctx) as (db, user):
        rows = await fin.list_expenses(
            month=month or date.today().strftime("%Y-%m"),
            currency=currency,
            kind=None,
            user=await household_owner(db, user),
            db=db,
        )
        return [_dump(e, fin.ExpenseOut) for e in rows]


@mcp.tool()
async def finance_summary(
    ctx: Context, month: str | None = None, currency: Currency = "KZT"
) -> dict[str, Any]:
    """One wallet (USD or KZT, never converted) for a month (YYYY-MM, default this month):
    income, spending, balance, by category, the last 6 months, recurring payments in that
    currency and those due in the next 14 days, plus today's USD→KZT rate. Call it once
    per currency for the full picture."""
    async with _session(ctx) as (db, user):
        out = await fin.summary(
            month=month, currency=currency, user=await household_owner(db, user), db=db
        )
        return out.model_dump(mode="json")


@mcp.tool()
async def list_recurring_payments(ctx: Context) -> list[dict[str, Any]]:
    """Subscriptions, rent and other recurring payments with amount, period and next due."""
    async with _session(ctx) as (db, user):
        rows = await fin.list_subscriptions(user=await household_owner(db, user), db=db)
        return [r.model_dump(mode="json") for r in rows]


@mcp.tool()
async def add_recurring_payment(
    ctx: Context,
    name: str,
    amount: float,
    next_due: date,
    currency: Currency = "USD",
    period: Literal["weekly", "monthly", "yearly"] = "monthly",
    category: FinCategory = "subscriptions",
) -> dict[str, Any]:
    """Add a subscription or other recurring payment (rent: category housing)."""
    async with _session(ctx) as (db, user):
        try:
            body = fin.RecurringIn(
                name=name,
                amount=round(amount, 2),  # type: ignore[arg-type]
                currency=currency,
                period=period,
                category=category,
                next_due=next_due,
            )
        except ValueError as e:
            raise ToolError(str(e)) from e
        out = await fin.create_subscription(body=body, user=await household_owner(db, user), db=db)
        return out.model_dump(mode="json")


# ------------------------------------------------------------------ job applications

AppStatus = Literal["applied", "interview", "offer", "rejected", "withdrawn"]


def _app(a: Any) -> dict[str, Any]:
    d = _dump(a, apps.ApplicationOut)
    for k in ("created_at", "updated_at", "source"):
        d.pop(k, None)
    return d


@mcp.tool()
async def list_applications(
    ctx: Context,
    status: AppStatus | None = None,
    search: str | None = None,
    include_archived: bool = False,
    limit: int = 50,
) -> dict[str, Any]:
    """Job applications, newest first. Filter by status and/or a company/title substring."""
    async with _session(ctx) as (db, user):
        rows = await apps.list_applications(user=user, db=db)
        q = (search or "").casefold()
        hits = [
            a
            for a in rows
            if (include_archived or not a.archived)
            and (status is None or a.status == status)
            and (not q or q in a.company.casefold() or q in a.title.casefold())
        ]
        return {"total": len(hits), "items": [_app(a) for a in hits[: max(1, limit)]]}


@mcp.tool()
async def add_application(
    ctx: Context,
    company: str,
    title: str,
    url: str | None = None,
    location: str | None = None,
    work_model: str | None = None,
    salary: str | None = None,
    applied_on: date | None = None,
    status: AppStatus = "applied",
    notes: str | None = None,
) -> dict[str, Any]:
    """Add a job application. Status interview/offer also creates the interview card."""
    async with _session(ctx) as (db, user):
        body = apps.ApplicationIn(
            company=company,
            title=title,
            url=url,
            location=location,
            work_model=work_model,
            salary=salary,
            applied_on=applied_on or date.today(),
            status=status,
            notes=notes,
        )
        return _app(await apps.create_application(body=body, user=user, db=db))


@mcp.tool()
async def update_application(
    ctx: Context,
    application_id: int,
    status: AppStatus | None = None,
    notes: str | None = None,
    archived: bool | None = None,
) -> dict[str, Any]:
    """Change an application's status, notes or archived flag. Moving to interview/offer
    creates the interview card with an AI company brief (if there is none yet)."""
    fields: dict[str, Any] = {
        k: v
        for k, v in {"status": status, "notes": notes, "archived": archived}.items()
        if v is not None
    }
    async with _session(ctx) as (db, user):
        body = apps.ApplicationPatch(**fields)
        a = await apps.update_application(aid=application_id, body=body, user=user, db=db)
        return _app(a)


# ------------------------------------------------------------------ interviews

Stage = Literal["screening", "hiring_manager", "technical", "behavioral", "final", "offer"]


@mcp.tool()
async def list_interviews(ctx: Context, active_only: bool = True) -> list[dict[str, Any]]:
    """Interview processes (one card per company/role) with their rounds, without the long
    AI texts. Use get_interview for the brief and round prep."""
    async with _session(ctx) as (db, user):
        rows = await iv.list_processes(user=user, db=db)
        out = []
        for p in rows:
            if active_only and p["outcome"] != "active":
                continue
            out.append(
                {
                    "id": p["id"],
                    "company": p["company"],
                    "role": p["role"],
                    "stage": p["stage"],
                    "outcome": p["outcome"],
                    "next_step": p["next_step"],
                    "next_step_at": p["next_step_at"] and p["next_step_at"].isoformat(),
                    "brief_status": p["brief_status"],
                    "rounds": [
                        {
                            "id": r.id,
                            "stage": r.stage,
                            "title": r.title,
                            "scheduled_at": r.scheduled_at and r.scheduled_at.isoformat(),
                            "result": r.result,
                        }
                        for r in p["rounds"]
                    ],
                }
            )
        return out


@mcp.tool()
async def get_interview(ctx: Context, interview_id: int) -> dict[str, Any]:
    """Full interview card: job details, AI company brief, rounds with their AI prep."""
    async with _session(ctx) as (db, user):
        p = await iv.get_process(pid=interview_id, user=user, db=db)
        return iv.ProcessOut.model_validate(p).model_dump(mode="json")


@mcp.tool()
async def add_interview_round(
    ctx: Context,
    interview_id: int,
    stage: Stage,
    title: str,
    scheduled_at: datetime | None = None,
    interviewers: str | None = None,
    notes: str | None = None,
    generate_prep: bool = True,
) -> dict[str, Any]:
    """Add a round (e.g. technical interview on a date) to an interview card. With
    generate_prep the app researches and writes a prep guide for it in the background."""
    if scheduled_at is not None and scheduled_at.tzinfo is None:
        scheduled_at = scheduled_at.replace(tzinfo=UTC)
    async with _session(ctx) as (db, user):
        body = iv.RoundIn(
            stage=stage,
            title=title,
            scheduled_at=scheduled_at,
            interviewers=interviewers,
            notes=notes,
        )
        p = await iv.add_round(pid=interview_id, body=body, prep=generate_prep, user=user, db=db)
        return iv.ProcessOut.model_validate(p).model_dump(
            mode="json", exclude={"brief", "brief_sources", "job_description"}
        )


# ------------------------------------------------------------------ HTTP app + auth


def _build_http_app() -> ASGIApp:
    # Each call makes a fresh session manager (it can run only once): see session_manager_run
    return mcp.streamable_http_app(
        streamable_http_path="/",
        stateless_http=True,
        json_response=True,
        # Auth is a bearer token, and the app is only reachable on the tailnet/LAN
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False),
    )


async def _user_for(token: str) -> int | None:
    async with SessionLocal() as db:
        row = await db.scalar(select(ApiToken).where(ApiToken.token_hash == hash_token(token)))
        if row is None:
            return None
        user = await db.get(User, row.user_id)
        # Same allowlist as the cookie login: changing ALLOWED_EMAIL or removing a household
        # member revokes their tokens
        if user is None or not await is_allowed(db, user.email):
            return None
        now = datetime.now(UTC)
        if row.last_used_at is None or (now - row.last_used_at).total_seconds() > 60:
            row.last_used_at = now
            await db.commit()
        return user.id


class McpAuthApp:
    """Checks the bearer token, then hands the request to the MCP transport."""

    def __init__(self, app: ASGIApp, lookup: Callable[[str], Awaitable[int | None]]):
        self.app = app
        self.lookup = lookup

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        auth = dict(scope.get("headers") or []).get(b"authorization", b"").decode()
        scheme, _, token = auth.partition(" ")
        uid = await self.lookup(token.strip()) if scheme.lower() == "bearer" and token else None
        if uid is None:
            resp = JSONResponse(
                {"error": "invalid_token", "detail": "Send Authorization: Bearer <LifeOS token>"},
                status_code=401,
                headers={"WWW-Authenticate": 'Bearer realm="lifeos"'},
            )
            await resp(scope, receive, send)
            return
        # The MCP app routes on its own path ("/"), whatever the outer mount is
        inner = dict(scope, path="/", raw_path=b"/", root_path=scope.get("root_path", ""))
        inner[USER_KEY] = uid
        await self.app(inner, receive, send)


asgi_app = McpAuthApp(_build_http_app(), _user_for)


@asynccontextmanager
async def session_manager_run() -> AsyncIterator[None]:
    """Run the MCP transport for the app's lifetime (FastAPI lifespan; tests)."""
    asgi_app.app = _build_http_app()
    async with mcp.session_manager.run():
        yield
