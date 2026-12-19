import pytest

pytestmark = pytest.mark.usefixtures("bypass_auth")


async def test_weight_is_one_entry_per_day_and_keeps_photos(client):
    w = (await client.put("/health-log/weight/2027-02-10", json={"weight_kg": 82.4})).json()
    photo = {"file": ("я.png", b"\x89PNG fake", "image/png")}
    r = await client.post(f"/health-log/weight/{w['id']}/files", files=photo)
    assert r.status_code == 201

    again = await client.put(
        "/health-log/weight/2027-02-10", json={"weight_kg": 81.9, "note": " morning "}
    )
    assert again.json()["id"] == w["id"]
    assert again.json()["note"] == "morning"
    rows = [x for x in (await client.get("/health-log/weight")).json() if x["id"] == w["id"]]
    assert rows[0]["weight_kg"] == 81.9
    assert [f["filename"] for f in rows[0]["files"]] == ["я.png"]

    f = await client.get(f"/health-log/files/{r.json()['id']}")
    assert f.content == b"\x89PNG fake"
    assert f.headers["content-type"] == "image/png"
    assert f.headers["content-disposition"].startswith("inline")

    # photos go with the entry
    assert (await client.delete(f"/health-log/weight/{w['id']}")).status_code == 204
    assert (await client.get(f"/health-log/files/{r.json()['id']}")).status_code == 404


async def test_record_with_files(client):
    rec = (
        await client.post(
            "/health-log/records",
            json={"kind": "illness", "title": "Flu", "day": "2027-02-01"},
        )
    ).json()
    url = f"/health-log/records/{rec['id']}"
    html = {"file": ("x.html", b"<script>alert(1)</script>", "text/html")}
    fid = (await client.post(f"{url}/files", files=html)).json()["id"]
    f = await client.get(f"/health-log/files/{fid}")
    assert f.headers["content-disposition"].startswith("attachment")  # never rendered
    assert f.headers["content-type"] == "application/octet-stream"

    rec = (
        await client.put(
            url,
            json={
                "kind": "illness",
                "title": "Flu",
                "day": "2027-02-01",
                "resolved_on": "2027-02-08",
            },
        )
    ).json()
    assert rec["resolved_on"] == "2027-02-08"
    assert len(rec["files"]) == 1
    assert (await client.delete(f"/health-log/files/{fid}")).status_code == 204


async def test_file_limits(client, monkeypatch):
    from app.modules.health import router

    monkeypatch.setattr(router, "MAX_FILE_BYTES", 10)
    rec = (
        await client.post(
            "/health-log/records", json={"kind": "test", "title": "Blood", "day": "2027-02-01"}
        )
    ).json()
    url = f"/health-log/records/{rec['id']}/files"
    big = await client.post(url, files={"file": ("a.pdf", b"x" * 11, "application/pdf")})
    assert big.status_code == 413
    empty = await client.post(url, files={"file": ("a.pdf", b"", "application/pdf")})
    assert empty.status_code == 422


async def test_workouts(client):
    body = {"day": "2027-02-10", "activity": "Running", "minutes": 30, "distance_km": 5.2}
    w = (await client.post("/health-log/workouts", json=body)).json()
    url = f"/health-log/workouts/{w['id']}"
    assert (await client.put(url, json=body | {"minutes": 35})).json()["minutes"] == 35
    assert (await client.put(url, json=body | {"minutes": 0})).status_code == 422
    assert (await client.delete(url)).status_code == 204


async def test_someone_elses_data_is_hidden(client, monkeypatch):
    from app.config import settings

    w = (await client.put("/health-log/weight/2027-03-01", json={"weight_kg": 80})).json()
    f = (
        await client.post(
            f"/health-log/weight/{w['id']}/files", files={"file": ("a.png", b"1", "image/png")}
        )
    ).json()
    monkeypatch.setattr(settings, "allowed_email", "other@example.com")
    assert (await client.get("/health-log/weight")).json() == []
    assert (await client.get(f"/health-log/files/{f['id']}")).status_code == 404
    assert (await client.delete(f"/health-log/files/{f['id']}")).status_code == 404
