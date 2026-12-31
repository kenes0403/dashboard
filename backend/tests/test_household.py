import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")

WIFE = {"x-dev-user": "wife@example.com"}


async def test_member_access_shared_finance_and_calendar(client):
    from sqlalchemy import delete

    from app.auth.models import HouseholdMember
    from app.db import SessionLocal
    from app.modules.finance.models import Expense

    try:
        # not added yet: no way in
        assert (await client.get("/dashboard/habits", headers=WIFE)).status_code == 401

        h = (await client.get("/household")).json()
        assert h["is_owner"] and [p["owner"] for p in h["people"]] == [True]
        r = await client.post("/household/members", json={"email": "Wife@Example.com"})
        assert r.status_code == 201
        assert [p["email"] for p in r.json()["people"]][1] == "wife@example.com"
        assert (
            await client.post("/household/members", json={"email": "wife@example.com"})
        ).status_code == 409
        assert (await client.post("/household/members", json={"email": "nope"})).status_code == 422

        # she's in, as a separate account
        me = (await client.get("/auth/me", headers=WIFE)).json()
        owner = (await client.get("/auth/me")).json()
        assert me["email"] == "wife@example.com" and me["id"] != owner["id"]
        hw = (await client.get("/household", headers=WIFE)).json()
        assert not hw["is_owner"] and hw["people"][1]["me"]
        assert (
            await client.post("/household/members", headers=WIFE, json={"email": "x@y.io"})
        ).status_code == 403

        # Finance is one shared wallet, with who logged what
        mine = await client.post(
            "/finance/expenses",
            json={"title": "Rent", "amount": 300000, "currency": "KZT", "category": "housing"},
        )
        hers = await client.post(
            "/finance/expenses",
            headers=WIFE,
            json={
                "title": "Groceries",
                "amount": 20000,
                "currency": "KZT",
                "category": "groceries",
            },
        )
        assert mine.status_code == hers.status_code == 201
        assert hers.json()["added_by_id"] == me["id"]
        seen_by_her = {
            e["title"] for e in (await client.get("/finance/expenses", headers=WIFE)).json()
        }
        seen_by_me = {e["title"] for e in (await client.get("/finance/expenses")).json()}
        assert {"Rent", "Groceries"} <= seen_by_her == seen_by_me
        # she can edit shared entries too
        eid = mine.json()["id"]
        r = await client.patch(f"/finance/expenses/{eid}", headers=WIFE, json={"notes": "paid"})
        assert r.status_code == 200

        # other sections stay private
        await client.post("/dashboard/habits", json={"name": "Owner habit"})
        habits = (await client.get("/dashboard/habits", headers=WIFE)).json()
        assert all(h["name"] != "Owner habit" for h in habits)

        # each sees the other's calendar
        q = {"start": "2026-12-28T00:00:00+05:00", "end": "2027-01-04T00:00:00+05:00"}
        await client.post(
            "/calendar/events",
            json={
                "title": "Interview",
                "start": "2026-12-29T10:00:00+05:00",
                "end": "2026-12-29T11:00:00+05:00",
            },
        )
        cal = (await client.get("/calendar/partners", params=q, headers=WIFE)).json()
        assert [c["email"] for c in cal] == ["owner@example.com"]
        assert [e["title"] for e in cal[0]["events"]] == ["Interview"]
        back = (await client.get("/calendar/partners", params=q)).json()
        assert [c["email"] for c in back] == ["wife@example.com"] and back[0]["events"] == []

        # removed: access gone, her data stays
        assert (await client.delete("/household/members/wife@example.com")).status_code == 204
        assert (await client.get("/auth/me", headers=WIFE)).status_code == 401
        assert (await client.delete("/household/members/wife@example.com")).status_code == 404
    finally:
        async with SessionLocal() as db:
            await db.execute(delete(HouseholdMember))
            await db.execute(delete(Expense))
            await db.commit()
