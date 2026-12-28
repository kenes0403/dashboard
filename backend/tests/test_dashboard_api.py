from datetime import date, timedelta

import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")

TODAY = date(2026, 11, 10)


async def test_dashboard_requires_auth(client, monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings, "dev_auth_bypass", False)
    assert (await client.get("/dashboard/metrics")).status_code == 401


# ---------- metrics ----------


async def test_metric_crud_and_entries(client):
    r = await client.post(
        "/dashboard/metrics", json={"name": "Sleep", "unit": "h", "kind": "duration", "target": 8}
    )
    assert r.status_code == 201
    m = r.json()

    # upsert: second PUT for the same day overwrites
    url = f"/dashboard/metrics/{m['id']}/entries/{TODAY}"
    assert (await client.put(url, json={"value": 7})).status_code == 200
    r = await client.put(url, json={"value": 7.5, "note": "ok"})
    assert r.json()["value"] == 7.5

    r = await client.get(
        "/dashboard/metrics/entries", params={"start": TODAY - timedelta(days=7), "end": TODAY}
    )
    mine = [e for e in r.json() if e["metric_id"] == m["id"]]
    assert mine == [{"metric_id": m["id"], "date": str(TODAY), "value": 7.5, "note": "ok"}]

    r = await client.patch(f"/dashboard/metrics/{m['id']}", json={"archived": True})
    assert r.json()["archived"] is True
    ids = [x["id"] for x in (await client.get("/dashboard/metrics")).json()]
    assert m["id"] not in ids

    assert (await client.delete(url)).status_code == 204
    assert (await client.delete(f"/dashboard/metrics/{m['id']}")).status_code == 204
    assert (await client.patch(f"/dashboard/metrics/{m['id']}", json={})).status_code == 404


async def test_metric_validation(client):
    r = await client.post("/dashboard/metrics", json={"name": "", "kind": "nope"})
    assert r.status_code == 422


# ---------- habits ----------


async def test_habit_checks_and_streak(client):
    h = (await client.post("/dashboard/habits", json={"name": "Workout"})).json()
    assert h["current_streak"] == 0

    for d in (TODAY - timedelta(days=2), TODAY - timedelta(days=1), TODAY):
        r = await client.put(f"/dashboard/habits/{h['id']}/checks/{d}")
        assert r.status_code == 204
    # idempotent
    assert (await client.put(f"/dashboard/habits/{h['id']}/checks/{TODAY}")).status_code == 204

    habits = (await client.get("/dashboard/habits", params={"today": str(TODAY)})).json()
    mine = next(x for x in habits if x["id"] == h["id"])
    assert mine["done_today"] and mine["due_today"]
    assert mine["current_streak"] == 3 and mine["best_streak"] == 3

    await client.delete(f"/dashboard/habits/{h['id']}/checks/{TODAY}")
    habits = (await client.get("/dashboard/habits", params={"today": str(TODAY)})).json()
    mine = next(x for x in habits if x["id"] == h["id"])
    assert not mine["done_today"] and mine["current_streak"] == 2


async def _only_habit(client, name: str) -> dict:
    """Archive every other habit so progress counts just this one."""
    for h in (await client.get("/dashboard/habits")).json():
        await client.patch(f"/dashboard/habits/{h['id']}", json={"archived": True})
    return (await client.post("/dashboard/habits", json={"name": name})).json()


async def test_habit_progress(client):
    h = await _only_habit(client, "Read")
    # the habit is created today, so the season starts today for it
    day = date.today() + timedelta(days=2)
    for i in (2, 1, 0):
        await client.put(f"/dashboard/habits/{h['id']}/checks/{day - timedelta(days=i)}")

    p = (await client.get("/dashboard/habits/progress", params={"today": str(day)})).json()
    assert p["due_today"] == 1
    assert p["done_today"] == 1
    assert p["perfect_today"] is True
    assert p["best_streak"] == 3
    assert p["total_checks"] == 3
    # three wins: 25, 27, 29 on top of the 800 start
    assert p["matches"] == 3 and p["wins"] == 3 and p["win_rate"] == 100
    assert p["elo"] == 800 + 25 + 27 + 29
    assert p["level"] == 4 and p["next_level"] == 1000
    assert p["win_streak"] == 3 and p["recent_results"] == [True, True, True]
    assert p["recent"][0]["delta"] == 29 and p["recent"][0]["elo"] == p["elo"]
    assert p["history"][-1] == {"date": str(day), "elo": p["elo"]}
    assert len(p["days"]) == 14
    assert p["days"][-1] == {"date": str(day), "due": 1, "done": 1}
    medals = {m["id"]: m for m in p["medals"]}
    assert medals["streak"]["tier"] == 1 and medals["streak"]["next_goal"] == 7
    assert medals["wins"]["tier"] == 1
    assert medals["veteran"]["tier"] == 0 and medals["veteran"]["value"] == 3

    # today isn't lost until it's over: unchecking it leaves today "in play"
    await client.delete(f"/dashboard/habits/{h['id']}/checks/{day}")
    p = (await client.get("/dashboard/habits/progress", params={"today": str(day)})).json()
    assert p["matches"] == 2 and p["elo"] == 800 + 25 + 27
    assert p["perfect_today"] is False and p["win_gain"] == 29
    # the next day it counts as a loss
    nxt = (
        await client.get(
            "/dashboard/habits/progress", params={"today": str(day + timedelta(days=1))}
        )
    ).json()
    assert nxt["recent"][0] == {
        "date": str(day),
        "due": 1,
        "done": 0,
        "win": False,
        "delta": -25,
        "elo": 827,
    }


async def test_metric_drives_habit(client):
    h = await _only_habit(client, "Sleep 8h")
    m = (
        await client.post(
            "/dashboard/metrics",
            json={"name": "Sleep", "unit": "h", "target": 8, "habit_id": h["id"]},
        )
    ).json()
    assert m["habit_id"] == h["id"]
    url = f"/dashboard/metrics/{m['id']}/entries/{TODAY}"

    async def checked() -> bool:
        checks = (
            await client.get(
                "/dashboard/habits/checks", params={"start": str(TODAY), "end": str(TODAY)}
            )
        ).json()
        return any(c["habit_id"] == h["id"] for c in checks)

    r = await client.put(url, json={"value": 6.5})
    assert r.json()["habit_checked"] is False
    assert not await checked()
    r = await client.put(url, json={"value": 8.2})
    assert r.json()["habit_checked"] is True
    assert await checked()
    await client.delete(url)
    assert not await checked()

    # an "at most" target: done while under it
    await client.patch(f"/dashboard/metrics/{m['id']}", json={"target_direction": "at_most"})
    assert (await client.put(url, json={"value": 7})).json()["habit_checked"] is True

    # a metric without a habit says nothing about one
    plain = (await client.post("/dashboard/metrics", json={"name": "Weight"})).json()
    r = await client.put(f"/dashboard/metrics/{plain['id']}/entries/{TODAY}", json={"value": 80})
    assert r.json()["habit_checked"] is None


async def test_metric_habit_must_exist(client):
    r = await client.post("/dashboard/metrics", json={"name": "x", "habit_id": 999999})
    assert r.status_code == 404


async def test_habit_days_validation(client):
    r = await client.post("/dashboard/habits", json={"name": "x", "days_of_week": [0, 8]})
    assert r.status_code == 422
    r = await client.post("/dashboard/habits", json={"name": "x", "days_of_week": [5, 1, 1]})
    assert r.json()["days_of_week"] == [1, 5]


# ---------- kanban ----------


async def _board(client):
    boards = (await client.get("/dashboard/boards")).json()
    assert boards, "a default board is created on first visit"
    return (await client.get(f"/dashboard/boards/{boards[0]['id']}")).json()


async def test_default_board_has_columns(client):
    board = await _board(client)
    names = [c["name"] for c in board["columns"]]
    assert names == ["Backlog", "To do", "In progress", "Done"]
    assert [c["is_done"] for c in board["columns"]] == [False, False, False, True]


async def test_task_create_move_and_complete(client):
    board = await _board(client)
    todo, done = board["columns"][1], board["columns"][3]

    a = (await client.post("/dashboard/tasks", json={"column_id": todo["id"], "title": "A"})).json()
    b = (await client.post("/dashboard/tasks", json={"column_id": todo["id"], "title": "B"})).json()
    assert a["position"] < b["position"]

    # move B above A in the same column
    r = await client.post(
        f"/dashboard/tasks/{b['id']}/move",
        json={"column_id": todo["id"], "before_task_id": a["id"]},
    )
    assert r.status_code == 200 and r.json()["position"] < a["position"]

    # move A to Done -> completed_at set; back to To do -> cleared
    r = await client.post(f"/dashboard/tasks/{a['id']}/move", json={"column_id": done["id"]})
    assert r.json()["completed_at"] is not None
    r = await client.post(f"/dashboard/tasks/{a['id']}/move", json={"column_id": todo["id"]})
    assert r.json()["completed_at"] is None

    # neighbour from another column is rejected
    r = await client.post(
        f"/dashboard/tasks/{a['id']}/move",
        json={"column_id": done["id"], "after_task_id": b["id"]},
    )
    assert r.status_code == 400


async def test_move_renumbers_when_gap_exhausted(client):
    board = await _board(client)
    col = board["columns"][0]
    first = (
        await client.post("/dashboard/tasks", json={"column_id": col["id"], "title": "1"})
    ).json()
    second = (
        await client.post("/dashboard/tasks", json={"column_id": col["id"], "title": "2"})
    ).json()
    # keep inserting directly below `first`: halves the gap each time until renumbering kicks in
    above = first["id"]
    for i in range(60):
        t = (
            await client.post("/dashboard/tasks", json={"column_id": col["id"], "title": f"x{i}"})
        ).json()
        r = await client.post(
            f"/dashboard/tasks/{t['id']}/move",
            json={"column_id": col["id"], "after_task_id": above, "before_task_id": second["id"]},
        )
        assert r.status_code == 200
        above = t["id"]

    detail = (await client.get(f"/dashboard/boards/{board['id']}")).json()
    tasks = next(c for c in detail["columns"] if c["id"] == col["id"])["tasks"]
    titles = [t["title"] for t in tasks]
    assert titles.index("1") < titles.index("x59") < titles.index("2")
    positions = [t["position"] for t in tasks]
    assert positions == sorted(positions) and len(set(positions)) == len(positions)


async def test_task_patch_and_delete(client):
    board = await _board(client)
    col = board["columns"][0]
    t = (await client.post("/dashboard/tasks", json={"column_id": col["id"], "title": "L"})).json()
    r = await client.patch(
        f"/dashboard/tasks/{t['id']}",
        json={"priority": 3, "due_date": str(TODAY)},
    )
    body = r.json()
    assert body["priority"] == 3 and "labels" not in body
    r = await client.patch(f"/dashboard/tasks/{t['id']}", json={"due_date": None})
    assert r.json()["due_date"] is None
    assert (await client.delete(f"/dashboard/tasks/{t['id']}")).status_code == 204


async def test_projects_boards_with_counts(client):
    await _board(client)
    r = await client.post("/dashboard/boards", json={"name": "Side project", "color": "orange"})
    assert r.status_code == 201, r.text
    p = r.json()
    assert p["color"] == "orange"
    detail = (await client.get(f"/dashboard/boards/{p['id']}")).json()
    todo, done = detail["columns"][0], next(c for c in detail["columns"] if c["is_done"])
    for title, col, due in [("a", todo, None), ("late", todo, "2020-01-01"), ("d", done, None)]:
        await client.post(
            "/dashboard/tasks", json={"column_id": col["id"], "title": title, "due_date": due}
        )
    tiles = {b["name"]: b for b in (await client.get("/dashboard/boards")).json()}
    tile = tiles["Side project"]
    assert (tile["open_tasks"], tile["done_tasks"], tile["overdue_tasks"]) == (2, 1, 1)

    r = await client.patch(
        f"/dashboard/boards/{p['id']}", json={"name": "Renamed", "color": "aqua"}
    )
    assert (r.json()["name"], r.json()["color"]) == ("Renamed", "aqua")

    today = (await client.get("/dashboard/today", params={"today": str(TODAY)})).json()
    late = next(t for t in today["tasks"] if t["title"] == "late")
    assert (late["board_name"], late["board_color"]) == ("Renamed", "aqua")

    # "doing" = middle columns of every project; complete moves to the task's own done column
    mid = detail["columns"][1]
    doing = (
        await client.post("/dashboard/tasks", json={"column_id": mid["id"], "title": "wip"})
    ).json()
    today = (await client.get("/dashboard/today", params={"today": str(TODAY)})).json()
    assert "wip" in [t["title"] for t in today["doing"]]
    assert "wip" not in [t["title"] for t in today["tasks"]]
    r = await client.post(f"/dashboard/tasks/{doing['id']}/complete")
    assert r.json()["column_id"] == done["id"] and r.json()["completed_at"]

    assert (await client.delete(f"/dashboard/boards/{p['id']}")).status_code == 204
    assert "Renamed" not in {b["name"] for b in (await client.get("/dashboard/boards")).json()}


async def test_quick_todos(client):
    a = (await client.post("/dashboard/todos", json={"title": " Call bank "})).json()
    b = (await client.post("/dashboard/todos", json={"title": "Buy milk"})).json()
    assert a["title"] == "Call bank" and not a["done"]
    titles = [t["title"] for t in (await client.get("/dashboard/todos")).json()]
    assert titles[:2] == ["Buy milk", "Call bank"]  # newest first

    r = await client.patch(f"/dashboard/todos/{b['id']}", json={"done": True})
    assert r.json()["done"] and r.json()["completed_at"]
    titles = [t["title"] for t in (await client.get("/dashboard/todos")).json()]
    assert titles[-1] == "Buy milk"  # done ones go last

    assert (await client.delete("/dashboard/todos")).status_code == 204  # clear done
    left = (await client.get("/dashboard/todos")).json()
    assert [t["id"] for t in left] == [a["id"]]
    assert (await client.delete(f"/dashboard/todos/{a['id']}")).status_code == 204
    assert (
        await client.patch(f"/dashboard/todos/{a['id']}", json={"done": True})
    ).status_code == 404


async def test_column_delete_requires_empty(client):
    board = await _board(client)
    col = (
        await client.post(f"/dashboard/boards/{board['id']}/columns", json={"name": "Tmp"})
    ).json()
    assert col["tasks"] == []
    t = (await client.post("/dashboard/tasks", json={"column_id": col["id"], "title": "x"})).json()
    assert (await client.delete(f"/dashboard/columns/{col['id']}")).status_code == 409
    await client.delete(f"/dashboard/tasks/{t['id']}")
    assert (await client.delete(f"/dashboard/columns/{col['id']}")).status_code == 204


# ---------- today ----------


async def test_today_summary(client):
    board = await _board(client)
    todo, done = board["columns"][1], board["columns"][3]
    overdue = (
        await client.post(
            "/dashboard/tasks",
            json={
                "column_id": todo["id"],
                "title": "overdue",
                "due_date": str(TODAY - timedelta(days=1)),
            },
        )
    ).json()
    await client.post(
        "/dashboard/tasks",
        json={
            "column_id": todo["id"],
            "title": "later",
            "due_date": str(TODAY + timedelta(days=3)),
        },
    )
    await client.post(
        "/dashboard/tasks",
        json={"column_id": done["id"], "title": "finished", "due_date": str(TODAY)},
    )

    r = await client.get("/dashboard/today", params={"today": str(TODAY)})
    assert r.status_code == 200
    body = r.json()
    titles = [t["title"] for t in body["tasks"]]
    assert "overdue" in titles and "later" not in titles and "finished" not in titles
    item = next(t for t in body["tasks"] if t["id"] == overdue["id"])
    assert item["overdue"] is True and item["column_name"] == "To do"
    assert body["habits_due"] >= body["habits_done"] >= 0
