"""Certifications: templates, roadmap steps, passed / expiring / expired, paths."""

from datetime import date

import pytest

from app.modules.education.certs import add_months

pytestmark = pytest.mark.usefixtures("bypass_auth")

DAY = date(2027, 6, 1)


@pytest.fixture(autouse=True)
async def _clean():
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.education.models import Certification, CertPath

    async def wipe():
        async with SessionLocal() as db:
            await db.execute(delete(Certification))
            await db.execute(delete(CertPath))
            await db.commit()

    await wipe()
    yield
    await wipe()


def test_add_months():
    assert add_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert add_months(date(2026, 3, 15), 24) == date(2028, 3, 15)
    assert add_months(date(2028, 2, 29), 12) == date(2029, 2, 28)


async def _board(client):
    return (await client.get("/education/certs", params={"today": str(DAY)})).json()


async def test_template_roadmap_and_states(client):
    # a CKAD you already have joins the Kubestronaut path instead of a duplicate
    mine = await client.post(
        "/education/certs",
        json={
            "name": "CKAD",
            "code": "ckad",
            "status": "passed",
            "passed_on": "2026-01-10",
            "valid_months": 24,
        },
    )
    assert mine.status_code == 201 and mine.json()["expires_on"] == "2028-01-10"
    keys = {t["key"] for t in (await client.get("/education/certs/templates")).json()}
    assert {"kubestronaut", "aws", "terraform"} <= keys
    p = (await client.post("/education/certs/templates/kubestronaut")).json()
    b = await _board(client)
    path = b["paths"][0]
    assert path["name"] == "Kubestronaut" and path["total"] == 5 and path["passed"] == 1
    certs = {c["id"]: c for c in b["certs"]}
    codes = [certs[i]["code"] for i in path["cert_ids"]]
    assert codes == ["KCNA", "KCSA", "ckad", "CKA", "CKS"]
    cka = next(c for c in b["certs"] if c["code"] == "CKA")
    assert [s["title"] for s in cka["steps"]][:3] == [
        "KodeKloud course",
        "KodeKloud mock exams",
        "killer.sh simulator (2 sessions come with the exam)",
    ]
    assert cka["state"] == "planned" and cka["valid_months"] == 24
    assert len(certs[mine.json()["id"]]["steps"]) == 0  # kept as it was

    # ticking a step starts the preparation
    s0 = cka["steps"][0]["id"]
    r = await client.patch(
        f"/education/certs/steps/{s0}", json={"done": True}, params={"today": str(DAY)}
    )
    assert r.json()["done"] is True and r.json()["done_on"] == str(DAY)
    b = await _board(client)
    cka = next(c for c in b["certs"] if c["code"] == "CKA")
    assert cka["state"] == "preparing" and cka["steps_done"] == 1
    assert b["stats"]["preparing"] == 1 and b["stats"]["active"] == 1

    # add, reorder and delete steps
    extra = (
        await client.post(
            f"/education/certs/{cka['id']}/steps", json={"title": "Notes", "kind": "book"}
        )
    ).json()
    ids = [extra["id"], *[s["id"] for s in cka["steps"]]]
    assert (
        await client.put(f"/education/certs/{cka['id']}/steps/order", json={"ids": ids})
    ).status_code == 204
    b = await _board(client)
    cka = next(c for c in b["certs"] if c["code"] == "CKA")
    assert cka["steps"][0]["title"] == "Notes"
    assert (await client.delete(f"/education/certs/steps/{extra['id']}")).status_code == 204

    # pass it: expiry filled from validity
    r = await client.patch(
        f"/education/certs/{cka['id']}",
        json={"status": "passed", "passed_on": "2025-08-01"},
        params={"today": str(DAY)},
    )
    assert r.json()["expires_on"] == "2027-08-01"
    assert r.json()["state"] == "expiring" and r.json()["days_left"] == 61
    # an explicit expiry wins; a past one makes it expired
    r = await client.patch(
        f"/education/certs/{cka['id']}",
        json={"expires_on": "2027-01-01"},
        params={"today": str(DAY)},
    )
    assert r.json()["state"] == "expired"
    b = await _board(client)
    assert b["stats"]["expired"] == 1 and b["paths"][0]["passed"] == 1

    # reorder the path
    rev = path["cert_ids"][::-1]
    assert (
        await client.put(f"/education/certs/paths/{p['id']}/order", json={"ids": rev})
    ).status_code == 204
    assert (await _board(client))["paths"][0]["cert_ids"] == rev

    # deleting a path keeps its certifications
    assert (await client.delete(f"/education/certs/paths/{p['id']}")).status_code == 204
    b = await _board(client)
    assert b["paths"] == [] and len(b["certs"]) == 5
    assert all(c["path_id"] is None for c in b["certs"])
    assert (await client.post("/education/certs/templates/nope")).status_code == 404
    assert (await client.patch("/education/certs/999999", json={"name": "x"})).status_code == 404
