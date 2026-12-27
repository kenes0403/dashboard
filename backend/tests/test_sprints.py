"""Sprints: back-to-back two-week sprints, planning tasks, rollover and history."""

from datetime import date, timedelta

import pytest

from app.modules.dashboard.sprints import first_monday

pytestmark = pytest.mark.usefixtures("bypass_auth")

# a Wednesday: the first sprint starts on Monday Dec 22, 2036
DAY = date(2036, 12, 24)


@pytest.fixture(autouse=True)
async def _clean():
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.dashboard.models import Sprint

    async def wipe():
        async with SessionLocal() as db:
            await db.execute(delete(Sprint))
            await db.commit()

    await wipe()
    yield
    await wipe()


def test_first_monday():
    assert first_monday(DAY) == date(2036, 12, 22)
    assert first_monday(date(2036, 12, 22)) == date(2036, 12, 22)
    assert first_monday(date(2036, 12, 28)) == date(2036, 12, 22)


async def _board(client):
    b = (await client.post("/dashboard/boards", json={"name": "Sprint test"})).json()
    cols = (await client.get(f"/dashboard/boards/{b['id']}")).json()["columns"]
    return b, {c["name"]: c["id"] for c in cols}


async def _task(client, col, title):
    r = await client.post("/dashboard/tasks", json={"column_id": col, "title": title})
    return r.json()["id"]


async def test_sprint_flow(client):
    b, cols = await _board(client)
    try:
        a = await _task(client, cols["To do"], "A")
        c = await _task(client, cols["Backlog"], "C")
        await _task(client, cols["Backlog"], "Backlog only")

        cur = (await client.get("/dashboard/sprints/current", params={"today": DAY})).json()
        assert cur["number"] == 1 and cur["starts_on"] == "2036-12-22"
        assert cur["ends_on"] == "2037-01-04" and cur["day"] == 3 and cur["days_left"] == 11
        assert cur["tasks"] == [] and cur["current"] is True

        for tid in (a, c):
            r = await client.put(
                f"/dashboard/sprints/tasks/{tid}", json={"target": "current"}, params={"today": DAY}
            )
            assert r.json()["sprint_id"] == cur["id"]
        back = (await client.get("/dashboard/sprints/backlog", params={"today": DAY})).json()
        assert [t["title"] for t in back if t["board_id"] == b["id"]] == ["Backlog only"]
        r = await client.patch(f"/dashboard/sprints/{cur['id']}", json={"goal": " Ship it "})
        assert r.json()["goal"] == "Ship it"

        # start → the "In progress" column; complete → done
        r = await client.post(f"/dashboard/sprints/tasks/{a}/start")
        assert r.json()["column_id"] == cols["In progress"]
        cur = (await client.get("/dashboard/sprints/current", params={"today": DAY})).json()
        assert {t["title"]: t["lane"] for t in cur["tasks"]} == {"A": "doing", "C": "todo"}
        assert cur["tasks"][0]["board_name"] == "Sprint test"
        await client.post(f"/dashboard/tasks/{a}/complete")
        cur = (await client.get("/dashboard/sprints/current", params={"today": DAY})).json()
        assert (cur["total"], cur["done"]) == (2, 1)
        # one point per day so far; A counts as done (completed "today", before this sprint)
        assert [p["remaining"] for p in cur["burndown"]] == [1, 1, 1]

        # two weeks later: sprint 1 is closed, C carries over, A stays as done history
        later = DAY + timedelta(days=14)
        nxt = (await client.get("/dashboard/sprints/current", params={"today": later})).json()
        assert nxt["number"] == 2 and nxt["starts_on"] == "2037-01-05"
        assert [t["title"] for t in nxt["tasks"]] == ["C"]
        hist = (await client.get("/dashboard/sprints", params={"today": later})).json()
        assert [(s["number"], s["total"], s["done"], s["carried"], s["current"]) for s in hist] == [
            (2, 1, 0, 0, True),
            (1, 2, 1, 1, False),
        ]
        old = await client.get(f"/dashboard/sprints/{hist[1]['id']}", params={"today": later})
        assert [t["title"] for t in old.json()["tasks"]] == ["A"]

        # away for 5 weeks: one new sprint that contains today, cadence kept
        far = later + timedelta(days=35)
        s = (await client.get("/dashboard/sprints/current", params={"today": far})).json()
        assert (
            s["number"] == 3
            and (date.fromisoformat(s["starts_on"]) - date(2037, 1, 5)).days % 14 == 0
        )
        assert date.fromisoformat(s["starts_on"]) <= far <= date.fromisoformat(s["ends_on"])

        # back to the backlog
        r = await client.put(f"/dashboard/sprints/tasks/{c}", json={"target": "backlog"})
        assert r.json()["sprint_id"] is None
        assert (await client.get("/dashboard/sprints/999999")).status_code == 404
    finally:
        await client.delete(f"/dashboard/boards/{b['id']}")


async def test_planning_day_next_sprint_and_quick_add(client):
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.dashboard.models import SprintPrefs

    b, cols = await _board(client)
    try:
        # default planning day is Sunday
        assert (await client.get("/dashboard/sprints/prefs")).json()["planning_weekday"] == 6
        cur = (await client.get("/dashboard/sprints/current", params={"today": DAY})).json()
        assert cur["planning_day"] is False and cur["next"] is None
        sunday = date(2036, 12, 28)
        cur = (await client.get("/dashboard/sprints/current", params={"today": sunday})).json()
        assert cur["planning_day"] is True and cur["next"]["starts_on"] == "2037-01-05"
        assert cur["next"]["upcoming"] is True

        # quick add into the current sprint lands in "To do"; into next sprint as well
        r = await client.post(
            "/dashboard/sprints/tasks",
            json={"board_id": b["id"], "title": " Quick "},
            params={"today": DAY},
        )
        assert r.status_code == 201 and r.json()["title"] == "Quick"
        assert r.json()["column_id"] == cols["To do"] and r.json()["sprint_id"] == cur["id"]
        r = await client.post(
            "/dashboard/sprints/tasks",
            json={"board_id": b["id"], "title": "Later", "target": "next"},
            params={"today": DAY},
        )
        assert r.json()["sprint_id"] == cur["next"]["id"]
        # planned-for-next tasks aren't in the backlog
        back = (await client.get("/dashboard/sprints/backlog", params={"today": DAY})).json()
        assert "Later" not in {t["title"] for t in back}
        nxt = (await client.get(f"/dashboard/sprints/{cur['next']['id']}")).json()
        assert [t["title"] for t in nxt["tasks"]] == ["Later"] and nxt["day"] == 0

        # change planning day
        r = await client.put("/dashboard/sprints/prefs", json={"planning_weekday": 4})
        assert r.json()["planning_weekday"] == 4
        assert (
            await client.put("/dashboard/sprints/prefs", json={"planning_weekday": 7})
        ).status_code == 422

        # move the start of the current sprint: end and next sprint follow
        r = await client.patch(
            f"/dashboard/sprints/{cur['id']}",
            json={"starts_on": "2036-12-24"},
            params={"today": DAY},
        )
        assert r.status_code == 200
        assert r.json()["starts_on"] == "2036-12-24" and r.json()["ends_on"] == "2037-01-06"
        nxt = (await client.get(f"/dashboard/sprints/{cur['next']['id']}")).json()
        assert nxt["starts_on"] == "2037-01-07"
        # must still include today
        r = await client.patch(
            f"/dashboard/sprints/{cur['id']}",
            json={"starts_on": "2036-12-25"},
            params={"today": DAY},
        )
        assert r.status_code == 400
        # rollover keeps the new weekday (Wednesday)
        later = (
            await client.get("/dashboard/sprints/current", params={"today": date(2037, 1, 8)})
        ).json()
        assert later["starts_on"] == "2037-01-07" and later["number"] == 2
    finally:
        await client.delete(f"/dashboard/boards/{b['id']}")
        async with SessionLocal() as db:
            await db.execute(delete(SprintPrefs))
            await db.commit()
