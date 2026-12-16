import pytest

from app.modules.applications.service import map_status, parse_jobright

pytestmark = pytest.mark.usefixtures("bypass_auth")

HEADER = (
    "Job Title,Company Name,Location,Work Model,Salary,Application URL,Applied Date,"
    "Status,Status Date,Archived,Job Closed,Notes\n"
)
ROWS = [
    '"Sr. DevOps Engineer","TopDog Law","United States","Remote","$130K/yr - $160K/yr",'
    '"https://ats.example.com/topdog/1","2026-12-16","Applied","2026-12-16","No","No",""',
    '"Site Reliability Engineer","Rothera","Chicago, IL; New York, NY","Hybrid","",'
    '"https://boards.example.com/rothera/2","2026-12-15","Interviewing","2026-12-15","No","No",'
    '"recruiter: Jane"',
    '"Experienced DevOps Engineer","Lutron","Austin, TX","Onsite","",'
    '"https://careers.example.com/lutron/3/","2026-12-15","Rejected","2026-12-15","No","No",""',
    '"Jr. DevOps Engineer","Anblicks","Dallas, TX","Onsite","$65/hr - $70/hr",'
    '"https://anblicks.example.com/4","2026-12-13","Archive","2026-12-13","Yes","No",""',
]


def csv_of(*rows: str, bom: bool = True) -> str:
    return ("\ufeff" if bom else "") + HEADER + "\n".join(rows) + "\n"


@pytest.fixture(autouse=True)
async def _cleanup():
    """Other modules' tests count interview cards: leave none behind."""
    yield
    from sqlalchemy import delete

    from app.db import SessionLocal
    from app.modules.applications.models import Application
    from app.modules.interviews.models import InterviewProcess

    async with SessionLocal() as db:
        await db.execute(delete(Application))
        await db.execute(delete(InterviewProcess))
        await db.commit()


@pytest.fixture
def deferred(monkeypatch):
    calls: list[tuple[str, int]] = []

    async def defer(kind, obj_id):
        calls.append((kind, obj_id))

    from app.modules.interviews import router

    monkeypatch.setattr(router, "_defer", defer)
    return calls


def test_map_status():
    assert map_status("Applied") == ("applied", False)
    assert map_status("Interviewing") == ("interview", False)
    assert map_status("Phone Screen") == ("interview", False)
    assert map_status("Offer Received") == ("offer", False)
    assert map_status("Rejected") == ("rejected", False)
    assert map_status("Archive") == ("applied", True)
    assert map_status("Something new") == ("applied", False)


def test_parse_skips_bad_rows():
    rows, errors = parse_jobright(csv_of(ROWS[0], ',"NoTitle Inc",,,,,,,,,,', "", bom=False))
    assert [r.company for r in rows] == ["TopDog Law"]
    assert errors == ["line 3: no company or job title, skipped"]
    assert rows[0].key == "https://ats.example.com/topdog/1"


async def test_import_reimport_and_interview_card(client, deferred):
    r = await client.post("/applications/import", json={"csv": csv_of(*ROWS)})
    assert r.status_code == 200, r.text
    res = r.json()
    assert (res["total"], res["created"], res["updated"], res["unchanged"]) == (4, 4, 0, 0)
    # the interviewing row got an interview card with the AI brief queued
    assert len(res["interviews"]) == 1
    assert deferred == [("brief", res["interviews"][0])]

    apps = {a["company"]: a for a in (await client.get("/applications")).json()}
    assert [a["company"] for a in (await client.get("/applications")).json()][0] == "TopDog Law"
    assert apps["Rothera"]["status"] == "interview"
    assert apps["Rothera"]["interview_id"] == res["interviews"][0]
    assert apps["Lutron"]["status"] == "rejected"
    assert apps["Anblicks"]["archived"] is True and apps["Anblicks"]["status"] == "applied"
    assert apps["TopDog Law"]["salary"] == "$130K/yr - $160K/yr"

    card = (await client.get(f"/interviews/{apps['Rothera']['interview_id']}")).json()
    assert card["company"] == "Rothera" and card["role"] == "Site Reliability Engineer"
    assert card["job_url"] == "https://boards.example.com/rothera/2"
    assert card["source"] == "Jobright" and "recruiter: Jane" in card["notes"]
    assert card["brief_status"] == "running"

    # same file again: nothing duplicated, no second card
    deferred.clear()
    res = (await client.post("/applications/import", json={"csv": csv_of(*ROWS)})).json()
    assert (res["created"], res["updated"], res["unchanged"], res["interviews"]) == (0, 0, 4, [])
    assert deferred == []
    assert len((await client.get("/applications")).json()) == 4

    # a manual status survives a re-import that reports the same Jobright status...
    top = apps["TopDog Law"]
    r = await client.patch(f"/applications/{top['id']}", json={"status": "interview"})
    assert r.json()["status"] == "interview" and r.json()["interview_id"] is not None
    res = (await client.post("/applications/import", json={"csv": csv_of(*ROWS)})).json()
    assert res["unchanged"] == 4
    assert (
        next(a for a in (await client.get("/applications")).json() if a["id"] == top["id"])[
            "status"
        ]
        == "interview"
    )

    # ...but a new status from Jobright wins
    rejected = ROWS[0].replace('"Applied","2026-12-16"', '"Rejected","2026-12-18"')
    res = (await client.post("/applications/import", json={"csv": csv_of(rejected)})).json()
    assert (res["updated"], res["created"]) == (1, 0)
    a = next(a for a in (await client.get("/applications")).json() if a["id"] == top["id"])
    assert a["status"] == "rejected" and a["status_on"] == "2026-12-18"


async def test_manual_add_start_interview_and_delete(client, deferred):
    r = await client.post(
        "/applications",
        json={"company": "Acme", "title": "Platform Engineer", "url": "https://acme.example/j/9"},
    )
    assert r.status_code == 201, r.text
    a = r.json()
    assert a["source"] == "manual" and a["interview_id"] is None and deferred == []

    dup = await client.post(
        "/applications",
        json={"company": "Acme", "title": "Platform Engineer", "url": "https://acme.example/j/9/"},
    )
    assert dup.status_code == 409

    r = await client.post(f"/applications/{a['id']}/interview")
    a = r.json()
    assert a["status"] == "interview" and a["interview_id"] is not None
    assert deferred == [("brief", a["interview_id"])]
    # idempotent
    again = (await client.post(f"/applications/{a['id']}/interview")).json()
    assert again["interview_id"] == a["interview_id"] and len(deferred) == 1

    # deleting the interview card unlinks it, the application stays
    assert (await client.delete(f"/interviews/{a['interview_id']}")).status_code == 204
    a = next(x for x in (await client.get("/applications")).json() if x["id"] == a["id"])
    assert a["interview_id"] is None

    assert (await client.delete(f"/applications/{a['id']}")).status_code == 204
    assert (await client.delete(f"/applications/{a['id']}")).status_code == 404


async def test_import_rejects_other_csv(client):
    r = await client.post("/applications/import", json={"csv": "Name,Email\nA,b@c\n"})
    assert r.status_code == 422
    assert "Not a Jobright export" in r.json()["detail"]


async def test_user_csv_fixture_shape(client, deferred):
    """Rows with quotes, ';' in locations, empty salary and a non-USD salary all parse."""
    row = (
        '"Senior DevOps Engineer","StackAI","United States","Hybrid","CA$188K/yr - CA$196K/yr",'
        '"https://jobs.example.com/stack-ai/7","2026-12-15","Applied","2026-12-15","No","No",""'
    )
    res = (await client.post("/applications/import", json={"csv": csv_of(row)})).json()
    assert res["created"] == 1 and res["errors"] == []
