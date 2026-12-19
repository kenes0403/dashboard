"""Sport & health: weigh-ins with photos, workouts, complaints, illnesses and test results."""

from collections.abc import Sequence
from datetime import date
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Response, UploadFile
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from app.auth.deps import current_user
from app.auth.models import User
from app.db import Base, get_session
from app.modules.health.models import HealthFile, HealthRecord, WeightEntry, Workout

router = APIRouter(prefix="/health-log", tags=["health-log"])  # /health is the liveness probe

RecordKind = Literal["complaint", "illness", "test", "visit", "other"]
MAX_FILE_BYTES = 20 * 1024 * 1024
# Safe to show in the browser; anything else is only ever downloaded (no HTML or SVG scripts)
INLINE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"}


def _blank_to_none(v: str | None) -> str | None:
    return v.strip() or None if isinstance(v, str) else v


class FileOut(BaseModel):
    id: int
    filename: str
    content_type: str
    size: int


class WeightIn(BaseModel):
    weight_kg: float = Field(gt=0, le=700)
    note: str | None = Field(default=None, max_length=5000)

    _clean = field_validator("note", mode="before")(_blank_to_none)


class WeightOut(BaseModel):
    id: int
    day: date
    weight_kg: float
    note: str | None
    files: list[FileOut]


class WorkoutIn(BaseModel):
    day: date
    activity: str = Field(min_length=1, max_length=60)
    minutes: int | None = Field(default=None, gt=0, le=1440)
    distance_km: float | None = Field(default=None, gt=0, le=2000)
    note: str | None = Field(default=None, max_length=5000)

    _clean = field_validator("note", mode="before")(_blank_to_none)


class WorkoutOut(WorkoutIn):
    id: int


class RecordIn(BaseModel):
    kind: RecordKind
    title: str = Field(min_length=1, max_length=300)
    day: date
    resolved_on: date | None = None
    notes: str | None = Field(default=None, max_length=20_000)

    _clean = field_validator("notes", mode="before")(_blank_to_none)


class RecordOut(RecordIn):
    id: int
    files: list[FileOut]


async def _owned[T: (WeightEntry, Workout, HealthRecord, HealthFile)](
    db: AsyncSession, model: type[T], item_id: int, user: User
) -> T:
    item = await db.get(model, item_id)
    if item is None or item.user_id != user.id:
        raise HTTPException(404, "Not found")
    return item


async def _files(db: AsyncSession, user: User) -> Sequence[HealthFile]:
    """File details only: the bytes are a deferred column."""
    return (
        await db.scalars(
            select(HealthFile).where(HealthFile.user_id == user.id).order_by(HealthFile.id)
        )
    ).all()


def _file_out(f: HealthFile) -> FileOut:
    return FileOut(id=f.id, filename=f.filename, content_type=f.content_type, size=f.size)


def _weight_out(w: WeightEntry, files: Sequence[HealthFile]) -> WeightOut:
    return WeightOut(
        id=w.id,
        day=w.day,
        weight_kg=w.weight_kg,
        note=w.note,
        files=[_file_out(f) for f in files if f.weight_id == w.id],
    )


def _workout_out(w: Workout) -> WorkoutOut:
    return WorkoutOut(**{k: getattr(w, k) for k in WorkoutOut.model_fields})


def _record_out(r: HealthRecord, files: Sequence[HealthFile]) -> RecordOut:
    fields = {k: getattr(r, k) for k in RecordOut.model_fields if k != "files"}
    return RecordOut(**fields, files=[_file_out(f) for f in files if f.record_id == r.id])


async def _delete(db: AsyncSession, item: Base) -> Response:
    await db.delete(item)
    await db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------- weight


@router.get("/weight", response_model=list[WeightOut])
async def list_weight(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[WeightOut]:
    rows = await db.scalars(
        select(WeightEntry).where(WeightEntry.user_id == user.id).order_by(WeightEntry.day.desc())
    )
    files = await _files(db, user)
    return [_weight_out(w, files) for w in rows]


@router.put("/weight/{day}", response_model=WeightOut)
async def set_weight(
    day: date,
    body: WeightIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> WeightOut:
    """Log or correct the weight of a day; its photos stay."""
    values = body.model_dump()
    wid = await db.scalar(
        insert(WeightEntry)
        .values(user_id=user.id, day=day, **values)
        .on_conflict_do_update(index_elements=["user_id", "day"], set_=values)
        .returning(WeightEntry.id)
    )
    await db.commit()
    assert wid is not None
    return _weight_out(await _owned(db, WeightEntry, wid, user), await _files(db, user))


@router.delete("/weight/{item_id}", status_code=204)
async def delete_weight(
    item_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    return await _delete(db, await _owned(db, WeightEntry, item_id, user))


# ---------------------------------------------------------------- workouts


@router.get("/workouts", response_model=list[WorkoutOut])
async def list_workouts(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[WorkoutOut]:
    rows = await db.scalars(
        select(Workout)
        .where(Workout.user_id == user.id)
        .order_by(Workout.day.desc(), Workout.id.desc())
    )
    return [_workout_out(w) for w in rows]


@router.post("/workouts", response_model=WorkoutOut, status_code=201)
async def create_workout(
    body: WorkoutIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> WorkoutOut:
    w = Workout(user_id=user.id, **body.model_dump())
    db.add(w)
    await db.commit()
    return _workout_out(w)


@router.put("/workouts/{item_id}", response_model=WorkoutOut)
async def update_workout(
    item_id: int,
    body: WorkoutIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> WorkoutOut:
    w = await _owned(db, Workout, item_id, user)
    for k, v in body.model_dump().items():
        setattr(w, k, v)
    await db.commit()
    return _workout_out(w)


@router.delete("/workouts/{item_id}", status_code=204)
async def delete_workout(
    item_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    return await _delete(db, await _owned(db, Workout, item_id, user))


# ---------------------------------------------------------------- health records


@router.get("/records", response_model=list[RecordOut])
async def list_records(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[RecordOut]:
    rows = await db.scalars(
        select(HealthRecord)
        .where(HealthRecord.user_id == user.id)
        .order_by(HealthRecord.day.desc(), HealthRecord.id.desc())
    )
    files = await _files(db, user)
    return [_record_out(r, files) for r in rows]


@router.post("/records", response_model=RecordOut, status_code=201)
async def create_record(
    body: RecordIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> RecordOut:
    r = HealthRecord(user_id=user.id, **body.model_dump())
    db.add(r)
    await db.commit()
    return _record_out(r, [])


@router.put("/records/{item_id}", response_model=RecordOut)
async def update_record(
    item_id: int,
    body: RecordIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> RecordOut:
    r = await _owned(db, HealthRecord, item_id, user)
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    await db.commit()
    return _record_out(r, await _files(db, user))


@router.delete("/records/{item_id}", status_code=204)
async def delete_record(
    item_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    return await _delete(db, await _owned(db, HealthRecord, item_id, user))


# ---------------------------------------------------------------- files


async def _save_file(
    db: AsyncSession,
    user: User,
    file: UploadFile,
    *,
    weight_id: int | None = None,
    record_id: int | None = None,
) -> FileOut:
    data = await file.read(MAX_FILE_BYTES + 1)
    if len(data) > MAX_FILE_BYTES:
        raise HTTPException(413, "The file is larger than 20 MB")
    if not data:
        raise HTTPException(422, "The file is empty")
    f = HealthFile(
        user_id=user.id,
        weight_id=weight_id,
        record_id=record_id,
        filename=(file.filename or "file")[-255:],
        content_type=(file.content_type or "application/octet-stream")[:100],
        size=len(data),
        data=data,
    )
    db.add(f)
    await db.commit()
    return _file_out(f)


@router.post("/weight/{item_id}/files", response_model=FileOut, status_code=201)
async def add_weight_photo(
    item_id: int,
    file: UploadFile,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> FileOut:
    w = await _owned(db, WeightEntry, item_id, user)
    return await _save_file(db, user, file, weight_id=w.id)


@router.post("/records/{item_id}/files", response_model=FileOut, status_code=201)
async def add_record_file(
    item_id: int,
    file: UploadFile,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> FileOut:
    r = await _owned(db, HealthRecord, item_id, user)
    return await _save_file(db, user, file, record_id=r.id)


@router.get("/files/{file_id}", response_class=Response)
async def get_file(
    file_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    f = await db.scalar(
        select(HealthFile)
        .where(HealthFile.id == file_id, HealthFile.user_id == user.id)
        .options(undefer(HealthFile.data))
    )
    if f is None:
        raise HTTPException(404, "Not found")
    inline = f.content_type in INLINE_TYPES
    return Response(
        f.data,
        media_type=f.content_type if inline else "application/octet-stream",
        headers={
            "Content-Disposition": f"{'inline' if inline else 'attachment'}; "
            f"filename*=UTF-8''{quote(f.filename, safe='')}",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.delete("/files/{file_id}", status_code=204)
async def delete_file(
    file_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    return await _delete(db, await _owned(db, HealthFile, file_id, user))
