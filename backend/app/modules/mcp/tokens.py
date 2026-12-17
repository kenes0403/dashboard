"""Personal access tokens for the MCP connector (managed from the UI, used by Claude)."""

import hashlib
import secrets
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.mcp.models import ApiToken

router = APIRouter(prefix="/tokens", tags=["tokens"])

TOKEN_PREFIX = "lifeos_"
MAX_TOKENS = 20


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class TokenIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)


class TokenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    hint: str
    created_at: datetime
    last_used_at: datetime | None


class TokenCreated(TokenOut):
    token: str  # shown once


@router.get("", response_model=list[TokenOut])
async def list_tokens(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[ApiToken]:
    return list(
        await db.scalars(
            select(ApiToken).where(ApiToken.user_id == user.id).order_by(ApiToken.id.desc())
        )
    )


@router.post("", response_model=TokenCreated, status_code=201)
async def create_token(
    body: TokenIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> TokenCreated:
    count = len(list(await db.scalars(select(ApiToken.id).where(ApiToken.user_id == user.id))))
    if count >= MAX_TOKENS:
        raise HTTPException(409, f"At most {MAX_TOKENS} tokens: revoke an old one first")
    token = TOKEN_PREFIX + secrets.token_urlsafe(32)
    t = ApiToken(
        user_id=user.id, name=body.name.strip(), token_hash=hash_token(token), hint=token[-4:]
    )
    db.add(t)
    await db.commit()
    await db.refresh(t)
    return TokenCreated(**TokenOut.model_validate(t).model_dump(), token=token)


@router.delete("/{token_id}", status_code=204)
async def revoke_token(
    token_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    t = await db.get(ApiToken, token_id)
    if t is None or t.user_id != user.id:
        raise HTTPException(404, "Token not found")
    await db.delete(t)
    await db.commit()
    return Response(status_code=204)
