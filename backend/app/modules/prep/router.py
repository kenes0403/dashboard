"""Interview prep: a sectioned Q&A bank plus per-user marks ("known" / "review") and notes."""

from typing import Literal, cast

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.prep.bank import load_bank, question_ids
from app.modules.prep.models import PrepProgress

router = APIRouter(prefix="/prep", tags=["prep"])

Mark = Literal["known", "review"]
Level = Literal["junior", "mid", "senior"]


class FollowUpOut(BaseModel):
    question: str
    answer: str


class QuestionOut(BaseModel):
    id: str
    question: str
    level: Level | None
    short: str  # the 30-second answer
    answer: str  # details, markdown
    follow_ups: list[FollowUpOut]
    red_flags: list[str]
    status: Mark | None
    notes: str | None


class TopicOut(BaseModel):
    id: str
    title: str
    description: str
    questions: list[QuestionOut]


class SectionOut(BaseModel):
    id: str
    title: str
    description: str
    topics: list[TopicOut]


class MarkIn(BaseModel):
    question_id: str
    status: Mark | None  # null clears the mark


class NotesIn(BaseModel):
    question_id: str
    notes: str | None = Field(default=None, max_length=20_000)


@router.get("", response_model=list[SectionOut])
async def bank(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[SectionOut]:
    """Every section → topic → question, with the user's mark and notes."""
    rows = await db.execute(
        select(PrepProgress.question_id, PrepProgress.status, PrepProgress.notes).where(
            PrepProgress.user_id == user.id
        )
    )
    mine = {qid: (cast(Mark | None, st), notes) for qid, st, notes in rows}
    return [
        SectionOut(
            id=s.id,
            title=s.title,
            description=s.description,
            topics=[
                TopicOut(
                    id=t.id,
                    title=t.title,
                    description=t.description,
                    questions=[
                        QuestionOut(
                            id=q.id,
                            question=q.question,
                            level=cast(Level | None, q.level),
                            short=q.short,
                            answer=q.answer,
                            follow_ups=[
                                FollowUpOut(question=f.question, answer=f.answer)
                                for f in q.follow_ups
                            ],
                            red_flags=list(q.red_flags),
                            status=mine.get(q.id, (None, None))[0],
                            notes=mine.get(q.id, (None, None))[1],
                        )
                        for q in t.questions
                    ],
                )
                for t in s.topics
            ],
        )
        for s in load_bank()
    ]


async def _save(db: AsyncSession, user_id: int, qid: str, **values: str | None) -> None:
    if qid not in question_ids():
        raise HTTPException(404, "Question not found")
    stmt = insert(PrepProgress).values(user_id=user_id, question_id=qid, **values)
    await db.execute(
        stmt.on_conflict_do_update(index_elements=["user_id", "question_id"], set_=values)
    )
    # a row with neither a mark nor notes is noise
    await db.execute(
        delete(PrepProgress).where(
            PrepProgress.user_id == user_id,
            PrepProgress.question_id == qid,
            PrepProgress.status.is_(None),
            PrepProgress.notes.is_(None),
        )
    )
    await db.commit()


@router.put("/progress", status_code=204)
async def mark(
    body: MarkIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await _save(db, user.id, body.question_id, status=body.status)
    return Response(status_code=204)


@router.put("/notes", status_code=204)
async def notes(
    body: NotesIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    """Your own answer or story for a question; empty clears it."""
    text = (body.notes or "").strip() or None
    await _save(db, user.id, body.question_id, notes=text)
    return Response(status_code=204)
