"""The user's own push reminders: "Time for bed" every night at 22:30, or once on a date."""

from datetime import date, datetime, time

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.push.models import Reminder

router = APIRouter(prefix="/push/reminders", tags=["push"])

EVERY_DAY = [1, 2, 3, 4, 5, 6, 7]


class ReminderIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    body: str | None = Field(default=None, max_length=200)
    at: time
    days: list[int] = Field(default_factory=lambda: list(EVERY_DAY), max_length=7)
    on_date: date | None = None  # one-off instead of weekly
    enabled: bool = True

    @field_validator("days")
    @classmethod
    def _days(cls, v: list[int]) -> list[int]:
        if any(d < 1 or d > 7 for d in v):
            raise ValueError("weekdays are 1 (Mon) … 7 (Sun)")
        return sorted(set(v))

    @model_validator(mode="after")
    def _when(self) -> "ReminderIn":
        if self.on_date is None and not self.days:
            raise ValueError("pick at least one weekday, or a date")
        self.at = self.at.replace(second=0, microsecond=0, tzinfo=None)
        return self


class ReminderOut(ReminderIn):
    model_config = ConfigDict(from_attributes=True)

    id: int
    created_at: datetime


async def _owned(db: AsyncSession, user: User, rid: int) -> Reminder:
    r = await db.get(Reminder, rid)
    if r is None or r.user_id != user.id:
        raise HTTPException(404, "Reminder not found")
    return r


@router.get("", response_model=list[ReminderOut])
async def list_reminders(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[Reminder]:
    return list(
        await db.scalars(
            select(Reminder).where(Reminder.user_id == user.id).order_by(Reminder.at, Reminder.id)
        )
    )


@router.post("", response_model=ReminderOut, status_code=201)
async def create_reminder(
    body: ReminderIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Reminder:
    r = Reminder(user_id=user.id, **body.model_dump())
    db.add(r)
    await db.commit()
    await db.refresh(r)
    return r


@router.put("/{rid}", response_model=ReminderOut)
async def update_reminder(
    rid: int,
    body: ReminderIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Reminder:
    r = await _owned(db, user, rid)
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    await db.commit()
    await db.refresh(r)
    return r


@router.delete("/{rid}", status_code=204)
async def delete_reminder(
    rid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned(db, user, rid))
    await db.commit()
    return Response(status_code=204)
