from datetime import UTC, datetime, timedelta

import pytest

from app.modules.push import service

pytestmark = pytest.mark.usefixtures("bypass_auth")

SUB = {
    "endpoint": "https://web.push.apple.com/abc",
    "keys": {"p256dh": "BPk", "auth": "au"},
    "user_agent": "iPhone",
}


@pytest.fixture
def pushes(monkeypatch):
    """Capture pushes instead of calling Apple/Google; `status` controls the answer."""
    sent: list[dict] = []
    state = {"status": None}

    def fake(sub, payload, key, ttl):
        sent.append({"endpoint": sub.endpoint, "payload": payload, "ttl": ttl})
        return state["status"]

    monkeypatch.setattr(service, "_send_one", fake)
    return sent, state


async def _reset(client):
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.push.models import PushPrefs, PushSent, PushSubscription

    async with SessionLocal() as db:
        for m in (PushSubscription, PushPrefs, PushSent):
            await db.execute(delete(m))
        await db.commit()


async def test_config_subscribe_and_test(client, pushes):
    sent, state = pushes
    await _reset(client)
    c1 = (await client.get("/push/config")).json()
    c2 = (await client.get("/push/config")).json()
    assert c1["public_key"] == c2["public_key"] and len(c1["public_key"]) == 87
    assert c1["devices"] == 0 and c1["prefs"]["calendar_minutes"] == 10

    assert (await client.post("/push/subscribe", json=SUB)).status_code == 204
    assert (await client.post("/push/subscribe", json=SUB)).status_code == 204  # idempotent
    assert (await client.get("/push/config")).json()["devices"] == 1

    r = await client.post("/push/test")
    assert r.json() == {"delivered": 1} and "Notifications work" in sent[-1]["payload"]

    state["status"] = 410  # device gone: forgotten
    assert (await client.post("/push/test")).status_code == 409
    assert (await client.get("/push/config")).json()["devices"] == 0


async def test_prefs(client):
    r = await client.put("/push/prefs", json={"calendar": False, "calendar_minutes": 30})
    assert r.status_code == 200
    p = (await client.get("/push/config")).json()["prefs"]
    assert p["calendar"] is False and p["calendar_minutes"] == 30 and p["habits"] is True
    assert (await client.put("/push/prefs", json={"calendar_minutes": 0})).status_code == 422
    await client.put("/push/prefs", json={})


async def test_timer_token(client, pushes):
    from app.db import SessionLocal
    from app.modules.push.models import PushPrefs

    sent, _ = pushes
    await _reset(client)
    await client.post("/push/subscribe", json=SUB)
    me = (await client.get("/auth/me")).json()
    at = (datetime.now(UTC) + timedelta(minutes=30)).isoformat()
    body = {"at": at, "title": "Focus block done", "body": "Take a break"}
    assert (await client.put("/push/timer", json=body)).status_code == 204
    too_far = {**body, "at": (datetime.now(UTC) + timedelta(hours=5)).isoformat()}
    assert (await client.put("/push/timer", json=too_far)).status_code == 422

    async with SessionLocal() as db:
        row = await db.get(PushPrefs, me["id"])
        token = row.timer_token
        assert token and row.timer_job_id
        assert await service.fire_timer(db, me["id"], "stale", "x", "y") == 0
        assert await service.fire_timer(db, me["id"], token, "Focus block done", "b") == 1
        assert await service.fire_timer(db, me["id"], token, "again", "b") == 0  # one-shot
    assert "Focus block done" in sent[-1]["payload"]

    await client.put("/push/timer", json=body)
    assert (await client.delete("/push/timer")).status_code == 204
    async with SessionLocal() as db:
        assert (await db.get(PushPrefs, me["id"], populate_existing=True)).timer_token is None


async def test_evening_habits_reminder_once(client, pushes):
    from app.db import SessionLocal

    sent, _ = pushes
    await _reset(client)
    await client.post("/push/subscribe", json=SUB)
    h = await client.post("/dashboard/habits", json={"name": "Read 20 min", "color": "blue"})
    hid = h.json()["id"]
    evening = datetime(2026, 11, 18, 2, 5, tzinfo=UTC)  # 20:05 in Austin (CST)
    async with SessionLocal() as db:
        assert await service.daily_reminders(db, evening) == 1
        assert await service.daily_reminders(db, evening) == 0  # deduped
    assert "Read 20 min" in sent[-1]["payload"]
    await client.delete(f"/dashboard/habits/{hid}")


async def test_calendar_reminder(client, pushes):
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.calendar.models import CalendarEvent

    sent, _ = pushes
    await _reset(client)
    await client.post("/push/subscribe", json=SUB)
    now = datetime(2026, 11, 18, 15, 0, tzinfo=UTC)
    soon = now + timedelta(minutes=8)
    me = (await client.get("/auth/me")).json()
    async with SessionLocal() as db:
        await db.execute(delete(CalendarEvent).where(CalendarEvent.user_id == me["id"]))
        db.add_all(
            [
                CalendarEvent(
                    user_id=me["id"],
                    title="Interview: Acme",
                    all_day=False,
                    start_at=soon,
                    end_at=soon + timedelta(hours=1),
                    editable=True,
                    dirty=False,
                    deleted=False,
                ),
                CalendarEvent(
                    user_id=me["id"],
                    title="Holiday",
                    all_day=True,
                    start_date=now.date(),
                    end_date=now.date() + timedelta(days=1),
                    editable=True,
                    dirty=False,
                    deleted=False,
                ),
            ]
        )
        await db.commit()
        assert await service.calendar_reminders(db, now) == 1
        assert await service.calendar_reminders(db, now) == 0
        await db.execute(delete(CalendarEvent).where(CalendarEvent.user_id == me["id"]))
        await db.commit()
    assert "Interview: Acme" in sent[-1]["payload"] and "in 8 min" in sent[-1]["payload"]


async def test_custom_reminders(client, pushes):
    from app.db import SessionLocal

    sent, _ = pushes
    await _reset(client)
    await client.post("/push/subscribe", json=SUB)

    bed = {"title": "Time for bed", "body": "Phone down", "at": "22:30"}
    r = await client.post("/push/reminders", json=bed)
    assert r.status_code == 201 and r.json()["days"] == [1, 2, 3, 4, 5, 6, 7]
    bed_id = r.json()["id"]
    weekdays = {"title": "Pick up", "at": "15:15", "days": [1, 2, 3, 4, 5]}
    wk_id = (await client.post("/push/reminders", json=weekdays)).json()["id"]
    once = {"title": "Call dentist", "at": "09:00", "on_date": "2026-11-19", "days": []}
    once_id = (await client.post("/push/reminders", json=once)).json()["id"]
    bad = {"title": "x", "at": "09:00", "days": []}
    assert (await client.post("/push/reminders", json=bad)).status_code == 422
    assert [x["title"] for x in (await client.get("/push/reminders")).json()] == [
        "Call dentist",
        "Pick up",
        "Time for bed",
    ]

    def ct(y, mo, d, h, mi):  # CST = UTC-6
        return datetime(y, mo, d, h, mi, tzinfo=UTC) + timedelta(hours=6)

    async with SessionLocal() as db:
        # Wed 2026-11-18 22:29: nothing yet; 22:31: bed fires once
        assert await service.custom_reminders(db, ct(2026, 11, 18, 22, 29)) == 0
        assert await service.custom_reminders(db, ct(2026, 11, 18, 22, 31)) == 1
        assert "Time for bed" in sent[-1]["payload"]
        assert await service.custom_reminders(db, ct(2026, 11, 18, 22, 32)) == 0
        # too late (past the grace window) on Thursday: skipped
        assert await service.custom_reminders(db, ct(2026, 11, 19, 22, 40)) == 0
        # weekday-only: Saturday 15:15 nothing, Friday 15:15 yes
        assert await service.custom_reminders(db, ct(2026, 11, 21, 15, 15)) == 0
        assert await service.custom_reminders(db, ct(2026, 11, 20, 15, 16)) == 1
        # one-off: fires on its date, then turns itself off
        assert await service.custom_reminders(db, ct(2026, 11, 19, 9, 0)) == 1
    one = next(x for x in (await client.get("/push/reminders")).json() if x["id"] == once_id)
    assert one["enabled"] is False

    off = {**bed, "enabled": False}
    assert (await client.put(f"/push/reminders/{bed_id}", json=off)).json()["enabled"] is False
    async with SessionLocal() as db:
        assert await service.custom_reminders(db, ct(2026, 11, 22, 22, 30)) == 0
    for rid in (bed_id, wk_id, once_id):
        assert (await client.delete(f"/push/reminders/{rid}")).status_code == 204
