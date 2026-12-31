from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from sqlalchemy import text
from starlette.middleware.sessions import SessionMiddleware
from starlette.routing import Route

from app.auth.deps import current_user
from app.auth.household import router as household_router
from app.auth.router import router as auth_router
from app.config import settings
from app.db import engine
from app.modules.applications.router import router as applications_router
from app.modules.calendar.availability import router as availability_router
from app.modules.calendar.router import router as calendar_router
from app.modules.dashboard.router import router as dashboard_router
from app.modules.dashboard.sprints import router as sprints_router
from app.modules.education.certs import router as certs_router
from app.modules.education.router import router as education_router
from app.modules.finance.router import router as finance_router
from app.modules.google.router import router as google_router
from app.modules.interviews.router import router as interviews_router
from app.modules.mcp import server as mcp_server
from app.modules.mcp.tokens import router as tokens_router
from app.modules.prep.router import router as prep_router
from app.modules.push.reminders import router as reminders_router
from app.modules.push.router import router as push_router
from app.modules.shopping.router import router as shopping_router
from app.modules.system.router import router as system_router
from app.tasks import task_app


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    # Opens the Procrastinate connection pool so endpoints can .defer_async() tasks
    async with task_app.open_async(), mcp_server.session_manager_run():
        yield
    await engine.dispose()


# Caddy strips the /api prefix; uvicorn's --root-path /api (Dockerfile) keeps docs URLs correct
app = FastAPI(title="LifeOS API", lifespan=lifespan)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.secret_key,
    session_cookie="lifeos_session",
    max_age=60 * 60 * 24 * 30,
    same_site="lax",
    https_only=settings.is_prod,
)

app.include_router(auth_router)
app.include_router(system_router)
app.include_router(google_router)
# Every feature module requires the logged-in (allowlisted) user
for r in (
    dashboard_router,
    sprints_router,
    certs_router,
    education_router,
    finance_router,
    applications_router,
    interviews_router,
    prep_router,
    calendar_router,
    availability_router,
    reminders_router,
    push_router,
    tokens_router,
    household_router,
    shopping_router,
):
    app.include_router(r, dependencies=[Depends(current_user)])


# MCP connector for Claude: authenticates with its own bearer tokens, not the session cookie
app.router.routes.append(Route("/mcp", mcp_server.asgi_app, methods=["GET", "POST", "DELETE"]))


@app.get("/health", tags=["system"])
async def health() -> dict[str, str]:
    async with engine.connect() as conn:
        await conn.execute(text("select 1"))
    return {"status": "ok", "db": "ok"}
