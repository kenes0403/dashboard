from datetime import UTC, datetime

from authlib.integrations.starlette_client import OAuth, OAuthError
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import SESSION_USER_KEY, current_user, get_or_create_user, is_allowed
from app.auth.models import User
from app.config import settings
from app.db import get_session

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


@router.get("/login")
async def login(request: Request):
    if settings.dev_auth_bypass and not settings.is_prod:
        return RedirectResponse("/")
    if not settings.google_client_id:
        raise HTTPException(500, "Google OAuth is not configured (GOOGLE_CLIENT_ID)")
    redirect_uri = f"{settings.public_url.rstrip('/')}/api/auth/callback"
    return await oauth.google.authorize_redirect(request, redirect_uri)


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

    request.session.clear()
    request.session[SESSION_USER_KEY] = user.id
    return RedirectResponse("/")


@router.post("/logout", status_code=204)
async def logout(request: Request) -> None:
    request.session.clear()


@router.get("/me", response_model=Me)
async def me(user: User = Depends(current_user)) -> User:
    return user
