import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta
from typing import Literal

from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import SESSION_USER_KEY, current_user, get_or_create_user, is_allowed
from app.auth.models import User
from app.config import settings
from app.db import get_session

ACCOUNTS_KEY = "accounts"  # user ids signed in on this device, most recent first
MAX_ACCOUNTS = 5

router = APIRouter(prefix="/auth", tags=["auth"])

oauth = OAuth()
oauth.register(
    name="google",
    server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
    client_id=settings.google_client_id,
    client_secret=settings.google_client_secret,
    client_kwargs={"scope": "openid email profile"},
)


class Me(BaseModel):
    id: int
    email: str
    name: str | None
    picture_url: str | None
    has_pin: bool
    hidden_sections: list[str]


@router.get("/login")
async def login(request: Request):
    if settings.dev_auth_bypass and not settings.is_prod:
        return RedirectResponse("/")
    if not settings.google_client_id:
        raise HTTPException(500, "Google OAuth is not configured (GOOGLE_CLIENT_ID)")
    redirect_uri = f"{settings.public_url.rstrip('/')}/api/auth/callback"
    # always offer the account chooser: on a shared device the other person may be signed in
    # to Google
    return await oauth.google.authorize_redirect(request, redirect_uri, prompt="select_account")


@router.get("/callback")
async def callback(request: Request, db: AsyncSession = Depends(get_session)):
    try:
        token = await oauth.google.authorize_access_token(request)
    except OAuthError as e:
        raise HTTPException(400, f"OAuth error: {e.error}") from e

    info = token.get("userinfo") or {}
    email = (info.get("email") or "").lower()
    if not info.get("email_verified") or not await is_allowed(db, email):
        raise HTTPException(403, "This Google account is not allowed")

    user = await get_or_create_user(db, email)
    user.name = info.get("name")
    user.picture_url = info.get("picture")
    user.last_login_at = datetime.now(UTC)
    await db.commit()

    remembered = [u for u in request.session.get(ACCOUNTS_KEY, []) if u != user.id]
    request.session.clear()
    request.session[SESSION_USER_KEY] = user.id
    request.session[ACCOUNTS_KEY] = [user.id, *remembered][:MAX_ACCOUNTS]
    return RedirectResponse("/")


@router.post("/logout", status_code=204)
async def logout(request: Request) -> None:
    """Sign the current account out of this device; other remembered accounts stay."""
    uid = request.session.pop(SESSION_USER_KEY, None)
    rest = [u for u in request.session.get(ACCOUNTS_KEY, []) if u != uid]
    request.session.clear()
    if rest:
        request.session[ACCOUNTS_KEY] = rest


@router.post("/lock", status_code=204)
async def lock(request: Request) -> None:
    """Back to the account picker without forgetting anyone: hand the device over."""
    request.session.pop(SESSION_USER_KEY, None)


# ------------------------------------------------------------------ accounts on this device


class Account(BaseModel):
    id: int
    email: str
    name: str | None
    picture_url: str | None
    current: bool
    has_pin: bool


class SwitchIn(BaseModel):
    user_id: int
    pin: str | None = Field(default=None, max_length=12)


class PinIn(BaseModel):
    # None removes the PIN
    pin: str | None = Field(default=None, pattern=r"^\d{4,8}$")


PIN_TRIES = 5
PIN_LOCK = timedelta(minutes=5)


def _hash_pin(pin: str) -> str:
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pin.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${h.hex()}"


def _check_pin(pin: str, stored: str) -> bool:
    salt, h = stored.split("$", 1)
    got = hashlib.scrypt(pin.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return hmac.compare_digest(got.hex(), h)


async def _remembered(request: Request, db: AsyncSession) -> list[User]:
    """Accounts signed in on this device that are still allowed in."""
    ids = [int(u) for u in request.session.get(ACCOUNTS_KEY, [])]
    if not ids:
        return []
    users = {u.id: u for u in await db.scalars(select(User).where(User.id.in_(ids)))}
    return [users[i] for i in ids if i in users and await is_allowed(db, users[i].email)]


@router.get("/accounts", response_model=list[Account])
async def accounts(request: Request, db: AsyncSession = Depends(get_session)) -> list[Account]:
    """Accounts remembered on this device, for switching without signing in to Google again.
    Works signed out too (the sign-in screen lists them)."""
    cur = request.session.get(SESSION_USER_KEY)
    return [
        Account(
            id=u.id,
            email=u.email,
            name=u.name,
            picture_url=u.picture_url,
            current=u.id == cur,
            has_pin=u.pin_hash is not None,
        )
        for u in await _remembered(request, db)
    ]


@router.post("/switch", status_code=204)
async def switch(body: SwitchIn, request: Request, db: AsyncSession = Depends(get_session)) -> None:
    """Switch to another account remembered on this device; asks its PIN if it has one."""
    target = next((u for u in await _remembered(request, db) if u.id == body.user_id), None)
    if target is None:
        raise HTTPException(404, "Sign in to that account on this device first")
    if target.pin_hash:
        now = datetime.now(UTC)
        if target.pin_locked_until and target.pin_locked_until > now:
            raise HTTPException(429, "Too many wrong PINs, try again in a few minutes")
        if not body.pin or not _check_pin(body.pin, target.pin_hash):
            target.pin_failures += 1
            if target.pin_failures >= PIN_TRIES:
                target.pin_failures = 0
                target.pin_locked_until = now + PIN_LOCK
            await db.commit()
            raise HTTPException(403, "Wrong PIN" if body.pin else "PIN required")
        target.pin_failures = 0
        target.pin_locked_until = None
        await db.commit()
    request.session[SESSION_USER_KEY] = target.id


@router.put("/pin", status_code=204)
async def set_pin(
    body: PinIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> None:
    """Set (4–8 digits) or remove the PIN asked when someone switches to this account."""
    user.pin_hash = _hash_pin(body.pin) if body.pin else None
    user.pin_failures = 0
    user.pin_locked_until = None
    await db.commit()


@router.get("/me", response_model=Me)
async def me(user: User = Depends(current_user)) -> Me:
    return Me(
        id=user.id,
        email=user.email,
        name=user.name,
        picture_url=user.picture_url,
        has_pin=user.pin_hash is not None,
        hidden_sections=user.hidden_sections or [],
    )


Section = Literal[
    "calendar",
    "habits",
    "tasks",
    "education",
    "finance",
    "shopping",
    "applications",
    "interviews",
    "prep",
]


class SectionsIn(BaseModel):
    hidden: list[Section] = Field(max_length=20)


@router.put("/sections", response_model=Me)
async def set_sections(
    body: SectionsIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Me:
    """Sections hidden from this person's menu (Today always stays)."""
    user.hidden_sections = sorted(set(body.hidden))
    await db.commit()
    return await me(user=user)
