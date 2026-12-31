import json
from typing import Any

import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")

ACCEPT = {"Accept": "application/json, text/event-stream"}


class Mcp:
    def __init__(self, client, token: str):
        self.client = client
        self.headers = {**ACCEPT, "Authorization": f"Bearer {token}"}
        self.n = 0

    async def rpc(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        self.n += 1
        r = await self.client.post(
            "/mcp",
            headers=self.headers,
            json={"jsonrpc": "2.0", "id": self.n, "method": method, "params": params or {}},
        )
        assert r.status_code == 200, r.text
        return r.json()

    async def call(self, tool: str, **args: Any) -> Any:
        res = (await self.rpc("tools/call", {"name": tool, "arguments": args}))["result"]
        if res.get("isError"):
            raise AssertionError(res["content"][0]["text"])
        if "structuredContent" in res and res["structuredContent"] is not None:
            sc = res["structuredContent"]
            return sc.get("result", sc) if set(sc) == {"result"} else sc
        return json.loads(res["content"][0]["text"])

    async def error(self, tool: str, **args: Any) -> str:
        res = (await self.rpc("tools/call", {"name": tool, "arguments": args}))["result"]
        assert res.get("isError"), res
        return res["content"][0]["text"]


async def test_tokens_and_auth(client):
    from app.modules.mcp.server import session_manager_run

    r = await client.post("/tokens", json={"name": "Claude Code"})
    assert r.status_code == 201
    created = r.json()
    token = created["token"]
    assert token.startswith("lifeos_") and created["hint"] == token[-4:]
    listed = (await client.get("/tokens")).json()
    assert [t["name"] for t in listed] == ["Claude Code"] and "token" not in listed[0]

    async with session_manager_run():
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/list", "params": {}}
        r = await client.post("/mcp", headers=ACCEPT, json=body)
        assert r.status_code == 401
        r = await client.post(
            "/mcp", headers={**ACCEPT, "Authorization": "Bearer lifeos_wrong"}, json=body
        )
        assert r.status_code == 401

        m = Mcp(client, token)
        init = await m.rpc(
            "initialize",
            {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "test", "version": "1"},
            },
        )
        assert init["result"]["serverInfo"]["name"] == "LifeOS"
        names = {t["name"] for t in (await m.rpc("tools/list"))["result"]["tools"]}
        assert {"list_projects", "add_task", "add_todo", "update_application"} <= names
        assert {"current_sprint", "plan_task", "set_sprint_goal"} <= names
        assert {"list_certifications", "add_certification", "start_roadmap"} <= names

    used = (await client.get("/tokens")).json()[0]
    assert used["last_used_at"] is not None

    assert (await client.delete(f"/tokens/{created['id']}")).status_code == 204
    async with session_manager_run():
        r = await client.post("/mcp", headers=m.headers, json=body)
        assert r.status_code == 401


async def test_tools_projects_todos_applications(client):
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.applications.models import Application
    from app.modules.interviews.models import InterviewProcess
    from app.modules.mcp.server import session_manager_run

    token = (await client.post("/tokens", json={"name": "t"})).json()["token"]
    async with session_manager_run():
        m = Mcp(client, token)

        p = await m.call("create_project", name="MCP project", color="teal")
        task = await m.call(
            "add_task", project_id=p["id"], title="Write docs", priority=2, due_date="2026-12-20"
        )
        assert task["priority"] == 2 and task["due_date"] == "2026-12-20"
        task2 = await m.call("add_task", project_id=p["id"], title="Ship", column="to do")

        board = await m.call("get_board", project_id=p["id"])
        cols = {c["name"]: c for c in board["columns"]}
        assert [t["title"] for t in cols["Backlog"]["tasks"]] == ["Write docs"]
        assert [t["title"] for t in cols["To do"]["tasks"]] == ["Ship"]
        assert cols["Done"]["task_count"] == 0

        moved = await m.call("move_task", task_id=task2["id"], column="In progress")
        assert moved["column_id"] == cols["In progress"]["id"]
        assert "No column" in await m.error("move_task", task_id=task2["id"], column="Nope")

        upd = await m.call("update_task", task_id=task["id"], title="Docs", clear_due_date=True)
        assert upd["title"] == "Docs" and upd["due_date"] is None
        done = await m.call("complete_task", task_id=task["id"])
        assert done["column_id"] == cols["Done"]["id"] and done["completed_at"]

        projects = await m.call("list_projects")
        mine = next(x for x in projects if x["id"] == p["id"])
        assert (mine["open_tasks"], mine["done_tasks"]) == (1, 1)
        assert "not found" in (await m.error("complete_task", task_id=999_999)).lower()

        todo = await m.call("add_todo", title="Buy milk")
        assert [t["title"] for t in await m.call("list_todos")][0] == "Buy milk"
        await m.call("set_todo_done", todo_id=todo["id"])
        assert all(t["id"] != todo["id"] for t in await m.call("list_todos"))
        assert any(t["id"] == todo["id"] for t in await m.call("list_todos", include_done=True))

        a = await m.call("add_application", company="Acme", title="SRE", url="https://x/1")
        assert a["status"] == "applied" and a["interview_id"] is None
        found = await m.call("list_applications", search="acme")
        assert found["total"] == 1
        a2 = await m.call("update_application", application_id=a["id"], status="interview")
        assert a2["interview_id"]

        cards = await m.call("list_interviews")
        assert any(c["id"] == a2["interview_id"] for c in cards)
        card = await m.call(
            "add_interview_round",
            interview_id=a2["interview_id"],
            stage="technical",
            title="System design",
            generate_prep=False,
        )
        assert card["stage"] == "technical" and card["rounds"][0]["title"] == "System design"
        full = await m.call("get_interview", interview_id=a2["interview_id"])
        assert full["company"] == "Acme"

        today = await m.call("today", day="2026-12-17")
        assert any(t["title"] == "Ship" for t in today["doing"])

    async with SessionLocal() as db:
        await db.execute(delete(Application))
        await db.execute(delete(InterviewProcess))
        await db.commit()


async def test_tool_availability(client):
    from app.modules.mcp.server import session_manager_run

    token = (await client.post("/tokens", json={"name": "avail"})).json()["token"]
    async with session_manager_run():
        m = Mcp(client, token)
        out = await m.call("my_availability", start="2027-01-04", days=1)
        assert out["text"].splitlines()[1] == "• Mon, Jan 4: 8 AM–5 PM"


async def test_tool_reminders(client):
    from app.modules.mcp.server import session_manager_run

    token = (await client.post("/tokens", json={"name": "rem"})).json()["token"]
    async with session_manager_run():
        m = Mcp(client, token)
        r = await m.call("add_reminder", title="Time for bed", at="22:30")
        assert r["at"] == "22:30:00" and r["days"] == [1, 2, 3, 4, 5, 6, 7]
        once = await m.call("add_reminder", title="Dentist", at="9:00", on_date="2027-01-05")
        assert once["on_date"] == "2027-01-05" and once["days"] == []
        assert "HH:MM" in await m.error("add_reminder", title="x", at="late")
        assert len(await m.call("list_reminders")) == 2
        for x in (r, once):
            await m.call("delete_reminder", reminder_id=x["id"])


async def test_tool_learning(client):
    from app.modules.mcp.server import session_manager_run

    token = (await client.post("/tokens", json={"name": "edu"})).json()["token"]
    async with session_manager_run():
        m = Mcp(client, token)
        book = await m.call(
            "add_learning_resource",
            title="The Phoenix Project",
            kind="book",
            unit="pages",
            total=400,
        )
        assert book["status"] == "backlog"
        r = await m.call("update_learning_progress", resource_id=book["id"], value=100)
        assert r["status"] == "in_progress" and r["percent"] == 25
        mine = await m.call("list_learning", status="in_progress")
        assert book["id"] in [x["id"] for x in mine]
        assert "url" in await m.error("add_learning_resource", title="x", url="nope")


async def test_tools_certifications(client):
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.education.models import Certification, CertPath
    from app.modules.mcp.server import session_manager_run

    token = (await client.post("/tokens", json={"name": "c"})).json()["token"]
    try:
        async with session_manager_run():
            m = Mcp(client, token)
            held = await m.call(
                "add_certification",
                name="Certified Kubernetes Application Developer",
                code="CKAD",
                issuer="CNCF",
                passed_on="2026-02-01",
                valid_months=24,
            )
            assert held["expires_on"] == "2028-02-01" and held["state"] == "active"
            r = await m.call("start_roadmap", template="kubestronaut")
            assert r["name"] == "Kubestronaut"
            board = await m.call("list_certifications", day="2026-12-28")
            road = board["roadmaps"][0]
            assert road["exams"] == ["KCNA", "KCSA", "CKAD", "CKA", "CKS"]
            assert (road["passed"], road["total"]) == (1, 5)
            cka = next(c for c in board["certifications"] if c["code"] == "CKA")
            step = await m.call("set_cert_step_done", step_id=cka["steps"][0]["id"])
            assert step["done"] is True
            extra = await m.call("add_cert_step", cert_id=cka["id"], title="Notes", kind="book")
            assert extra["kind"] == "book"
            await m.call("delete_cert_step", step_id=extra["id"])
            upd = await m.call("update_certification", cert_id=cka["id"], exam_date="2027-02-15")
            assert upd["state"] == "preparing" and upd["target_date"] == "2027-02-15"
            upd = await m.call(
                "update_certification", cert_id=cka["id"], status="passed", passed_on="2027-02-15"
            )
            assert upd["expires_on"] == "2029-02-15"
            own = await m.call("start_roadmap", name="Linux")
            lf = await m.call("add_certification", name="LFCS", status="planned", roadmap="linux")
            assert lf["path_id"] == own["id"]
            assert "No roadmap" in await m.error("add_certification", name="X", roadmap="Nope")
            await m.call("delete_certification", cert_id=lf["id"])
    finally:
        async with SessionLocal() as db:
            await db.execute(delete(Certification))
            await db.execute(delete(CertPath))
            await db.commit()


async def test_tools_family_and_shopping(client):
    from sqlalchemy import delete

    from app.auth.models import HouseholdMember
    from app.db import SessionLocal
    from app.modules.mcp.server import session_manager_run
    from app.modules.shopping.models import ShoppingItem, ShoppingStore

    wife = {"x-dev-user": "wife@example.com"}
    await client.post("/household/members", json={"email": "wife@example.com"})
    try:
        mine = (await client.post("/tokens", json={"name": "me"})).json()["token"]
        hers = (await client.post("/tokens", headers=wife, json={"name": "her"})).json()["token"]
        async with session_manager_run():
            me, her = Mcp(client, mine), Mcp(client, hers)
            fam = await her.call("family")
            assert not fam["is_owner"] and len(fam["people"]) == 2
            added = await her.call("add_shopping_items", items=["Milk", "Bread"], store="costco")
            assert len(added) == 2
            await me.call("add_shopping_items", items=["Apples"], qty="3 lb")
            lst = await me.call("shopping_list")
            assert lst["to_buy"] == {
                "Costco": [
                    {"id": added[0]["id"], "name": "Milk", "qty": None, "note": None},
                    {"id": added[1]["id"], "name": "Bread", "qty": None, "note": None},
                ],
                "Anywhere": [
                    {
                        "id": lst["to_buy"]["Anywhere"][0]["id"],
                        "name": "Apples",
                        "qty": "3 lb",
                        "note": None,
                    }
                ],
            }
            upd = await me.call("update_shopping_item", item_id=added[0]["id"], bought=True)
            assert upd["done"] is True
            moved = await me.call("update_shopping_item", item_id=added[1]["id"], store="Target")
            assert moved["store_id"] != added[1]["store_id"]
            assert "No store" in await me.error("add_shopping_items", items=["x"], store="Aldi")
            st = await her.call("add_shopping_store", name="Aldi")
            assert st["name"] == "Aldi"
            await me.call("clear_bought_items")
            lst = await her.call("shopping_list", include_bought=True)
            assert lst["bought"] == []
            await her.call("remove_shopping_item", item_id=added[1]["id"])
            sched = await her.call("family_schedule", days=3)
            assert [p["email"] for p in sched] == ["owner@example.com"]
    finally:
        async with SessionLocal() as db:
            await db.execute(delete(ShoppingItem))
            await db.execute(delete(ShoppingStore))
            await db.execute(delete(HouseholdMember))
            await db.commit()
