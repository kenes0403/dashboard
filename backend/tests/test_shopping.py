import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")

WIFE = {"x-dev-user": "wife@example.com"}


@pytest.fixture
async def family(client):
    from sqlalchemy import delete, update

    from app.auth.models import HouseholdMember, User
    from app.db import SessionLocal
    from app.modules.shopping.models import ShoppingItem, ShoppingStore

    await client.post("/household/members", json={"email": "wife@example.com"})
    yield
    async with SessionLocal() as db:
        await db.execute(delete(ShoppingItem))
        await db.execute(delete(ShoppingStore))
        await db.execute(delete(HouseholdMember))
        await db.execute(update(User).values(hidden_sections=[]))
        await db.commit()


async def test_shared_list_by_store(client, family):
    lst = (await client.get("/shopping")).json()
    stores = {s["name"]: s["id"] for s in lst["stores"]}
    assert list(stores) == ["Costco", "H-E-B", "Target"] and lst["items"] == []

    milk = await client.post(
        "/shopping/items", json={"name": "Milk", "qty": "2 gal", "store_id": stores["Costco"]}
    )
    assert milk.status_code == 201
    eggs = (
        await client.post(
            "/shopping/items", headers=WIFE, json={"name": "Eggs", "store_id": stores["H-E-B"]}
        )
    ).json()
    me = (await client.get("/auth/me", headers=WIFE)).json()
    assert eggs["added_by_id"] == me["id"]

    # one list for both
    hers = (await client.get("/shopping", headers=WIFE)).json()
    assert {i["name"] for i in hers["items"]} == {"Milk", "Eggs"}

    # bought, then added again: the same item comes back, no duplicate
    r = await client.patch(f"/shopping/items/{eggs['id']}", json={"done": True})
    assert r.json()["done"] and r.json()["done_at"]
    again = await client.post("/shopping/items", json={"name": "eggs"})
    assert again.json()["id"] == eggs["id"] and again.json()["done"] is False
    assert again.json()["store_id"] == stores["H-E-B"]

    # move between stores; unknown store is 404
    mid = milk.json()["id"]
    r = await client.patch(f"/shopping/items/{mid}", json={"store_id": stores["Target"]})
    assert r.json()["store_id"] == stores["Target"]
    assert (
        await client.patch(f"/shopping/items/{mid}", json={"store_id": 999999})
    ).status_code == 404

    # clear bought removes only bought ones
    await client.patch(f"/shopping/items/{mid}", headers=WIFE, json={"done": True})
    assert (await client.post("/shopping/clear", json={})).status_code == 204
    names = [i["name"] for i in (await client.get("/shopping")).json()["items"]]
    assert names == ["Eggs"]

    # a new store; deleting it keeps its items under "Anywhere"
    w = (await client.post("/shopping/stores", headers=WIFE, json={"name": "Walmart"})).json()
    await client.patch(f"/shopping/items/{eggs['id']}", json={"store_id": w["id"]})
    assert (await client.delete(f"/shopping/stores/{w['id']}")).status_code == 204
    items = (await client.get("/shopping")).json()["items"]
    assert items[0]["store_id"] is None


async def test_hidden_sections_per_person(client, family):
    r = await client.put("/auth/sections", headers=WIFE, json={"hidden": ["interviews", "prep"]})
    assert r.status_code == 200 and r.json()["hidden_sections"] == ["interviews", "prep"]
    assert (await client.get("/auth/me")).json()["hidden_sections"] == []
    bad = await client.put("/auth/sections", json={"hidden": ["today"]})
    assert bad.status_code == 422
