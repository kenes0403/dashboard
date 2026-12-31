"""Switching between accounts remembered on a shared device."""

import json
from base64 import b64encode

from itsdangerous import TimestampSigner


def _cookie(data: dict) -> str:
    from app.config import settings

    raw = b64encode(json.dumps(data).encode())
    return TimestampSigner(str(settings.secret_key)).sign(raw).decode()


async def test_switch_accounts_with_pin(client):
    from sqlalchemy import delete

    from app.auth.deps import get_or_create_user
    from app.auth.models import HouseholdMember
    from app.db import SessionLocal

    async with SessionLocal() as db:
        owner = await get_or_create_user(db, "owner@example.com")
        wife = await get_or_create_user(db, "wife@example.com")
        stranger = await get_or_create_user(db, "stranger@example.com")
        db.add(HouseholdMember(owner_id=owner.id, email="wife@example.com"))
        await db.commit()
        o, w, x = owner.id, wife.id, stranger.id
    try:
        client.cookies.set(
            "lifeos_session", _cookie({"uid": w, "accounts": [w, o, x]}), domain="test.local"
        )
        me = (await client.get("/auth/me")).json()
        assert me["id"] == w and me["has_pin"] is False
        # the stranger is remembered but not allowed: not listed
        accs = (await client.get("/auth/accounts")).json()
        assert [(a["id"], a["current"]) for a in accs] == [(w, True), (o, False)]
        assert (await client.post("/auth/switch", json={"user_id": x})).status_code == 404

        # owner without a PIN: one tap
        assert (await client.post("/auth/switch", json={"user_id": o})).status_code == 204
        assert (await client.get("/auth/me")).json()["id"] == o
        # owner locks the account
        assert (await client.put("/auth/pin", json={"pin": "12"})).status_code == 422
        assert (await client.put("/auth/pin", json={"pin": "2468"})).status_code == 204
        assert (await client.post("/auth/switch", json={"user_id": w})).status_code == 204

        # back to the owner needs the PIN
        assert (await client.post("/auth/switch", json={"user_id": o})).status_code == 403
        r = await client.post("/auth/switch", json={"user_id": o, "pin": "0000"})
        assert r.status_code == 403 and r.json()["detail"] == "Wrong PIN"
        assert (await client.get("/auth/me")).json()["id"] == w
        ok = await client.post("/auth/switch", json={"user_id": o, "pin": "2468"})
        assert ok.status_code == 204 and (await client.get("/auth/me")).json()["id"] == o

        # too many wrong PINs lock it for a while
        await client.post("/auth/switch", json={"user_id": w})
        for _ in range(5):
            await client.post("/auth/switch", json={"user_id": o, "pin": "1111"})
        r = await client.post("/auth/switch", json={"user_id": o, "pin": "2468"})
        assert r.status_code == 429

        # lock: back to the picker, both still remembered
        assert (await client.post("/auth/lock")).status_code == 204
        assert (await client.get("/auth/me")).status_code == 401
        assert len((await client.get("/auth/accounts")).json()) == 2
        assert (await client.post("/auth/switch", json={"user_id": w})).status_code == 204
        # sign out keeps the other account on the device
        assert (await client.post("/auth/logout")).status_code == 204
        assert (await client.get("/auth/me")).status_code == 401
        accs = (await client.get("/auth/accounts")).json()
        assert [(a["id"], a["current"], a["has_pin"]) for a in accs] == [(o, False, True)]
    finally:
        async with SessionLocal() as db:
            await db.execute(delete(HouseholdMember))
            from sqlalchemy import update

            from app.auth.models import User

            await db.execute(
                update(User).values(pin_hash=None, pin_failures=0, pin_locked_until=None)
            )
            await db.commit()
