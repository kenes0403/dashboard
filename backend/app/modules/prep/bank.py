"""Interview prep bank: sections (DevOps, SRE, Behavioral...) of topics, stored as markdown.

Layout: `qa/<section>/<NN-topic>.md`. Sections and their order are listed in SECTIONS.

Topic file format:

    # Topic title
    One-line description of the topic (optional).

    ## Question?
    Level: senior                      (optional: junior | mid | senior)
    > The 30-second answer: what to say first.

    Details in markdown...

    ### Follow-ups
    - **Follow-up question?** Short answer.

    ### Red flags
    - Something that loses points.

Question ids are `<topic>/<slug of the question>`: stable while the question text stays.
"""

import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

QA_DIR = Path(__file__).parent / "qa"

# id, title, description: in display order
SECTIONS: tuple[tuple[str, str, str], ...] = (
    (
        "devops",
        "DevOps & Cloud",
        "Linux, networking, containers, Kubernetes, Terraform, AWS, CI/CD and security.",
    ),
    (
        "sre",
        "SRE & Reliability",
        "SLOs, observability, incidents and live troubleshooting scenarios.",
    ),
    (
        "design",
        "System design",
        "A framework for infrastructure design rounds and worked scenarios.",
    ),
    ("coding", "Coding & scripting", "Bash and Python tasks typical for DevOps/SRE rounds."),
    (
        "behavioral",
        "Behavioral",
        "STAR, your story bank and the questions every loop asks. Write your own stories.",
    ),
    (
        "hiring",
        "Recruiter, HM & offer",
        "Recruiter screen, hiring manager call, final round, offer and negotiation.",
    ),
)
LEVELS = ("junior", "mid", "senior")


@dataclass(frozen=True)
class FollowUp:
    question: str
    answer: str


@dataclass(frozen=True)
class Question:
    id: str
    question: str
    level: str | None
    short: str
    answer: str
    follow_ups: tuple[FollowUp, ...]
    red_flags: tuple[str, ...]


@dataclass(frozen=True)
class Topic:
    id: str
    title: str
    description: str
    questions: tuple[Question, ...]


@dataclass(frozen=True)
class Section:
    id: str
    title: str
    description: str
    topics: tuple[Topic, ...]


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:120]


def _list_items(text: str) -> list[str]:
    """Top-level `- ` items, continuation lines joined."""
    items: list[str] = []
    for line in text.splitlines():
        if line.startswith("- "):
            items.append(line[2:].strip())
        elif line.strip() and items:
            items[-1] += " " + line.strip()
    return items


def _follow_up(item: str) -> FollowUp:
    m = re.match(r"\*\*(.+?)\*\*\s*(.*)", item)
    if not m:
        return FollowUp(question=item, answer="")
    return FollowUp(question=m.group(1).strip(), answer=m.group(2).strip(" —–-"))


def parse_question(topic_id: str, heading: str, body: str) -> Question:
    lines = body.strip().splitlines()
    level = None
    if lines and (m := re.match(r"^Level:\s*(\w+)\s*$", lines[0], re.I)):
        level = m.group(1).lower()
        if level not in LEVELS:
            raise ValueError(f"{topic_id}: bad level {level!r} in {heading!r}")
        lines = lines[1:]
    while lines and not lines[0].strip():
        lines = lines[1:]
    short: list[str] = []
    while lines and lines[0].startswith(">"):
        short.append(lines.pop(0).lstrip(">").strip())
    rest = "\n".join(lines)

    parts = re.split(r"^### (Follow-ups|Red flags)\s*$", rest, flags=re.M)
    answer, extra = parts[0].strip(), dict(zip(parts[1::2], parts[2::2], strict=True))
    return Question(
        id=f"{topic_id}/{slugify(heading)}",
        question=heading.strip(),
        level=level,
        short=" ".join(s for s in short if s),
        answer=answer,
        follow_ups=tuple(_follow_up(i) for i in _list_items(extra.get("Follow-ups", ""))),
        red_flags=tuple(_list_items(extra.get("Red flags", ""))),
    )


def parse(stem: str, text: str) -> Topic:
    title_m = re.search(r"^# (.+)$", text, re.M)
    if not title_m:
        raise ValueError(f"{stem}: missing '# Title'")
    topic_id = re.sub(r"^\d+-", "", stem)
    parts = re.split(r"^## (.+)$", text, flags=re.M)
    # parts = [preamble, q1, a1, q2, a2, ...]
    preamble = parts[0][title_m.end() :].strip() if title_m.start() < len(parts[0]) else ""
    questions = tuple(
        parse_question(topic_id, q, a) for q, a in zip(parts[1::2], parts[2::2], strict=True)
    )
    return Topic(
        id=topic_id,
        title=title_m.group(1).strip(),
        description=" ".join(preamble.split()),
        questions=questions,
    )


@cache
def load_bank() -> tuple[Section, ...]:
    return tuple(
        Section(
            id=sid,
            title=title,
            description=desc,
            topics=tuple(parse(p.stem, p.read_text()) for p in sorted((QA_DIR / sid).glob("*.md"))),
        )
        for sid, title, desc in SECTIONS
    )


@cache
def question_ids() -> frozenset[str]:
    return frozenset(q.id for s in load_bank() for t in s.topics for q in t.questions)
