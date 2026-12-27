import pytest

from app.modules.prep.bank import SECTIONS, load_bank, parse

pytestmark = pytest.mark.usefixtures("bypass_auth")


def test_bank_is_complete():
    bank = load_bank()
    assert [s.id for s in bank] == [s[0] for s in SECTIONS]
    ids = [q.id for s in bank for t in s.topics for q in t.questions]
    assert len(ids) == len(set(ids)) and len(ids) >= 100
    assert all(len(i) <= 200 for i in ids)
    topic_ids = [t.id for s in bank for t in s.topics]
    assert len(topic_ids) == len(set(topic_ids))
    for s in bank:
        assert s.topics, s.id
        for t in s.topics:
            assert t.description and len(t.questions) >= 3, t.id
            for q in t.questions:
                assert q.short and q.level, q.id
                assert all(f.question and f.answer for f in q.follow_ups), q.id


def test_no_personal_data():
    text = " ".join(
        q.question + q.short + q.answer for s in load_bank() for t in s.topics for q in t.questions
    ).lower()
    for marker in ("@gmail", "austin", "permanent resident", "+1 "):
        assert marker not in text


def test_parse_format():
    t = parse(
        "03-demo",
        "# Demo\nAbout demo.\n\n## What is X?\nLevel: senior\n> Say this.\n> And this.\n\n"
        "Details **here**.\n\n### Follow-ups\n- **Why?** Because.\n- **How?** Like\n  so.\n\n"
        "### Red flags\n- Guessing.\n\n## Why Y?\n> Short.\n\nB\n",
    )
    assert (t.id, t.title, t.description) == ("demo", "Demo", "About demo.")
    x, y = t.questions
    assert x.id == "demo/what-is-x" and x.level == "senior"
    assert x.short == "Say this. And this." and x.answer == "Details **here**."
    assert [(f.question, f.answer) for f in x.follow_ups] == [
        ("Why?", "Because."),
        ("How?", "Like so."),
    ]
    assert x.red_flags == ("Guessing.",)
    assert y.level is None and y.short == "Short." and y.answer == "B" and y.follow_ups == ()


async def test_marks_and_notes(client):
    bank = (await client.get("/prep")).json()
    q = bank[0]["topics"][0]["questions"][0]
    assert q["status"] is None and q["notes"] is None and q["short"]
    qid = q["id"]

    def first(b):
        return b[0]["topics"][0]["questions"][0]

    assert (
        await client.put("/prep/progress", json={"question_id": qid, "status": "review"})
    ).status_code == 204
    assert (
        await client.put("/prep/notes", json={"question_id": qid, "notes": " My story "})
    ).status_code == 204
    got = first((await client.get("/prep")).json())
    assert got["status"] == "review" and got["notes"] == "My story"

    # clearing the mark keeps the notes, clearing both removes the row
    await client.put("/prep/progress", json={"question_id": qid, "status": None})
    got = first((await client.get("/prep")).json())
    assert got["status"] is None and got["notes"] == "My story"
    await client.put("/prep/notes", json={"question_id": qid, "notes": ""})
    got = first((await client.get("/prep")).json())
    assert got["status"] is None and got["notes"] is None

    r = await client.put("/prep/progress", json={"question_id": "nope/x", "status": "known"})
    assert r.status_code == 404
    r = await client.put("/prep/notes", json={"question_id": "nope/x", "notes": "a"})
    assert r.status_code == 404
