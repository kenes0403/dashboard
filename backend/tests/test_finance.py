"""Finance: expenses in USD/KZT, recurring payments, the exchange rate and the summary."""

from datetime import date, timedelta

import pytest

from app.modules.finance import rates
from app.modules.finance.router import next_after

pytestmark = pytest.mark.usefixtures("bypass_auth")

TODAY = date.today()
MONTH = TODAY.strftime("%Y-%m")


@pytest.fixture(autouse=True)
async def _setup(monkeypatch):
    calls: list[date] = []

    async def fetch(day):
        calls.append(day)
        return 500.0, "nbk"

    monkeypatch.setattr(rates, "fetch", fetch)
    rates._tried.clear()
    yield calls
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.finance.models import Expense, FxRate, Subscription

    async with SessionLocal() as db:
        await db.execute(delete(Expense))
        await db.execute(delete(Subscription))
        await db.execute(delete(FxRate))
        await db.commit()


def test_parse_nbk():
    xml = (
        "<rss><channel><item><title>EUR</title><description>540.1</description>"
        "<quant>1</quant></item><item><title>USD</title><description>512,35</description>"
        "<quant>1</quant></item></channel></rss>"
    )
    assert rates.parse_nbk(xml) == 512.35


def test_next_after():
    assert next_after(date(2027, 1, 31), "monthly") == date(2027, 2, 28)
    assert next_after(date(2027, 12, 5), "monthly") == date(2028, 1, 5)
    assert next_after(date(2028, 2, 29), "yearly") == date(2029, 2, 28)
    assert next_after(date(2027, 1, 1), "weekly") == date(2027, 1, 8)


async def test_rate_cached_and_manual(client, _setup):
    r = (await client.get("/finance/rate")).json()
    assert r["usd_kzt"] == 500 and r["source"] == "nbk"
    await client.get("/finance/rate")
    assert _setup == [TODAY]  # stored, not fetched again

    r = (await client.put("/finance/rate", json={"usd_kzt": 510})).json()
    assert r["source"] == "manual"
    assert (await client.get("/finance/rate")).json()["usd_kzt"] == 510
    r = (await client.delete("/finance/rate")).json()
    assert r["usd_kzt"] == 500 and r["source"] == "nbk"


async def test_offline_uses_last_known(client, monkeypatch):
    async def offline(day):
        return None

    monkeypatch.setattr(rates, "fetch", offline)
    assert (await client.get("/finance/rate")).json()["source"] == "default"
    from app.db import SessionLocal

    async with SessionLocal() as db:
        await rates.save(db, TODAY - timedelta(days=3), 490.0, "nbk")
        await db.commit()
    rates._tried.clear()
    r = (await client.get("/finance/rate")).json()
    assert r["usd_kzt"] == 490 and r["day"] == str(TODAY - timedelta(days=3))


async def test_expenses_and_summary(client):
    a = await client.post(
        "/finance/expenses",
        json={"title": "Groceries", "amount": "25000", "currency": "KZT", "category": "groceries"},
    )
    assert a.status_code == 201, a.text
    assert a.json()["rate"] == 500 and a.json()["spent_on"] == str(TODAY)
    await client.post(
        "/finance/expenses",
        json={"title": "Rent", "amount": 600, "currency": "USD", "category": "housing"},
    )
    bad = await client.post("/finance/expenses", json={"title": "x", "amount": -1})
    assert bad.status_code == 422

    s = (await client.get("/finance/summary", params={"currency": "USD"})).json()
    assert s["total"] == 650 and s["count"] == 2
    assert s["native"] == {"USD": 600, "KZT": 25000}
    assert [c["category"] for c in s["by_category"]] == ["housing", "groceries"]
    assert len(s["months"]) == 6 and s["months"][-1] == {"month": MONTH, "total": 650}
    s = (await client.get("/finance/summary", params={"currency": "KZT"})).json()
    assert s["total"] == 325000

    lst = (await client.get("/finance/expenses", params={"month": MONTH})).json()
    assert len(lst) == 2
    eid = a.json()["id"]
    r = await client.patch(f"/finance/expenses/{eid}", json={"amount": 30000, "notes": "x"})
    assert r.json()["amount"] == 30000 and r.json()["notes"] == "x"
    assert (await client.delete(f"/finance/expenses/{eid}")).status_code == 204
    assert (await client.get("/finance/summary")).json()["total"] == 600


async def test_recurring_pay(client):
    due = TODAY + timedelta(days=3)
    s = (
        await client.post(
            "/finance/subscriptions",
            json={"name": "Netflix", "amount": 12, "currency": "USD", "next_due": str(due)},
        )
    ).json()
    assert s["monthly"] == 12 and s["category"] == "subscriptions"
    await client.post(
        "/finance/subscriptions",
        json={
            "name": "Rent",
            "amount": 300000,
            "currency": "KZT",
            "category": "housing",
            "next_due": str(TODAY + timedelta(days=40)),
        },
    )
    y = (
        await client.post(
            "/finance/subscriptions",
            json={
                "name": "Domain",
                "amount": 24,
                "period": "yearly",
                "next_due": str(TODAY + timedelta(days=200)),
            },
        )
    ).json()
    assert y["monthly"] == 2

    summ = (await client.get("/finance/summary")).json()
    assert summ["recurring_monthly"] == 12 + 600 + 2 and summ["recurring_count"] == 3
    assert [u["name"] for u in summ["upcoming"]] == ["Netflix"]

    paid = (await client.post(f"/finance/subscriptions/{s['id']}/pay")).json()
    assert paid["expense"]["title"] == "Netflix" and paid["expense"]["subscription_id"] == s["id"]
    assert paid["subscription"]["next_due"] == str(next_after(due, "monthly"))
    assert (await client.get("/finance/summary")).json()["total"] == 12

    await client.patch(f"/finance/subscriptions/{y['id']}", json={"active": False})
    assert (await client.get("/finance/summary")).json()["recurring_count"] == 2
    assert (await client.delete(f"/finance/subscriptions/{s['id']}")).status_code == 204
    # the payment already logged stays
    assert (await client.get("/finance/summary")).json()["total"] == 12
