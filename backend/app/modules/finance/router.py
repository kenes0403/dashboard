"""Finance: income and expenses, spending by month and category, things to buy."""

from datetime import date
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, HttpUrl, field_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.finance.models import FinanceSettings, Transaction, WishItem

router = APIRouter(prefix="/finance", tags=["finance"])

Kind = Literal["expense", "income"]
Currency = Literal["KZT", "USD", "EUR", "RUB"]
DEFAULT_CURRENCY: Currency = "KZT"
Money = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=2)]
Month = Annotated[str, Query(pattern=r"^[12]\d{3}-(0[1-9]|1[0-2])$", examples=["2026-12"])]


def _strip(v: str | None) -> str | None:
    return v.strip() if isinstance(v, str) else v


def _blank_to_none(v: str | None) -> str | None:
    return v.strip() or None if isinstance(v, str) else v


class TransactionIn(BaseModel):
    kind: Kind = "expense"
    amount: Money
    day: date
    category: str = Field(min_length=1, max_length=60)
    note: str | None = Field(default=None, max_length=2000)

    _category = field_validator("category", mode="before")(_strip)
    _clean = field_validator("note", mode="before")(_blank_to_none)


class TransactionOut(BaseModel):
    id: int
    kind: Kind
    amount: float
    day: date
    category: str
    note: str | None


class WishIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    price: Money | None = None
    url: HttpUrl | None = None
    note: str | None = Field(default=None, max_length=5000)

    _clean = field_validator("note", mode="before")(_blank_to_none)


class WishOut(BaseModel):
    id: int
    title: str
    price: float | None
    url: str | None
    note: str | None
    bought_on: date | None
    paid: float | None


class BuyIn(BaseModel):
    amount: Money
    day: date
    category: str = Field(min_length=1, max_length=60)

    _category = field_validator("category", mode="before")(_strip)


class MonthTotal(BaseModel):
    month: str  # YYYY-MM
    income: float
    expense: float


class CategoryTotal(BaseModel):
    category: str
    amount: float


class FinanceSummary(BaseModel):
    currency: Currency
    months: list[MonthTotal]  # 12 months, the asked one last
    expense_by_category: list[CategoryTotal]  # of the asked month, largest first
    income_by_category: list[CategoryTotal]
    categories: dict[Kind, list[str]]  # ever used, most frequent first
    planned_total: float  # expected price of what's still to buy


class SettingsIO(BaseModel):
    currency: Currency


def _bounds(month: str) -> tuple[date, date]:
    """First day of the month and of the next one."""
    y, m = int(month[:4]), int(month[5:])
    return date(y, m, 1), _shift(date(y, m, 1), 1)


def _shift(first: date, months: int) -> date:
    i = first.year * 12 + first.month - 1 + months
    return date(i // 12, i % 12 + 1, 1)


def _tx_out(t: Transaction) -> TransactionOut:
    return TransactionOut.model_validate(t, from_attributes=True)


def _wish_out(w: WishItem, t: Transaction | None) -> WishOut:
    return WishOut(
        id=w.id,
        title=w.title,
        price=float(w.price) if w.price is not None else None,
        url=w.url,
        note=w.note,
        bought_on=t.day if t else None,
        paid=float(t.amount) if t else None,
    )


async def _owned_tx(db: AsyncSession, item_id: int, user: User) -> Transaction:
    t = await db.get(Transaction, item_id)
    if t is None or t.user_id != user.id:
        raise HTTPException(404, "Transaction not found")
    return t


async def _owned_wish(db: AsyncSession, item_id: int, user: User) -> WishItem:
    w = await db.get(WishItem, item_id, with_for_update=True)
    if w is None or w.user_id != user.id:
        raise HTTPException(404, "Item not found")
    return w


# ---------------------------------------------------------------- transactions


@router.get("/transactions", response_model=list[TransactionOut])
async def list_transactions(
    month: Month, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[TransactionOut]:
    start, end = _bounds(month)
    rows = await db.scalars(
        select(Transaction)
        .where(Transaction.user_id == user.id, Transaction.day >= start, Transaction.day < end)
        .order_by(Transaction.day.desc(), Transaction.id.desc())
    )
    return [_tx_out(t) for t in rows]


@router.post("/transactions", response_model=TransactionOut, status_code=201)
async def create_transaction(
    body: TransactionIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> TransactionOut:
    t = Transaction(user_id=user.id, **body.model_dump())
    db.add(t)
    await db.commit()
    return _tx_out(t)


@router.put("/transactions/{item_id}", response_model=TransactionOut)
async def update_transaction(
    item_id: int,
    body: TransactionIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> TransactionOut:
    t = await _owned_tx(db, item_id, user)
    for k, v in body.model_dump().items():
        setattr(t, k, v)
    await db.commit()
    return _tx_out(t)


@router.delete("/transactions/{item_id}", status_code=204)
async def delete_transaction(
    item_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _owned_tx(db, item_id, user))
    await db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------- summary


@router.get("/summary", response_model=FinanceSummary)
async def summary(
    month: Month, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> FinanceSummary:
    start, end = _bounds(month)
    mine = Transaction.user_id == user.id
    bucket = func.to_char(Transaction.day, "YYYY-MM")
    total = func.sum(Transaction.amount)

    by_month = {
        (m, k): float(a)
        for m, k, a in await db.execute(
            select(bucket, Transaction.kind, total)
            .where(mine, Transaction.day >= _shift(start, -11), Transaction.day < end)
            .group_by(bucket, Transaction.kind)
        )
    }
    months = [f"{_shift(start, -i):%Y-%m}" for i in range(11, -1, -1)]

    by_category: dict[str, list[CategoryTotal]] = {"expense": [], "income": []}
    for k, c, a in await db.execute(
        select(Transaction.kind, Transaction.category, total)
        .where(mine, Transaction.day >= start, Transaction.day < end)
        .group_by(Transaction.kind, Transaction.category)
        .order_by(total.desc(), Transaction.category)
    ):
        by_category[k].append(CategoryTotal(category=c, amount=float(a)))

    used: dict[Kind, list[str]] = {"expense": [], "income": []}
    for kind in used:
        used[kind] = list(
            await db.scalars(
                select(Transaction.category)
                .where(mine, Transaction.kind == kind)
                .group_by(Transaction.category)
                .order_by(func.count().desc(), Transaction.category)
            )
        )

    planned = await db.scalar(
        select(func.sum(WishItem.price)).where(
            WishItem.user_id == user.id, WishItem.transaction_id.is_(None)
        )
    )
    prefs = await db.get(FinanceSettings, user.id)
    return FinanceSummary.model_validate(
        {
            "currency": prefs.currency if prefs else DEFAULT_CURRENCY,
            "months": [
                {
                    "month": m,
                    "income": by_month.get((m, "income"), 0),
                    "expense": by_month.get((m, "expense"), 0),
                }
                for m in months
            ],
            "expense_by_category": by_category["expense"],
            "income_by_category": by_category["income"],
            "categories": used,
            "planned_total": planned or 0,
        }
    )


@router.put("/settings", response_model=SettingsIO)
async def set_settings(
    body: SettingsIO, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> SettingsIO:
    """The currency is a label: amounts are not converted."""
    await db.execute(
        insert(FinanceSettings)
        .values(user_id=user.id, currency=body.currency)
        .on_conflict_do_update(index_elements=["user_id"], set_={"currency": body.currency})
    )
    await db.commit()
    return body


# ---------------------------------------------------------------- things to buy


@router.get("/wishes", response_model=list[WishOut])
async def list_wishes(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[WishOut]:
    rows = await db.execute(
        select(WishItem, Transaction)
        .outerjoin(Transaction, WishItem.transaction_id == Transaction.id)
        .where(WishItem.user_id == user.id)
        .order_by(WishItem.id.desc())
    )
    return [_wish_out(w, t) for w, t in rows]


def _wish_values(body: WishIn) -> dict[str, object]:
    return body.model_dump(exclude={"url"}) | {"url": str(body.url) if body.url else None}


@router.post("/wishes", response_model=WishOut, status_code=201)
async def create_wish(
    body: WishIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> WishOut:
    w = WishItem(user_id=user.id, **_wish_values(body))
    db.add(w)
    await db.commit()
    return _wish_out(w, None)


@router.put("/wishes/{item_id}", response_model=WishOut)
async def update_wish(
    item_id: int,
    body: WishIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> WishOut:
    w = await _owned_wish(db, item_id, user)
    for k, v in _wish_values(body).items():
        setattr(w, k, v)
    await db.commit()
    t = await db.get(Transaction, w.transaction_id) if w.transaction_id else None
    return _wish_out(w, t)


@router.delete("/wishes/{item_id}", status_code=204)
async def delete_wish(
    item_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    """Removes the item only; the expense of a bought one stays."""
    await db.delete(await _owned_wish(db, item_id, user))
    await db.commit()
    return Response(status_code=204)


@router.post("/wishes/{item_id}/buy", response_model=WishOut)
async def buy_wish(
    item_id: int,
    body: BuyIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> WishOut:
    w = await _owned_wish(db, item_id, user)
    if w.transaction_id is not None:
        raise HTTPException(409, "Already bought")
    t = Transaction(user_id=user.id, kind="expense", note=w.title, **body.model_dump())
    db.add(t)
    await db.flush()
    w.transaction_id = t.id
    await db.commit()
    return _wish_out(w, t)
