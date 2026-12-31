from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.models import HouseholdMember, User
from app.config import settings
from app.db import get_session

SESSION_USER_KEY = "uid"
# dev only: act as another allowed account (the household member) instead of ALLOWED_EMAIL
DEV_USER_HEADER = "x-dev-user"


async def get_or_create_user(db: AsyncSession, email: str) -> User:
    existing = await db.scalar(select(User).where(User.email == email.lower()))
    if existing is not None:
        return existing
    user = User(email=email.lower())
    db.add(user)
    await db.flush()
    return user


def is_owner(user: User) -> bool:
    return bool(settings.allowed_email) and user.email == settings.allowed_email.lower()


async def is_allowed(db: AsyncSession, email: str) -> bool:
    """The owner (ALLOWED_EMAIL) or someone the owner added to the household."""
    email = email.lower()
    if not settings.allowed_email:
        return False
    if email == settings.allowed_email.lower():
        return True
    return (
        await db.scalar(select(HouseholdMember.id).where(HouseholdMember.email == email))
        is not None
    )


async def current_user(request: Request, db: AsyncSession = Depends(get_session)) -> User:
    if settings.dev_auth_bypass and not settings.is_prod:
        if not settings.allowed_email:
            raise HTTPException(500, "DEV_AUTH_BYPASS needs ALLOWED_EMAIL")
        email = request.headers.get(DEV_USER_HEADER) or settings.allowed_email
        if not await is_allowed(db, email):
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
        dev_user = await get_or_create_user(db, email)
        await db.commit()
        return dev_user

    uid = request.session.get(SESSION_USER_KEY)
    user = await db.get(User, uid) if uid else None
    # Re-check the allowlist on every request: changing ALLOWED_EMAIL or removing a household
    # member revokes their sessions
    if user is None or not await is_allowed(db, user.email):
        # drop only the signed-in account: the others remembered on this device stay
        request.session.pop(SESSION_USER_KEY, None)
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    return user


async def household_owner(db: AsyncSession, user: User) -> User:
    """Whose shared data (Finance) this user works on: the owner's, for everyone."""
    if is_owner(user):
        return user
    owner = await db.scalar(select(User).where(User.email == settings.allowed_email.lower()))
    if owner is None:
        owner = await get_or_create_user(db, settings.allowed_email)
        await db.commit()
    return owner


async def shared_user(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> User:
    """Dependency for shared sections: the household owner, whoever is signed in."""
    return await household_owner(db, user)
