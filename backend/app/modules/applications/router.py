"""Applications: Jobright CSV import, status tracking, and a one-click interview card."""

from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.applications import service as svc
from app.modules.applications.models import INTERVIEWING, Application

router = APIRouter(prefix="/applications", tags=["applications"])

AppStatus = Literal["applied", "interview", "offer", "rejected", "withdrawn"]


class ApplicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    company: str
    title: str
    location: str | None
    work_model: str | None
    salary: str | None
    url: str | None
    applied_on: date | None
    status: AppStatus
    status_on: date | None
    archived: bool
    job_closed: bool
    notes: str | None
    source: str
    interview_id: int | None
    created_at: datetime
    updated_at: datetime


class ApplicationIn(BaseModel):
    company: str = Field(min_length=1, max_length=200)
    title: str = Field(min_length=1, max_length=300)
    location: str | None = Field(default=None, max_length=300)
    work_model: str | None = Field(default=None, max_length=50)
    salary: str | None = Field(default=None, max_length=100)
    url: str | None = Field(default=None, max_length=1000)
    applied_on: date | None = None
    status: AppStatus = "applied"
    notes: str | None = Field(default=None, max_length=10_000)


class ApplicationPatch(BaseModel):
    status: AppStatus | None = None
    archived: bool | None = None
    notes: str | None = Field(default=None, max_length=10_000)


class ImportIn(BaseModel):
    csv: str = Field(min_length=1, max_length=5_000_000)


class ImportOut(BaseModel):
    total: int
    created: int
    updated: int
    unchanged: int
    interviews: list[int]  # interview cards created by this import
    errors: list[str]


async def _get(db: AsyncSession, aid: int, user: User) -> Application:
    a = await db.get(Application, aid)
    if a is None or a.user_id != user.id:
        raise HTTPException(404, "Application not found")
    return a


async def _defer_briefs(ids: list[int]) -> None:
    from app.modules.interviews import router as interviews

    for pid in ids:
        await interviews._defer("brief", pid)


@router.get("", response_model=list[ApplicationOut])
async def list_applications(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[Application]:
    return list(
        await db.scalars(
            select(Application)
            .where(Application.user_id == user.id)
            .order_by(Application.applied_on.desc().nulls_last(), Application.id)
        )
    )


@router.post("", response_model=ApplicationOut, status_code=201)
async def create_application(
    body: ApplicationIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Application:
    data = body.model_dump()
    key = svc.make_key(body.company, body.title, body.url, body.applied_on)
    if await db.scalar(
        select(Application.id).where(Application.user_id == user.id, Application.key == key)
    ):
        raise HTTPException(409, "This application is already in the list")
    a = Application(user_id=user.id, key=key, source="manual", status_on=body.applied_on, **data)
    db.add(a)
    created = await svc.start_interview(db, a) if a.status in INTERVIEWING else None
    await db.commit()
    if created:
        await _defer_briefs([created.id])
    return a


@router.post("/import", response_model=ImportOut)
async def import_csv(
    body: ImportIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> svc.ImportResult:
    """Import a Jobright export. Safe to repeat: rows are matched by posting URL.

    Rows with an interview or offer status get an interview card with an AI company brief.
    """
    try:
        res = await svc.import_jobright(db, user.id, body.csv)
    except svc.BadFile as e:
        raise HTTPException(422, str(e)) from e
    await _defer_briefs(res.interviews)
    return res


@router.patch("/{aid}", response_model=ApplicationOut)
async def update_application(
    aid: int,
    body: ApplicationPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Application:
    """Moving to interview/offer creates the interview card (with AI brief) if there is none."""
    a = await _get(db, aid, user)
    data = body.model_dump(exclude_unset=True)
    if data.get("status") and data["status"] != a.status:
        a.status, a.status_on = data["status"], date.today()
    if data.get("archived") is not None:
        a.archived = data["archived"]
    if "notes" in data:
        a.notes = data["notes"]
    created = await svc.start_interview(db, a) if a.status in INTERVIEWING else None
    await db.commit()
    if created:
        await _defer_briefs([created.id])
    await db.refresh(a)
    return a


@router.post("/{aid}/interview", response_model=ApplicationOut)
async def start_interview(
    aid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Application:
    """Create the interview card for this application (no-op if it exists)."""
    a = await _get(db, aid, user)
    if a.status not in INTERVIEWING:
        a.status, a.status_on = "interview", date.today()
    created = await svc.start_interview(db, a)
    await db.commit()
    if created:
        await _defer_briefs([created.id])
    await db.refresh(a)
    return a


@router.delete("/{aid}", status_code=204)
async def delete_application(
    aid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _get(db, aid, user))
    await db.commit()
    return Response(status_code=204)
