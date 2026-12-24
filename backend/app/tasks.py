"""Procrastinate: Postgres-backed task queue + periodic (cron) tasks.

The API only *defers* tasks; the `worker` container executes them.
Queues: "default" (everything: heartbeat, push notifications, interview AI).
"""

import logging

from procrastinate import App, PsycopgConnector

from app.config import settings

log = logging.getLogger("app.tasks")

task_app = App(connector=PsycopgConnector(conninfo=settings.psycopg_dsn))

QUEUES = ["default"]


@task_app.task(name="system.echo", queue="default", retry=3)
async def echo(message: str) -> str:
    """Smoke-test task: POST /api/system/echo defers it, the worker logs it."""
    log.info("echo: %s", message)
    return message


@task_app.periodic(cron="*/30 * * * *", periodic_id="heartbeat")
@task_app.task(name="system.heartbeat", queue="default")
async def heartbeat(timestamp: int) -> None:
    log.info("heartbeat ts=%s", timestamp)


# ------------------------------------------------------------------ push notifications


@task_app.task(name="push.timer", queue="default", retry=1)
async def push_timer(user_id: int, token: str, title: str, body: str) -> int:
    """Focus-timer alarm, scheduled for the moment a block ends."""
    from app.db import SessionLocal
    from app.modules.push.service import fire_timer

    async with SessionLocal() as db:
        return await fire_timer(db, user_id, token, title, body)


@task_app.periodic(cron="*/5 * * * *", periodic_id="push_calendar")
@task_app.task(name="push.calendar", queue="default", queueing_lock="push_calendar")
async def push_calendar(timestamp: int | None = None) -> int:
    """Push before calendar events start."""
    from app.db import SessionLocal
    from app.modules.push.service import calendar_reminders

    async with SessionLocal() as db:
        return await calendar_reminders(db)


@task_app.periodic(cron="0 * * * *", periodic_id="push_daily")
@task_app.task(name="push.daily", queue="default", queueing_lock="push_daily")
async def push_daily(timestamp: int | None = None) -> int:
    """Hourly: 8:00 local morning summary, 20:00 local habits reminder."""
    from app.db import SessionLocal
    from app.modules.push.service import daily_reminders, forget_old_sent

    async with SessionLocal() as db:
        n = await daily_reminders(db)
        await forget_old_sent(db)
        return n


@task_app.periodic(cron="* * * * *", periodic_id="push_reminders")
@task_app.task(name="push.reminders", queue="default", queueing_lock="push_reminders")
async def push_reminders(timestamp: int | None = None) -> int:
    """Every minute: the user's own reminders (e.g. "Time for bed")."""
    from app.db import SessionLocal
    from app.modules.push.service import custom_reminders

    async with SessionLocal() as db:
        return await custom_reminders(db)


# ------------------------------------------------------------------ calendar


@task_app.task(name="calendar.sync", queue="default", retry=2)
async def calendar_sync(user_id: int) -> bool:
    """Push a user's calendar edits to Google and pull Google's changes."""
    from app.db import SessionLocal
    from app.modules.calendar.sync import sync_user

    async with SessionLocal() as db:
        return await sync_user(db, user_id)


@task_app.periodic(cron="*/5 * * * *", periodic_id="calendar_sync_all")
@task_app.task(name="calendar.sync_all", queue="default", queueing_lock="calendar_sync_all")
async def calendar_sync_all(timestamp: int | None = None) -> int:
    """Every 5 minutes: two-way sync for everyone with Google Calendar connected."""
    from app.db import SessionLocal
    from app.modules.calendar.sync import sync_all

    async with SessionLocal() as db:
        return await sync_all(db)


# ------------------------------------------------------------------ interviews


@task_app.task(name="interviews.ai", queue="default")
async def interviews_ai(kind: str, obj_id: int) -> bool:
    """Company brief (kind="brief", process id) or round prep (kind="prep", round id)."""
    from app.db import SessionLocal
    from app.modules.interviews.service import run

    async with SessionLocal() as db:
        return await run(db, "brief" if kind == "brief" else "prep", obj_id)


# Planned (Phase 5), UTC:
#   system.backup_db    0 8 * * *   - pg_dump -> S3


# ------------------------------------------------------------------ finance


@task_app.periodic(cron="7 */3 * * *", periodic_id="finance_rate")
@task_app.task(name="finance.rate", queue="default", queueing_lock="finance_rate")
async def finance_rate(timestamp: int | None = None) -> float:
    """Every 3 hours: make sure today's USD→KZT rate is stored (no-op once it is)."""
    from app.db import SessionLocal
    from app.modules.finance.rates import rate_for

    async with SessionLocal() as db:
        return (await rate_for(db)).usd_kzt
