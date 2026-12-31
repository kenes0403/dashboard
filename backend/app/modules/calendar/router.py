"""LifeOS calendar: its own events, synced both ways with Google Calendar.

Events live in LifeOS's DB, so the calendar works without Google. When Google is connected,
events can belong to a Google calendar; edits are pushed by the worker (`calendar.sync`)
and Google's changes are pulled every few minutes. See sync.py.
"""

import logging
from datetime import UTC, date, datetime, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from procrastinate.exceptions import AlreadyEnqueued
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.calendar import sync
from app.modules.calendar.models import CalendarEvent
from app.modules.google import client as google
from app.modules.google.models import GoogleAccount

log = logging.getLogger("app.calendar")

router = APIRouter(prefix="/calendar", tags=["calendar"])

LIFEOS = "lifeos"  # calendar id of events that live only in LifeOS
LIFEOS_COLOR = "violet"


class CalendarOut(BaseModel):
    id: str
    name: str
    color: str  # palette token (LifeOS) or #hex (Google)
    primary: bool
    writable: bool
    shown: bool
    google: bool


class SelectionIn(BaseModel):
    ids: list[str] = Field(max_length=50)


class CalEventOut(BaseModel):
    id: int
    calendar_id: str
    title: str
    description: str | None
    start: str  # RFC 3339 date-time, or YYYY-MM-DD for all-day events
    end: str  # exclusive date for all-day events
    all_day: bool
    location: str | None
    url: str | None  # open in Google Calendar
    meet_url: str | None
    color: str
    editable: bool
    sync: Literal["local", "pending", "synced"]


class CalEventIn(BaseModel):
    calendar_id: str = LIFEOS
    title: str = Field(min_length=1, max_length=300)
    all_day: bool = False
    # timed: aware datetimes; all-day: dates, end_date inclusive
    start: datetime | None = None
    end: datetime | None = None
    start_date: date | None = None
    end_date: date | None = None
    description: str | None = Field(default=None, max_length=8000)
    location: str | None = Field(default=None, max_length=1000)
    color: str | None = Field(default=None, max_length=20)


class CalEventPatch(BaseModel):
    calendar_id: str | None = None
    title: str | None = Field(default=None, min_length=1, max_length=300)
    all_day: bool | None = None
    start: datetime | None = None
    end: datetime | None = None
    start_date: date | None = None
    end_date: date | None = None
    description: str | None = Field(default=None, max_length=8000)
    location: str | None = Field(default=None, max_length=1000)
    color: str | None = Field(default=None, max_length=20)


class SyncStatus(BaseModel):
    connected: bool
    last_synced_at: datetime | None
    error: str | None
    pending: int  # local changes not in Google yet


# ------------------------------------------------------------------ helpers


async def _account(db: AsyncSession, user: User) -> GoogleAccount | None:
    acc = await db.get(GoogleAccount, user.id)
    return acc if acc is not None and google.has_calendar(acc.scopes) else None


def _google_cals(acc: GoogleAccount | None) -> list[dict]:
    return (acc.calendars_cache or []) if acc else []


async def _defer_sync(user_id: int) -> None:
    from app.tasks import calendar_sync

    try:
        await calendar_sync.configure(queueing_lock=f"calendar_sync:{user_id}").defer_async(
            user_id=user_id
        )
    except AlreadyEnqueued:
        pass  # a pass is already queued and will pick this change up
    except Exception:  # the periodic pass will catch up
        log.exception("could not queue a calendar sync")


def _event_out(ev: CalendarEvent, colors: dict[str, str]) -> CalEventOut:
    if ev.all_day:
        assert ev.start_date and ev.end_date
        start, end = ev.start_date.isoformat(), ev.end_date.isoformat()
    else:
        assert ev.start_at and ev.end_at
        start, end = ev.start_at.isoformat(), ev.end_at.isoformat()
    gcal = ev.google_calendar_id
    return CalEventOut(
        id=ev.id,
        calendar_id=gcal or LIFEOS,
        title=ev.title,
        description=ev.description,
        start=start,
        end=end,
        all_day=ev.all_day,
        location=ev.location,
        url=ev.html_link,
        meet_url=ev.meet_url,
        color=(colors.get(gcal, sync.DEFAULT_GOOGLE_COLOR) if gcal else ev.color or LIFEOS_COLOR),
        editable=ev.editable,
        sync="local" if not gcal else "pending" if ev.dirty else "synced",
    )


def _colors(acc: GoogleAccount | None) -> dict[str, str]:
    return {c["id"]: c["color"] for c in _google_cals(acc)}


def _set_timing(
    ev: CalendarEvent,
    all_day: bool,
    start: datetime | None,
    end: datetime | None,
    start_date: date | None,
    end_date: date | None,
) -> None:
    if all_day:
        if not start_date:
            raise HTTPException(422, "start_date is required for all-day events")
        last = end_date or start_date
        if last < start_date:
            raise HTTPException(422, "end_date is before start_date")
        ev.all_day, ev.start_date, ev.end_date = True, start_date, last + timedelta(days=1)
        ev.start_at = ev.end_at = None
    else:
        if not (start and end) or start.tzinfo is None or end.tzinfo is None:
            raise HTTPException(422, "start and end with a time zone are required")
        if end <= start:
            raise HTTPException(422, "end must be after start")
        ev.all_day, ev.start_at, ev.end_at = False, start, end
        ev.start_date = ev.end_date = None


def _target(acc: GoogleAccount | None, calendar_id: str) -> str | None:
    """Validate a calendar to put an event in; None means LifeOS only."""
    if calendar_id == LIFEOS:
        return None
    cals = _google_cals(acc)
    if acc is None:
        raise HTTPException(409, "Google Calendar is not connected")
    cal = next(
        (c for c in cals if c["id"] == calendar_id or (calendar_id == "primary" and c["primary"])),
        None,
    )
    if cal is None:
        raise HTTPException(404, "Calendar not found")
    if not cal["writable"]:
        raise HTTPException(403, "This calendar is read-only")
    return str(cal["id"])


async def _owned(db: AsyncSession, user: User, event_id: int) -> CalendarEvent:
    # row lock: waits for a running sync pass, then sees its Google ids
    ev = await db.get(CalendarEvent, event_id, with_for_update=True)
    if ev is None or ev.user_id != user.id or ev.deleted:
        raise HTTPException(404, "Event not found")
    return ev


async def _status(db: AsyncSession, user: User) -> SyncStatus:
    acc = await _account(db, user)
    pending = (
        await db.execute(
            select(func.count()).where(
                CalendarEvent.user_id == user.id,
                CalendarEvent.google_calendar_id.is_not(None),
                or_(CalendarEvent.dirty, CalendarEvent.deleted),
            )
        )
    ).scalar_one()
    return SyncStatus(
        connected=acc is not None,
        last_synced_at=acc.last_synced_at if acc else None,
        error=acc.sync_error if acc else None,
        pending=pending,
    )


# ------------------------------------------------------------------ calendars


@router.get("/calendars", response_model=list[CalendarOut])
async def calendars(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[CalendarOut]:
    acc = await _account(db, user)
    cals = _google_cals(acc)
    shown = sync.shown_ids(acc, cals) if acc else set()
    out = [
        CalendarOut(
            id=LIFEOS,
            name="LifeOS",
            color=LIFEOS_COLOR,
            primary=not acc,
            writable=True,
            shown=True,
            google=False,
        )
    ]
    google_out = [
        CalendarOut(
            id=c["id"],
            name=c["name"],
            color=c["color"],
            primary=c["primary"],
            writable=c["writable"],
            shown=c["id"] in shown,
            google=True,
        )
        for c in cals
    ]
    return out + sorted(google_out, key=lambda c: (not c.primary, c.name.lower()))


@router.put("/selection", status_code=204)
async def select_calendars(
    body: SelectionIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    acc = await _account(db, user)
    if acc is None:
        raise HTTPException(409, "Google Calendar is not connected")
    acc.calendar_ids = [i for i in dict.fromkeys(body.ids) if i != LIFEOS]
    await db.commit()
    await sync.sync_user(db, user.id)  # show/hide right away
    return Response(status_code=204)


# ------------------------------------------------------------------ sync


@router.get("/sync", response_model=SyncStatus)
async def sync_status(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> SyncStatus:
    return await _status(db, user)


@router.post("/sync", response_model=SyncStatus)
async def sync_now(
    max_age: int = 0,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> SyncStatus:
    """Sync with Google now; with max_age (seconds), only if the last pass is older."""
    acc = await _account(db, user)
    if acc is not None:
        fresh = acc.last_synced_at and datetime.now(UTC) - acc.last_synced_at < timedelta(
            seconds=max_age
        )
        if not fresh or acc.sync_error:
            await sync.sync_user(db, user.id)
    return await _status(db, user)


# ------------------------------------------------------------------ events


@router.get("/events", response_model=list[CalEventOut])
async def events(
    start: datetime,
    end: datetime,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[CalEventOut]:
    if start.tzinfo is None or end.tzinfo is None:
        raise HTTPException(422, "start and end need a time zone offset")
    if (end - start).days > 62:
        raise HTTPException(422, "range is limited to 62 days")
    acc = await _account(db, user)
    rows = (
        await db.execute(
            select(CalendarEvent).where(
                CalendarEvent.user_id == user.id,
                CalendarEvent.deleted.is_(False),
                or_(
                    and_(
                        CalendarEvent.all_day.is_(False),
                        CalendarEvent.start_at < end,
                        CalendarEvent.end_at > start,
                    ),
                    and_(
                        CalendarEvent.all_day.is_(True),
                        CalendarEvent.start_date < end.date() + timedelta(days=1),
                        CalendarEvent.end_date > start.date(),
                    ),
                ),
            )
        )
    ).scalars()
    colors = _colors(acc)
    out = [_event_out(ev, colors) for ev in rows]
    return sorted(out, key=lambda e: (e.start[:10], not e.all_day, e.start, e.title))


@router.post("/events", response_model=CalEventOut, status_code=201)
async def create_event(
    body: CalEventIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> CalEventOut:
    acc = await _account(db, user)
    gcal = _target(acc, body.calendar_id)
    ev = CalendarEvent(
        user_id=user.id,
        title=body.title,
        description=body.description or None,
        location=body.location or None,
        color=body.color if gcal is None else None,
        google_calendar_id=gcal,
        editable=True,
        dirty=gcal is not None,
        deleted=False,
    )
    _set_timing(ev, body.all_day, body.start, body.end, body.start_date, body.end_date)
    db.add(ev)
    await db.commit()
    if gcal:
        await _defer_sync(user.id)
    return _event_out(ev, _colors(acc))


@router.patch("/events/{event_id}", response_model=CalEventOut)
async def update_event(
    event_id: int,
    body: CalEventPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> CalEventOut:
    ev = await _owned(db, user, event_id)
    if not ev.editable:
        raise HTTPException(403, "This event is read-only")
    acc = await _account(db, user)
    data = body.model_dump(exclude_unset=True)

    if data.get("title"):
        ev.title = data["title"]
    for f in ("description", "location", "color"):
        if f in data:
            setattr(ev, f, data[f] or None)
    if data.keys() & {"all_day", "start", "end", "start_date", "end_date"}:
        all_day = data.get("all_day", ev.all_day)
        end_date = data.get("end_date")
        if end_date is None and "start_date" not in data and ev.end_date:
            end_date = ev.end_date - timedelta(days=1)  # keep the stored (exclusive) end
        _set_timing(
            ev,
            all_day,
            data.get("start", ev.start_at),
            data.get("end", ev.end_at),
            data.get("start_date", ev.start_date),
            end_date,
        )

    tombstone: CalendarEvent | None = None
    current = ev.google_calendar_id or LIFEOS
    if data.get("calendar_id") and data["calendar_id"] != current:
        new = _target(acc, data["calendar_id"])
        if ev.google_calendar_id and ev.google_event_id:
            # moving between calendars: delete the Google copy, create it in the new one
            tombstone = CalendarEvent(
                user_id=user.id,
                title=ev.title,
                all_day=ev.all_day,
                start_at=ev.start_at,
                end_at=ev.end_at,
                start_date=ev.start_date,
                end_date=ev.end_date,
                google_calendar_id=ev.google_calendar_id,
                google_event_id=ev.google_event_id,
                editable=True,
                dirty=False,
                deleted=True,
            )
        ev.google_calendar_id, ev.google_event_id = new, None
        ev.html_link = ev.meet_url = None
        if new:
            ev.color = None
    if ev.google_calendar_id:
        ev.dirty = True
    await db.flush()
    if tombstone:
        db.add(tombstone)
    await db.commit()
    await db.refresh(ev)
    if ev.google_calendar_id or tombstone:
        await _defer_sync(user.id)
    return _event_out(ev, _colors(acc))


@router.delete("/events/{event_id}", status_code=204)
async def delete_event(
    event_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    ev = await _owned(db, user, event_id)
    if not ev.editable:
        raise HTTPException(403, "This event is read-only")
    if ev.google_calendar_id and ev.google_event_id:
        ev.deleted = True  # tombstone until Google confirms
        await db.commit()
        await _defer_sync(user.id)
    else:
        await db.delete(ev)
        await db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------ household


class PartnerCalendar(BaseModel):
    user_id: int
    name: str | None
    email: str
    events: list[CalEventOut]


@router.get("/partners", response_model=list[PartnerCalendar])
async def partner_events(
    start: datetime,
    end: datetime,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[PartnerCalendar]:
    """The other household members' events in the range, to look at (not to change)."""
    from app.auth.household import partners

    out = []
    for p in await partners(db, user):
        evs = await events(start=start, end=end, user=p, db=db)
        out.append(PartnerCalendar(user_id=p.id, name=p.name, email=p.email, events=evs))
    return out
