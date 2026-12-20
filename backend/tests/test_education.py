from datetime import date, timedelta

import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")

DAY = date(2027, 2, 10)  # a Wednesday
Q = {"today": str(DAY)}


async def _clear(client):
    for r in (await client.get("/education/resources")).json():
        await client.delete(f"/education/resources/{r['id']}")


async def test_course_percent_progress_moves_card(client):
    await _clear(client)
    r = (
        await client.post(
            "/education/resources",
            params=Q,
            json={
                "title": "CKA with practice tests",
                "kind": "course",
                "platform": "KodeKloud",
                "category": "Kubernetes",
                "url": "https://kodekloud.com/courses/cka",
            },
        )
    ).json()
    assert r["status"] == "backlog"
    assert r["percent"] == 0
    assert r["started_on"] is None

    url = f"/education/resources/{r['id']}/progress"
    r = (await client.put(url, params=Q, json={"value": 42})).json()
    assert r["status"] == "in_progress"
    assert r["percent"] == 42
    assert r["started_on"] == str(DAY)

    # 100 % finishes it; going back reopens it
    r = (await client.put(url, params=Q, json={"value": 140})).json()
    assert r["progress"] == 100
    assert r["status"] == "done"
    assert r["finished_on"] == str(DAY)
    r = (await client.put(url, params=Q, json={"value": 90})).json()
    assert r["status"] == "in_progress"
    assert r["finished_on"] is None


async def test_book_pages_and_stats(client):
    await _clear(client)
    book = (
        await client.post(
            "/education/resources",
            params=Q,
            json={
                "title": "Designing Data-Intensive Applications",
                "kind": "book",
                "unit": "pages",
                "total": 600,
            },
        )
    ).json()
    url = f"/education/resources/{book['id']}/progress"
    yesterday = {"today": str(DAY - timedelta(days=1))}
    await client.put(url, params=yesterday, json={"value": 30})
    await client.put(url, params=Q, json={"value": 50})
    r = (await client.put(url, params=Q, json={"value": 80})).json()
    assert r["percent"] == round(80 / 600 * 100, 1)

    course = (
        await client.post("/education/resources", params=Q, json={"title": "Terraform"})
    ).json()
    await client.post(
        f"/education/resources/{course['id']}/move", params=Q, json={"status": "done", "index": 0}
    )

    s = (await client.get("/education/stats", params=Q)).json()
    assert s["pages_week"] == 80
    assert s["study_days_week"] == 2  # Tue and Wed
    # 80 of 600 pages; dragging the course to Done is not logged progress
    assert s["percent_week"] == round(80 / 600 * 100, 1)
    assert s["pages_month"] == 80
    assert s["books_done_year"] == 0
    assert s["courses_done_year"] == 1
    assert s["in_progress"] == 1
    assert s["done"] == 1
    assert s["study_streak"] == 2
    assert s["avg_progress"] == round(80 / 600 * 100, 1)
    assert s["days"][-1] == {"date": str(DAY), "pages": 50, "sessions": 1}
    assert len(s["days"]) == 30


async def test_move_reorders_column(client):
    await _clear(client)
    ids = []
    for t in ("A", "B", "C"):
        ids.append((await client.post("/education/resources", json={"title": t})).json()["id"])
    # newest on top: C, B, A; move A to the top
    await client.post(f"/education/resources/{ids[0]}/move", json={"status": "backlog", "index": 0})
    col = [r["title"] for r in (await client.get("/education/resources")).json()]
    assert col == ["A", "C", "B"]


async def test_patch_validation_and_ownership(client):
    r = (await client.post("/education/resources", json={"title": "x"})).json()
    bad = await client.patch(f"/education/resources/{r['id']}", json={"url": "not a url"})
    assert bad.status_code == 422
    ok = await client.patch(
        f"/education/resources/{r['id']}", json={"category": "  ", "status": "in_progress"}
    )
    assert ok.json()["category"] is None
    assert ok.json()["status"] == "in_progress"
    assert (await client.patch("/education/resources/999999", json={})).status_code == 404


async def test_library_and_bulk_add(client):
    await _clear(client)
    await client.post("/education/resources", json={"title": "Docker Mastery"})
    r = await client.post(
        "/education/resources/bulk",
        json={
            "titles": ["- Helm Deep Dive", "", "Docker mastery", "Istio Basics", "Helm Deep Dive"],
            "platform": "Udemy",
            "category": "Kubernetes",
        },
    )
    added = r.json()
    # blank lines, duplicates and titles already on the board are skipped
    assert [x["title"] for x in added] == ["Helm Deep Dive", "Istio Basics"]
    assert all(x["status"] == "shelf" and x["platform"] == "Udemy" for x in added)
    assert [x["position"] for x in added] == [0, 1]

    # the library is not "started"; first progress pulls a course onto the board
    helm = added[0]
    assert helm["started_on"] is None
    r = (await client.put(f"/education/resources/{helm['id']}/progress", json={"value": 5})).json()
    assert r["status"] == "in_progress"

    # drag back to the library
    r = await client.post(
        f"/education/resources/{helm['id']}/move", json={"status": "shelf", "index": 0}
    )
    assert r.json()["status"] == "shelf"
    s = (await client.get("/education/stats")).json()
    assert s["shelf"] == 2
    assert s["backlog"] == 1


async def test_roll_back_progress(client):
    await _clear(client)
    book = (
        await client.post(
            "/education/resources",
            params=Q,
            json={"title": "Kubernetes Interview", "kind": "book", "unit": "pages", "total": 500},
        )
    ).json()
    url = f"/education/resources/{book['id']}/progress"
    yesterday = {"today": str(DAY - timedelta(days=1))}
    await client.put(url, params=yesterday, json={"value": 20})
    # oops: actually on page 1
    r = (await client.put(url, params=Q, json={"value": 1})).json()
    assert r["progress"] == 1
    assert r["status"] == "in_progress"
    s = (await client.get("/education/stats", params=Q)).json()
    assert s["pages_week"] == 1
    assert s["percent_week"] == round(1 / 500 * 100, 1)
    # back to zero is allowed and never makes the totals negative
    r = (await client.put(url, params=Q, json={"value": 0})).json()
    assert r["progress"] == 0
    s = (await client.get("/education/stats", params=Q)).json()
    assert s["pages_week"] == 0
