"""Certifications: paths of exams in order (Kubestronaut, AWS...), a roadmap of steps for
each exam, and the wall of passed certifications with their dates."""

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, HttpUrl, field_validator
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.education.models import Certification, CertPath, CertStep

router = APIRouter(prefix="/education/certs", tags=["certifications"])

Status = Literal["planned", "preparing", "passed"]
State = Literal["planned", "preparing", "active", "expiring", "expired"]
StepKind = Literal["course", "mock", "simulator", "practice", "lab", "book", "exam", "other"]
EXPIRING_DAYS = 90


def _blank(v: str | None) -> str | None:
    return v.strip() or None if isinstance(v, str) else v


# ------------------------------------------------------------------ schemas


class StepIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    kind: StepKind = "other"
    url: HttpUrl | None = None


class StepPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    kind: StepKind | None = None
    url: HttpUrl | None = None
    done: bool | None = None


class StepOut(BaseModel):
    id: int
    title: str
    kind: StepKind
    url: str | None
    done: bool
    done_on: date | None


class CertIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    code: str | None = Field(default=None, max_length=30)
    issuer: str | None = Field(default=None, max_length=100)
    color: str = Field(default="blue", max_length=20)
    image_url: HttpUrl | None = None
    status: Status = "planned"
    path_id: int | None = None
    target_date: date | None = None
    passed_on: date | None = None
    expires_on: date | None = None
    valid_months: int | None = Field(default=None, ge=1, le=240)
    credential_id: str | None = Field(default=None, max_length=200)
    credential_url: HttpUrl | None = None
    notes: str | None = Field(default=None, max_length=20_000)

    _clean = field_validator("code", "issuer", "credential_id", "notes", mode="before")(_blank)


class CertPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    code: str | None = Field(default=None, max_length=30)
    issuer: str | None = Field(default=None, max_length=100)
    color: str | None = Field(default=None, max_length=20)
    image_url: HttpUrl | None = None
    status: Status | None = None
    path_id: int | None = None
    target_date: date | None = None
    passed_on: date | None = None
    expires_on: date | None = None
    valid_months: int | None = Field(default=None, ge=1, le=240)
    credential_id: str | None = Field(default=None, max_length=200)
    credential_url: HttpUrl | None = None
    notes: str | None = Field(default=None, max_length=20_000)

    _clean = field_validator("code", "issuer", "credential_id", "notes", mode="before")(_blank)


class CertOut(BaseModel):
    id: int
    path_id: int | None
    name: str
    code: str | None
    issuer: str | None
    color: str
    image_url: str | None
    status: Status
    state: State  # status with dates applied: passed -> active / expiring / expired
    position: int
    target_date: date | None
    passed_on: date | None
    expires_on: date | None
    days_left: int | None  # until expiry (active) or until the target date (not passed)
    valid_months: int | None
    credential_id: str | None
    credential_url: str | None
    notes: str | None
    steps: list[StepOut]
    steps_done: int


class PathIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    color: str = Field(default="blue", max_length=20)

    _clean = field_validator("description", mode="before")(_blank)


class PathPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=100)
    description: str | None = Field(default=None, max_length=2000)
    color: str | None = Field(default=None, max_length=20)

    _clean = field_validator("description", mode="before")(_blank)


class PathOut(BaseModel):
    id: int
    name: str
    description: str | None
    color: str
    cert_ids: list[int]  # in order
    passed: int  # certifications in the path that are currently valid
    total: int


class CertStats(BaseModel):
    active: int
    expiring: int  # active, ending within 90 days
    expired: int
    preparing: int
    planned: int


class CertBoard(BaseModel):
    paths: list[PathOut]
    certs: list[CertOut]
    stats: CertStats


class OrderIn(BaseModel):
    ids: list[int] = Field(max_length=500)


class TemplateOut(BaseModel):
    key: str
    name: str
    description: str
    certs: list[str]  # codes, in order


# ------------------------------------------------------------------ templates

_K8S_LAB = [
    ("KodeKloud course", "course", "https://kodekloud.com/"),
    ("KodeKloud mock exams", "mock", "https://kodekloud.com/"),
    ("killer.sh simulator (2 sessions come with the exam)", "simulator", "https://killer.sh/"),
    ("Book the exam", "exam", None),
    ("Pass the exam", "exam", None),
]
_K8S_MCQ = [
    ("KodeKloud course", "course", "https://kodekloud.com/"),
    ("Practice tests", "practice", None),
    ("Book the exam", "exam", None),
    ("Pass the exam", "exam", None),
]
_AWS = [
    ("Video course", "course", None),
    ("Hands-on labs in your own account", "lab", None),
    ("Practice exams (aim for 80%+)", "practice", None),
    ("Review weak domains", "other", None),
    ("Book the exam", "exam", None),
    ("Pass the exam", "exam", None),
]

# key: (name, description, colour, [(code, name, issuer, valid months, steps)])
TEMPLATES: dict[str, tuple[str, str, str, list[tuple[str, str, str, int, list]]]] = {
    "kubestronaut": (
        "Kubestronaut",
        "All five CNCF Kubernetes certifications, held at the same time.",
        "blue",
        [
            ("KCNA", "Kubernetes and Cloud Native Associate", "CNCF", 24, _K8S_MCQ),
            ("KCSA", "Kubernetes and Cloud Native Security Associate", "CNCF", 24, _K8S_MCQ),
            ("CKAD", "Certified Kubernetes Application Developer", "CNCF", 24, _K8S_LAB),
            ("CKA", "Certified Kubernetes Administrator", "CNCF", 24, _K8S_LAB),
            ("CKS", "Certified Kubernetes Security Specialist", "CNCF", 24, _K8S_LAB),
        ],
    ),
    "aws": (
        "AWS",
        "From Cloud Practitioner to DevOps Engineer Professional.",
        "orange",
        [
            ("CLF-C02", "AWS Certified Cloud Practitioner", "AWS", 36, _AWS),
            ("SAA-C03", "AWS Certified Solutions Architect – Associate", "AWS", 36, _AWS),
            ("SOA-C03", "AWS Certified CloudOps Engineer – Associate", "AWS", 36, _AWS),
            ("DOP-C02", "AWS Certified DevOps Engineer – Professional", "AWS", 36, _AWS),
        ],
    ),
    "terraform": (
        "Terraform",
        "HashiCorp Terraform Associate.",
        "violet",
        [
            ("TA-004", "HashiCorp Certified: Terraform Associate", "HashiCorp", 24, _AWS[:1]
             + [("Practice exams", "practice", None), ("Book the exam", "exam", None),
                ("Pass the exam", "exam", None)]),
        ],
    ),
}  # fmt: skip


# ------------------------------------------------------------------ helpers


def add_months(d: date, months: int) -> date:
    """Same day `months` later, or the month's last day (Jan 31 + 1 = Feb 28)."""
    y, m = divmod(d.month - 1 + months, 12)
    year, month = d.year + y, m + 1
    for day in (d.day, 30, 29, 28):
        try:
            return date(year, month, min(d.day, day))
        except ValueError:
            continue
    return date(year, month, 28)


def _step_out(s: CertStep) -> StepOut:
    return StepOut.model_validate(
        {"id": s.id, "title": s.title, "kind": s.kind, "url": s.url, "done": bool(s.done),
         "done_on": s.done_on}
    )  # fmt: skip


def _state(c: Certification, today: date) -> State:
    if c.status != "passed":
        return "preparing" if c.status == "preparing" else "planned"
    if c.expires_on is None:
        return "active"
    if c.expires_on < today:
        return "expired"
    return "expiring" if (c.expires_on - today).days <= EXPIRING_DAYS else "active"


def _out(c: Certification, steps: list[CertStep], today: date) -> CertOut:
    state = _state(c, today)
    if c.status == "passed":
        days_left = (c.expires_on - today).days if c.expires_on else None
    else:
        days_left = (c.target_date - today).days if c.target_date else None
    return CertOut(
        id=c.id,
        path_id=c.path_id,
        name=c.name,
        code=c.code,
        issuer=c.issuer,
        color=c.color,
        image_url=c.image_url,
        status=c.status,  # type: ignore[arg-type]
        state=state,
        position=c.position,
        target_date=c.target_date,
        passed_on=c.passed_on,
        expires_on=c.expires_on,
        days_left=days_left,
        valid_months=c.valid_months,
        credential_id=c.credential_id,
        credential_url=c.credential_url,
        notes=c.notes,
        steps=[_step_out(s) for s in steps],
        steps_done=sum(s.done for s in steps),
    )


def _fill_expiry(c: Certification, fields: set[str]) -> None:
    """A passed exam with a validity and no expiry date gets one."""
    if (
        c.status == "passed"
        and c.passed_on
        and c.valid_months
        and (c.expires_on is None or "passed_on" in fields)
        and "expires_on" not in fields
    ):
        c.expires_on = add_months(c.passed_on, c.valid_months)


async def _cert(db: AsyncSession, cert_id: int, user: User) -> Certification:
    c = await db.get(Certification, cert_id)
    if c is None or c.user_id != user.id:
        raise HTTPException(404, "Certification not found")
    return c


async def _path(db: AsyncSession, path_id: int, user: User) -> CertPath:
    p = await db.get(CertPath, path_id)
    if p is None or p.user_id != user.id:
        raise HTTPException(404, "Path not found")
    return p


async def _step(db: AsyncSession, step_id: int, user: User) -> CertStep:
    s = await db.get(CertStep, step_id)
    if s is None:
        raise HTTPException(404, "Step not found")
    await _cert(db, s.cert_id, user)
    return s


async def _next_pos(db: AsyncSession, column, where) -> int:  # noqa: ANN001
    return (await db.scalar(select(func.coalesce(func.max(column), -1) + 1).where(where))) or 0


async def _steps_by_cert(db: AsyncSession, ids: list[int]) -> dict[int, list[CertStep]]:
    out: dict[int, list[CertStep]] = {i: [] for i in ids}
    rows = await db.scalars(
        select(CertStep).where(CertStep.cert_id.in_(ids)).order_by(CertStep.position, CertStep.id)
    )
    for s in rows:
        out[s.cert_id].append(s)
    return out


async def _one(db: AsyncSession, c: Certification, today: date) -> CertOut:
    return _out(c, (await _steps_by_cert(db, [c.id]))[c.id], today)


# ------------------------------------------------------------------ board


@router.get("", response_model=CertBoard)
async def board(
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> CertBoard:
    """Paths with their exams in order, every certification with its steps, and counts."""
    day = today or date.today()
    paths = list(
        await db.scalars(
            select(CertPath)
            .where(CertPath.user_id == user.id)
            .order_by(CertPath.position, CertPath.id)
        )
    )
    certs = list(
        await db.scalars(
            select(Certification)
            .where(Certification.user_id == user.id)
            .order_by(Certification.position, Certification.id)
        )
    )
    steps = await _steps_by_cert(db, [c.id for c in certs])
    outs = [_out(c, steps[c.id], day) for c in certs]
    valid = ("active", "expiring")
    return CertBoard(
        paths=[
            PathOut(
                id=p.id,
                name=p.name,
                description=p.description,
                color=p.color,
                cert_ids=[c.id for c in outs if c.path_id == p.id],
                passed=sum(1 for c in outs if c.path_id == p.id and c.state in valid),
                total=sum(1 for c in outs if c.path_id == p.id),
            )
            for p in paths
        ],
        certs=outs,
        stats=CertStats(
            active=sum(c.state in valid for c in outs),
            expiring=sum(c.state == "expiring" for c in outs),
            expired=sum(c.state == "expired" for c in outs),
            preparing=sum(c.state == "preparing" for c in outs),
            planned=sum(c.state == "planned" for c in outs),
        ),
    )


# ------------------------------------------------------------------ certifications


@router.post("", response_model=CertOut, status_code=201)
async def create_cert(
    body: CertIn,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> CertOut:
    if body.path_id is not None:
        await _path(db, body.path_id, user)
    data = body.model_dump()
    for k in ("image_url", "credential_url"):
        data[k] = str(data[k]) if data[k] else None
    pos = await _next_pos(db, Certification.position, Certification.user_id == user.id)
    c = Certification(user_id=user.id, position=pos, **data)
    _fill_expiry(c, body.model_fields_set)
    db.add(c)
    await db.commit()
    return await _one(db, c, today or date.today())


@router.patch("/{cert_id}", response_model=CertOut)
async def update_cert(
    cert_id: int,
    body: CertPatch,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> CertOut:
    c = await _cert(db, cert_id, user)
    fields = body.model_fields_set
    if "path_id" in fields and body.path_id is not None:
        await _path(db, body.path_id, user)
    for k in fields:
        v = getattr(body, k)
        if k in ("image_url", "credential_url"):
            v = str(v) if v else None
        if k in ("name", "status", "color") and v is None:
            continue
        setattr(c, k, v)
    if "path_id" in fields and body.path_id is not None:
        c.position = await _next_pos(
            db, Certification.position, Certification.path_id == body.path_id
        )
    _fill_expiry(c, fields)
    await db.commit()
    return await _one(db, c, today or date.today())


@router.delete("/{cert_id}", status_code=204)
async def delete_cert(
    cert_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _cert(db, cert_id, user))
    await db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------ steps


@router.post("/{cert_id}/steps", response_model=StepOut, status_code=201)
async def add_step(
    cert_id: int,
    body: StepIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> StepOut:
    await _cert(db, cert_id, user)
    s = CertStep(
        cert_id=cert_id,
        title=body.title.strip(),
        kind=body.kind,
        url=str(body.url) if body.url else None,
        position=await _next_pos(db, CertStep.position, CertStep.cert_id == cert_id),
    )
    db.add(s)
    await db.commit()
    return _step_out(s)


@router.patch("/steps/{step_id}", response_model=StepOut)
async def update_step(
    step_id: int,
    body: StepPatch,
    today: date | None = Query(default=None),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> StepOut:
    s = await _step(db, step_id, user)
    fields = body.model_fields_set
    if "title" in fields and body.title:
        s.title = body.title.strip()
    if "kind" in fields and body.kind:
        s.kind = body.kind
    if "url" in fields:
        s.url = str(body.url) if body.url else None
    if "done" in fields and body.done is not None:
        s.done = body.done
        s.done_on = (today or date.today()) if body.done else None
        # ticking a step starts the preparation
        c = await db.get(Certification, s.cert_id)
        if body.done and c is not None and c.status == "planned":
            c.status = "preparing"
    await db.commit()
    return _step_out(s)


@router.delete("/steps/{step_id}", status_code=204)
async def delete_step(
    step_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _step(db, step_id, user))
    await db.commit()
    return Response(status_code=204)


@router.put("/{cert_id}/steps/order", status_code=204)
async def order_steps(
    cert_id: int,
    body: OrderIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Response:
    await _cert(db, cert_id, user)
    rows = {s.id: s for s in await db.scalars(select(CertStep).where(CertStep.cert_id == cert_id))}
    for i, sid in enumerate(body.ids):
        if sid in rows:
            rows[sid].position = i
    await db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------ paths


def _path_out(p: CertPath) -> PathOut:
    return PathOut(
        id=p.id, name=p.name, description=p.description, color=p.color, cert_ids=[], passed=0,
        total=0,
    )  # fmt: skip


@router.post("/paths", response_model=PathOut, status_code=201)
async def create_path(
    body: PathIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> PathOut:
    p = CertPath(
        user_id=user.id,
        position=await _next_pos(db, CertPath.position, CertPath.user_id == user.id),
        **body.model_dump(),
    )
    db.add(p)
    await db.commit()
    return _path_out(p)


@router.patch("/paths/{path_id}", response_model=PathOut)
async def update_path(
    path_id: int,
    body: PathPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> PathOut:
    p = await _path(db, path_id, user)
    for k in body.model_fields_set:
        v = getattr(body, k)
        if k != "description" and v is None:
            continue
        setattr(p, k, v)
    await db.commit()
    return _path_out(p)


@router.delete("/paths/{path_id}", status_code=204)
async def delete_path(
    path_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    """Delete a path; its certifications stay, outside any path."""
    await db.delete(await _path(db, path_id, user))
    await db.commit()
    return Response(status_code=204)


@router.put("/paths/{path_id}/order", status_code=204)
async def order_path(
    path_id: int,
    body: OrderIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Response:
    """Set the order of a path's exams."""
    await _path(db, path_id, user)
    rows = {
        c.id: c
        for c in await db.scalars(select(Certification).where(Certification.path_id == path_id))
    }
    for i, cid in enumerate(body.ids):
        if cid in rows:
            rows[cid].position = i
    await db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------ templates


@router.get("/templates", response_model=list[TemplateOut])
async def templates(user: User = Depends(current_user)) -> list[TemplateOut]:
    return [
        TemplateOut(key=k, name=n, description=d, certs=[c[0] for c in certs])
        for k, (n, d, _, certs) in TEMPLATES.items()
    ]


@router.post("/templates/{key}", response_model=PathOut, status_code=201)
async def apply_template(
    key: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> PathOut:
    """Create the path with its exams and their roadmaps. Exams you already have (same code)
    join the path as they are."""
    if key not in TEMPLATES:
        raise HTTPException(404, "Template not found")
    name, desc, color, certs = TEMPLATES[key]
    p = CertPath(
        user_id=user.id,
        name=name,
        description=desc,
        color=color,
        position=await _next_pos(db, CertPath.position, CertPath.user_id == user.id),
    )
    db.add(p)
    await db.flush()
    mine = {
        (c.code or "").upper(): c
        for c in await db.scalars(select(Certification).where(Certification.user_id == user.id))
        if c.code
    }
    for i, (code, cname, issuer, months, steps) in enumerate(certs):
        have = mine.get(code.upper())
        if have is not None:
            have.path_id, have.position = p.id, i
            continue
        c = Certification(
            user_id=user.id,
            path_id=p.id,
            position=i,
            name=cname,
            code=code,
            issuer=issuer,
            color=color,
            valid_months=months,
            status="planned",
        )
        db.add(c)
        await db.flush()
        for j, (title, kind, url) in enumerate(steps):
            db.add(CertStep(cert_id=c.id, title=title, kind=kind, url=url, position=j))
    await db.commit()
    return _path_out(p)
