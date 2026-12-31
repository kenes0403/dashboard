"""Household: the owner (ALLOWED_EMAIL) adds a family member, who signs in with their own
Google account. Finance is shared; the calendar of each is visible (read-only) to the other;
everything else stays private to each account."""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user, household_owner, is_owner
from app.auth.models import HouseholdMember, User
from app.config import settings
from app.db import get_session

router = APIRouter(prefix="/household", tags=["household"])


class Person(BaseModel):
    id: int | None  # None until they sign in for the first time
    email: str
    name: str | None
    picture_url: str | None
    owner: bool
    me: bool


class Household(BaseModel):
    people: list[Person]
    is_owner: bool
    shared: list[str]


class MemberIn(BaseModel):
    email: str = Field(max_length=320, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


SHARED = ["finance", "calendar"]


async def partners(db: AsyncSession, user: User) -> list[User]:
    """Everyone else in the household who has signed in."""
    owner = await household_owner(db, user)
    emails = list(await db.scalars(select(HouseholdMember.email)))
    rows = await db.scalars(select(User).where(User.email.in_([owner.email, *emails])))
    return [u for u in rows if u.id != user.id]


@router.get("", response_model=Household)
async def get_household(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Household:
    owner = await household_owner(db, user)
    members = list(await db.scalars(select(HouseholdMember).order_by(HouseholdMember.id)))
    users = {
        u.email: u
        for u in await db.scalars(select(User).where(User.email.in_([m.email for m in members])))
    }

    def person(email: str, u: User | None, own: bool) -> Person:
        return Person(
            id=u.id if u else None,
            email=email,
            name=u.name if u else None,
            picture_url=u.picture_url if u else None,
            owner=own,
            me=u is not None and u.id == user.id,
        )

    people = [person(owner.email, owner, True)]
    people += [person(m.email, users.get(m.email), False) for m in members]
    return Household(people=people, is_owner=is_owner(user), shared=SHARED)


@router.post("/members", response_model=Household, status_code=201)
async def add_member(
    body: MemberIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Household:
    if not is_owner(user):
        raise HTTPException(403, "Only the owner can add people")
    email = body.email.strip().lower()
    if email == settings.allowed_email.lower():
        raise HTTPException(409, "That's you")
    if await db.scalar(select(HouseholdMember.id).where(HouseholdMember.email == email)):
        raise HTTPException(409, "Already added")
    db.add(HouseholdMember(owner_id=user.id, email=email))
    await db.commit()
    return await get_household(user=user, db=db)


@router.delete("/members/{email}", status_code=204)
async def remove_member(
    email: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> None:
    """Takes away their access; their own data stays in case they're added back."""
    if not is_owner(user):
        raise HTTPException(403, "Only the owner can remove people")
    res = await db.execute(delete(HouseholdMember).where(HouseholdMember.email == email.lower()))
    if not res.rowcount:  # type: ignore[attr-defined]
        raise HTTPException(404, "Not found")
    await db.commit()
