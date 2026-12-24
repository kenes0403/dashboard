from datetime import UTC, date, datetime, time
from zoneinfo import ZoneInfo

import pytest

from app.modules.calendar.availability import Busy, PrefsIO, Slot, fmt_slot, free_slots

pytestmark = pytest.mark.usefixtures("bypass_auth")

CT = ZoneInfo("America/Chicago")
MON = date(2026, 12, 21)
# the API test asks for real availability, which skips past days: keep it in the future
WEEK = date(2035, 12, 24)  # a Monday
EARLY = datetime(2026, 12, 1, tzinfo=UTC)  # "now" well before the tested days


def at(d: date, h: int, m: int = 0) -> datetime:
    return datetime.combine(d, time(h, m), CT)


def spans(slots: list[Slot]) -> list[str]:
    return [fmt_slot(s) for s in slots]


def test_free_slots_rules():
    p = PrefsIO()
    assert spans(free_slots(MON, p, [], EARLY)) == ["8 AM–5 PM"]
    busy = [Busy(at(MON, 7, 30), at(MON, 8, 30)), Busy(at(MON, 12), at(MON, 13, 10))]
    assert spans(free_slots(MON, p, busy, EARLY)) == ["8:30 AM–12 PM", "1:30–5 PM"]
    # weekends are off by default; short gaps are dropped
    assert free_slots(date(2026, 12, 26), p, [], EARLY) == []
    tight = [Busy(at(MON, 8), at(MON, 9)), Busy(at(MON, 9, 20), at(MON, 17))]
    assert free_slots(MON, p, tight, EARLY) == []
    # buffer widens busy time
    pb = PrefsIO(buffer_min=15)
    assert spans(free_slots(MON, pb, [Busy(at(MON, 10), at(MON, 11))], EARLY)) == [
        "8–9:30 AM",
        "11:30 AM–5 PM",
    ]
    # today: time already gone is not offered
    now = at(MON, 14, 5).astimezone(UTC)
    assert spans(free_slots(MON, p, [], now)) == ["2:30–5 PM"]


def test_fmt_slot():
    s = Slot(start=at(MON, 12), end=at(MON, 13, 30))
    assert fmt_slot(s) == "12–1:30 PM"
    assert fmt_slot(Slot(start=at(MON, 11), end=at(MON, 12))) == "11 AM–12 PM"


async def test_availability_api(client):
    r = await client.get("/calendar/availability/prefs")
    assert r.json()["work_days"] == [1, 2, 3, 4, 5]
    bad = {**r.json(), "work_start": "17:00", "work_end": "08:00"}
    assert (await client.put("/calendar/availability/prefs", json=bad)).status_code == 422

    prefs = {**r.json(), "timezone": "America/Chicago", "work_end": "16:00"}
    assert (await client.put("/calendar/availability/prefs", json=prefs)).status_code == 200

    routine = {
        "title": "School run",
        "days": [1, 2, 3, 4, 5],
        "start_time": "07:30",
        "end_time": "08:30",
    }
    rid = (await client.post("/calendar/routines", json=routine)).json()["id"]
    r2 = {**routine, "title": "Pick up", "start_time": "15:00", "end_time": "16:00"}
    pid = (await client.post("/calendar/routines", json=r2)).json()["id"]
    assert [x["title"] for x in (await client.get("/calendar/routines")).json()] == [
        "School run",
        "Pick up",
    ]

    ev = {
        "title": "Interview",
        "start": at(WEEK, 10).isoformat(),
        "end": at(WEEK, 11).isoformat(),
    }
    eid = (await client.post("/calendar/events", json=ev)).json()["id"]
    allday = {"title": "Holiday", "all_day": True, "start_date": "2035-12-25"}
    aid = (await client.post("/calendar/events", json=allday)).json()["id"]

    out = (
        await client.get(
            "/calendar/availability",
            params={"start": "2035-12-24", "end": "2035-12-30", "tz": "America/Chicago"},
        )
    ).json()
    assert out["tz_label"] == "CST"
    assert out["text"].splitlines() == [
        "Here is my availability (all times CST):",
        "• Mon, Dec 24: 8:30–10 AM, 11 AM–3 PM",
        "• Tue, Dec 25: 8:30 AM–3 PM",
        "• Wed, Dec 26: 8:30 AM–3 PM",
        "• Thu, Dec 27: 8:30 AM–3 PM",
        "• Fri, Dec 28: 8:30 AM–3 PM",
    ]
    assert len(out["days"]) == 7 and out["days"][5]["slots"] == []

    too_long = {"start": "2026-12-01", "end": "2027-02-01"}
    assert (await client.get("/calendar/availability", params=too_long)).status_code == 422
    bad_tz = {"start": "2035-12-24", "end": "2035-12-24", "tz": "Mars/Base"}
    assert (await client.get("/calendar/availability", params=bad_tz)).status_code == 422

    for path in (f"/calendar/routines/{rid}", f"/calendar/routines/{pid}"):
        assert (await client.delete(path)).status_code == 204
    for e in (eid, aid):
        await client.delete(f"/calendar/events/{e}")
    await client.put("/calendar/availability/prefs", json={})
