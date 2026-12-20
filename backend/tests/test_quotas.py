"""Two application tracks and daily quotas ("must do" habits)."""

from datetime import date

import pytest

from app.modules.applications.service import guess_track

pytestmark = pytest.mark.usefixtures("bypass_auth")

DAY = date(2031, 3, 4)  # far from other tests' data


@pytest.fixture(autouse=True)
async def _cleanup():
    yield
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.applications.models import Application
    from app.modules.dashboard.models import Habit

    async with SessionLocal() as db:
        await db.execute(delete(Application))
        await db.execute(delete(Habit).where(Habit.name.like("Q:%")))
        await db.commit()


def test_guess_track():
    assert guess_track("System Administrator II") == "support"
    assert guess_track("Technical Support Engineer") == "support"
    assert guess_track("IT Help Desk Specialist") == "support"
    assert guess_track("Sr. DevOps Engineer") == "devops"
    assert guess_track("Cloud Support Engineer") == "devops"  # cloud wins
    assert guess_track("Site Reliability Engineer") == "devops"
    assert guess_track("Software Engineer") == "devops"


async def _apply(client, n: int, **kw) -> dict:
    body = {"company": f"Co {n}", "title": "DevOps Engineer", "applied_on": str(DAY)} | kw
    r = await client.post("/applications", json=body)
    assert r.status_code == 201, r.text
    return r.json()


async def _habit(client, hid: int) -> dict:
    habits = (await client.get("/dashboard/habits", params={"today": str(DAY)})).json()
    return next(h for h in habits if h["id"] == hid)


async def test_track_and_custom_resume(client):
    a = await _apply(client, 1, title="Support Engineer")
    assert a["track"] == "support" and a["custom_resume"] is False
    b = await _apply(client, 2, track="support", custom_resume=True)
    assert b["track"] == "support" and b["custom_resume"] is True
    r = await client.patch(f"/applications/{a['id']}", json={"track": "devops"})
    assert r.json()["track"] == "devops"
    only = (await client.get("/applications", params={"track": "support"})).json()
    assert [x["id"] for x in only] == [b["id"]]


async def test_quota_counts_applications(client):
    h = (
        await client.post(
            "/dashboard/habits",
            json={"name": "Q: apply 3 custom", "target": 3, "source": "apps:devops:custom"},
        )
    ).json()
    assert h["target"] == 3 and h["source"] == "apps:devops:custom"

    await _apply(client, 1, custom_resume=True)
    await _apply(client, 2)  # no custom resume: doesn't count
    await _apply(client, 3, title="Help Desk Technician", custom_resume=True)  # support track
    got = await _habit(client, h["id"])
    assert got["count_today"] == 1 and not got["done_today"]

    c = await _apply(client, 4, custom_resume=True)
    d = await _apply(client, 5)
    await client.patch(f"/applications/{d['id']}", json={"custom_resume": True})
    got = await _habit(client, h["id"])
    assert got["count_today"] == 3 and got["done_today"]
    s = (await client.get("/dashboard/today", params={"today": str(DAY)})).json()
    assert s["quotas_done"] >= 1 and s["quotas_due"] >= s["quotas_done"]

    # deleting one drops it below the quota again
    await client.delete(f"/applications/{c['id']}")
    got = await _habit(client, h["id"])
    assert got["count_today"] == 2 and not got["done_today"]

    # counted habits can't be ticked by hand
    r = await client.put(f"/dashboard/habits/{h['id']}/checks/{DAY}")
    assert r.status_code == 409

    # lowering the target re-checks past days
    await client.patch(f"/dashboard/habits/{h['id']}", json={"target": 2})
    assert (await _habit(client, h["id"]))["done_today"]


async def test_source_backfills_on_create(client):
    for n in range(5):
        await _apply(client, n, title="System Administrator")
    h = (
        await client.post(
            "/dashboard/habits",
            json={"name": "Q: support 5", "target": 5, "source": "apps:support"},
        )
    ).json()
    got = await _habit(client, h["id"])
    assert got["count_today"] == 5 and got["done_today"]


async def test_hand_logged_quota(client):
    h = (await client.post("/dashboard/habits", json={"name": "Q: leetcode", "target": 2})).json()
    url = f"/dashboard/habits/{h['id']}/count/{DAY}"
    assert (await client.put(url, json={"count": 1})).status_code == 204
    got = await _habit(client, h["id"])
    assert got["count_today"] == 1 and not got["done_today"]
    await client.put(url, json={"count": 2})
    assert (await _habit(client, h["id"]))["done_today"]
    await client.put(url, json={"count": 0})
    got = await _habit(client, h["id"])
    assert got["count_today"] == 0 and not got["done_today"]
    # ticking it off fills the quota; unticking clears it
    await client.put(f"/dashboard/habits/{h['id']}/checks/{DAY}")
    got = await _habit(client, h["id"])
    assert got["count_today"] == 2 and got["done_today"]
    await client.delete(f"/dashboard/habits/{h['id']}/checks/{DAY}")
    assert (await _habit(client, h["id"]))["count_today"] == 0


async def test_plain_habit_counts_one(client):
    h = (await client.post("/dashboard/habits", json={"name": "Q: plain"})).json()
    assert h["target"] == 1 and h["source"] is None and h["count_today"] == 0
    await client.put(f"/dashboard/habits/{h['id']}/checks/{DAY}")
    assert (await _habit(client, h["id"]))["count_today"] == 1
