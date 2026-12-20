"""Jobright CSV import and the hand-off from an application to an interview card."""

import csv
import io
import re
from dataclasses import dataclass, field
from datetime import date
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.applications.models import INTERVIEWING, Application
from app.modules.dashboard import quota
from app.modules.interviews.models import InterviewProcess

# Jobright export columns ("Export applications" in the Jobright tracker)
COL_TITLE = "Job Title"
COL_COMPANY = "Company Name"
REQUIRED = (COL_TITLE, COL_COMPANY)
MAX_ROWS = 5000


class BadFile(ValueError):
    """The file is not a Jobright export we can read."""


def map_status(raw: str) -> tuple[str, bool]:
    """Jobright status -> (our status, archived). Unknown statuses count as applied."""
    s = raw.strip().lower()
    if "reject" in s or "declin" in s or "not selected" in s:
        return "rejected", False
    if "offer" in s:
        return "offer", False
    if "interview" in s or "screen" in s or "assessment" in s:
        return "interview", False
    if "withdr" in s:
        return "withdrawn", False
    if "archiv" in s:
        return "applied", True
    return "applied", False


def _date(v: str) -> date | None:
    try:
        return date.fromisoformat(v.strip()[:10])
    except ValueError:
        return None


def _str(v: str | None, limit: int) -> str | None:
    v = (v or "").strip()
    return v[:limit] if v else None


def _yes(v: str | None) -> bool:
    return (v or "").strip().lower() in ("yes", "true", "1", "y")


_DEVOPS = re.compile(
    r"devops|dev ops|\bsre\b|site reliability|platform|cloud|kubernetes|infrastructure", re.I
)
_SUPPORT = re.compile(
    r"support|system administrator|systems administrator|sysadmin|help ?desk|service desk"
    r"|desktop|it specialist|it technician|technical specialist|\bnoc\b",
    re.I,
)


def guess_track(title: str) -> str:
    """Support / sysadmin titles go to the support track; everything else is DevOps/SRE."""
    return "support" if _SUPPORT.search(title) and not _DEVOPS.search(title) else "devops"


def make_key(company: str, title: str, url: str | None, applied_on: date | None) -> str:
    if url:
        return url.strip().rstrip("/")[:1100]
    return f"{company}|{title}|{applied_on or ''}".lower()[:1100]


@dataclass
class Row:
    company: str
    title: str
    location: str | None
    work_model: str | None
    salary: str | None
    url: str | None
    applied_on: date | None
    raw_status: str
    status: str
    status_on: date | None
    archived: bool
    job_closed: bool
    notes: str | None

    @property
    def key(self) -> str:
        return make_key(self.company, self.title, self.url, self.applied_on)


def parse_jobright(text: str) -> tuple[list[Row], list[str]]:
    """Parse a Jobright applications export. Returns rows and per-line problems."""
    reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff")))
    headers = [h.strip() for h in (reader.fieldnames or [])]
    missing = [h for h in REQUIRED if h not in headers]
    if missing:
        raise BadFile(
            f"Not a Jobright export: missing column(s) {', '.join(missing)}. "
            f"Expected columns like {COL_TITLE}, {COL_COMPANY}, Application URL, Status."
        )
    rows: list[Row] = []
    errors: list[str] = []
    for n, raw in enumerate(reader, start=2):  # line 1 is the header
        if n - 1 > MAX_ROWS:
            errors.append(f"only the first {MAX_ROWS} rows were imported")
            break
        r = {(k or "").strip(): (v or "") for k, v in raw.items() if isinstance(v, str)}
        if not any(v.strip() for v in r.values()):
            continue
        company, title = _str(r.get(COL_COMPANY), 200), _str(r.get(COL_TITLE), 300)
        if not company or not title:
            errors.append(f"line {n}: no company or job title, skipped")
            continue
        raw_status = (r.get("Status") or "").strip() or "Applied"
        status, archived_by_status = map_status(raw_status)
        applied_on = _date(r.get("Applied Date", ""))
        rows.append(
            Row(
                company=company,
                title=title,
                location=_str(r.get("Location"), 300),
                work_model=_str(r.get("Work Model"), 50),
                salary=_str(r.get("Salary"), 100),
                url=_str(r.get("Application URL"), 1000),
                applied_on=applied_on,
                raw_status=raw_status[:50],
                status=status,
                status_on=_date(r.get("Status Date", "")) or applied_on,
                archived=archived_by_status or _yes(r.get("Archived")),
                job_closed=_yes(r.get("Job Closed")),
                notes=_str(r.get("Notes"), 10_000),
            )
        )
    return rows, errors


@dataclass
class ImportResult:
    total: int = 0
    created: int = 0
    updated: int = 0
    unchanged: int = 0
    interviews: list[int] = field(default_factory=list)  # new interview card ids
    errors: list[str] = field(default_factory=list)


def _apply(a: Application, row: Row, new: bool) -> bool:
    """Copy imported fields onto an application. Returns True if anything changed."""
    fields: dict[str, Any] = {
        "company": row.company,
        "title": row.title,
        "location": row.location,
        "work_model": row.work_model,
        "salary": row.salary,
        "url": row.url,
        "applied_on": row.applied_on,
        "archived": row.archived,
        "job_closed": row.job_closed,
    }
    # The source reported a new status (or this is a new row): take it.
    # Otherwise keep whatever was set here by hand.
    if new or row.raw_status != a.import_status:
        fields.update(status=row.status, status_on=row.status_on, import_status=row.raw_status)
    if row.notes and not a.notes:  # never overwrite notes written here
        fields["notes"] = row.notes
    changed = False
    for k, v in fields.items():
        if getattr(a, k) != v:
            setattr(a, k, v)
            changed = True
    return changed


async def start_interview(db: AsyncSession, a: Application) -> InterviewProcess | None:
    """Create the interview card for an application (once). Caller commits and defers the brief."""
    if a.interview_id is not None:
        return None
    top = await db.scalar(
        select(func.coalesce(func.min(InterviewProcess.position), 1) - 1).where(
            InterviewProcess.user_id == a.user_id
        )
    )
    notes = [f"Applied {a.applied_on.isoformat()}" if a.applied_on else None, a.notes]
    p = InterviewProcess(
        user_id=a.user_id,
        position=top,
        company=a.company,
        role=a.title[:200],
        stage="offer" if a.status == "offer" else "screening",
        job_url=a.url,
        location=", ".join(x for x in (a.location, a.work_model) if x)[:200] or None,
        compensation=a.salary,
        source="Jobright" if a.source == "jobright" else None,
        notes="\n".join(x for x in notes if x) or None,
        brief_status="running",
    )
    db.add(p)
    await db.flush()
    a.interview_id = p.id
    return p


async def import_jobright(db: AsyncSession, user_id: int, text: str) -> ImportResult:
    rows, errors = parse_jobright(text)
    res = ImportResult(total=len(rows), errors=errors)
    existing = {
        a.key: a
        for a in await db.scalars(select(Application).where(Application.user_id == user_id))
    }
    seen: set[str] = set()
    for row in rows:
        key = row.key
        a = existing.get(key)
        if a is None:
            a = Application(
                user_id=user_id, key=key, source="jobright", track=guess_track(row.title)
            )
            _apply(a, row, new=True)
            db.add(a)
            existing[key] = a
            res.created += 1
        elif _apply(a, row, new=False):
            if key not in seen:  # a duplicate line in one file is not an extra update
                res.updated += 1
        elif key not in seen:
            res.unchanged += 1
        seen.add(key)
        if a.status in INTERVIEWING and not a.archived:
            p = await start_interview(db, a)
            if p is not None:
                res.interviews.append(p.id)
    await db.flush()
    await quota.sync_applications(db, user_id, {existing[k].applied_on for k in seen})
    await db.commit()
    return res
