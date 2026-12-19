import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")


async def _add(client, kind, amount, day, category):
    r = await client.post(
        "/finance/transactions",
        json={"kind": kind, "amount": amount, "day": day, "category": category},
    )
    assert r.status_code == 201
    return r.json()


async def test_months_and_categories(client):
    await _add(client, "income", 500000, "2027-01-05", "Salary")
    await _add(client, "expense", 1000.10, "2027-01-31", "Food")
    await _add(client, "expense", 2000.20, "2027-01-01", "Food")
    await _add(client, "expense", 9000, "2027-01-15", "Rent")
    await _add(client, "expense", 700, "2026-12-31", "Food")  # the month before

    s = (await client.get("/finance/summary", params={"month": "2027-01"})).json()
    assert len(s["months"]) == 12
    assert s["months"][0]["month"] == "2026-02"
    assert s["months"][-1] == {"month": "2027-01", "income": 500000, "expense": 12000.3}
    assert s["months"][-2]["expense"] == 700
    assert s["expense_by_category"] == [
        {"category": "Rent", "amount": 9000},
        {"category": "Food", "amount": 3000.3},
    ]
    assert s["categories"]["expense"][0] == "Food"
    rows = (await client.get("/finance/transactions", params={"month": "2027-01"})).json()
    assert [r["day"] for r in rows] == ["2027-01-31", "2027-01-15", "2027-01-05", "2027-01-01"]


async def test_validation(client):
    body = {"amount": -5, "day": "2027-01-01", "category": "Food"}
    assert (await client.post("/finance/transactions", json=body)).status_code == 422
    body |= {"amount": 5, "category": "  "}
    assert (await client.post("/finance/transactions", json=body)).status_code == 422
    bad = await client.get("/finance/summary", params={"month": "2027-13"})
    assert bad.status_code == 422


async def test_buying_records_an_expense_and_deleting_it_undoes(client):
    w = (await client.post("/finance/wishes", json={"title": "Bike", "price": 150000})).json()
    q = {"month": "2027-05"}
    assert (await client.get("/finance/summary", params=q)).json()["planned_total"] == 150000

    buy = {"amount": 140000, "day": "2027-05-02", "category": "Sport"}
    url = f"/finance/wishes/{w['id']}/buy"
    bought = (await client.post(url, json=buy)).json()
    assert bought["bought_on"] == "2027-05-02"
    assert bought["paid"] == 140000
    assert (await client.post(url, json=buy)).status_code == 409
    s = (await client.get("/finance/summary", params=q)).json()
    assert s["planned_total"] == 0
    assert s["months"][-1]["expense"] == 140000

    tx = (await client.get("/finance/transactions", params=q)).json()
    assert tx[0]["note"] == "Bike"
    await client.delete(f"/finance/transactions/{tx[0]['id']}")
    back = next(x for x in (await client.get("/finance/wishes")).json() if x["id"] == w["id"])
    assert back["bought_on"] is None


async def test_currency(client):
    q = {"month": "2027-01"}
    assert (await client.get("/finance/summary", params=q)).json()["currency"] == "KZT"
    await client.put("/finance/settings", json={"currency": "USD"})
    assert (await client.get("/finance/summary", params=q)).json()["currency"] == "USD"
    assert (await client.put("/finance/settings", json={"currency": "??"})).status_code == 422
