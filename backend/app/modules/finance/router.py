"""Finance API: expenses, recurring payments, the USD/KZT rate and a monthly summary.

Every amount is stored in the currency it was paid in. Totals convert to the currency
asked for: an expense at the rate of the day it was spent, a recurring payment at today's.
"""

import calendar
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user
from app.auth.models import User
from app.db import get_session
from app.modules.finance import rates
from app.modules.finance.models import Expense, FxRate, Subscription

router = APIRouter(prefix="/finance", tags=["finance"])

Currency = Literal["USD", "KZT"]
Period = Literal["weekly", "monthly", "yearly"]
Category = Literal[
    "housing",
    "utilities",
    "groceries",
    "eating_out",
    "transport",
    "subscriptions",
    "health",
    "education",
    "kids",
    "shopping",
    "travel",
    "entertainment",
    "gifts",
    "other",
]
Amount = Field(gt=0, le=Decimal("999999999999.99"), max_digits=14, decimal_places=2)
PER_MONTH = {"weekly": 52 / 12, "monthly": 1.0, "yearly": 1 / 12}


# ------------------------------------------------------------------ schemas


class RateOut(BaseModel):
    usd_kzt: float
    day: date
    source: str


class RateIn(BaseModel):
    usd_kzt: float = Field(gt=1, lt=100_000)


class ExpenseIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    amount: Decimal = Amount
    currency: Currency = "KZT"
    category: Category = "other"
    spent_on: date | None = None  # default today
    notes: str | None = Field(default=None, max_length=5000)


class ExpensePatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(
        default=None, gt=0, le=Decimal("999999999999.99"), max_digits=14, decimal_places=2
    )
    currency: Currency | None = None
    category: Category | None = None
    spent_on: date | None = None
    notes: str | None = Field(default=None, max_length=5000)


class ExpenseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    amount: float
    currency: Currency
    rate: float
    category: Category
    spent_on: date
    notes: str | None
    subscription_id: int | None
    created_at: datetime


class RecurringIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    amount: Decimal = Amount
    currency: Currency = "USD"
    category: Category = "subscriptions"
    period: Period = "monthly"
    next_due: date
    active: bool = True
    url: str | None = Field(default=None, max_length=1000)
    notes: str | None = Field(default=None, max_length=5000)


class RecurringPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    amount: Decimal | None = Field(
        default=None, gt=0, le=Decimal("999999999999.99"), max_digits=14, decimal_places=2
    )
    currency: Currency | None = None
    category: Category | None = None
    period: Period | None = None
    next_due: date | None = None
    active: bool | None = None
    url: str | None = Field(default=None, max_length=1000)
    notes: str | None = Field(default=None, max_length=5000)


class RecurringOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    amount: float
    currency: Currency
    category: Category
    period: Period
    next_due: date
    active: bool
    url: str | None
    notes: str | None
    monthly: float  # per month, in its own currency


class PaidOut(BaseModel):
    expense: ExpenseOut
    subscription: RecurringOut


class CategoryTotal(BaseModel):
    category: Category
    total: float
    count: int


class MonthTotal(BaseModel):
    month: str  # YYYY-MM
    total: float


class Summary(BaseModel):
    month: str
    currency: Currency
    rate: RateOut
    total: float  # spent this month, in `currency`
    count: int
    prev_total: float  # the month before, same currency
    native: dict[str, float]  # this month's spending in each currency as paid
    by_category: list[CategoryTotal]  # biggest first
    months: list[MonthTotal]  # last 6 months, oldest first
    recurring_monthly: float  # active recurring payments per month, at today's rate
    recurring_count: int
    upcoming: list[RecurringOut]  # active, due in the next 14 days or overdue


# ------------------------------------------------------------------ helpers


def _sub_out(s: Subscription) -> RecurringOut:
    return RecurringOut(
        id=s.id,
        name=s.name,
        amount=float(s.amount),
        currency=s.currency,  # type: ignore[arg-type]
        category=s.category,  # type: ignore[arg-type]
        period=s.period,  # type: ignore[arg-type]
        next_due=s.next_due,
        active=s.active,
        url=s.url,
        notes=s.notes,
        monthly=round(float(s.amount) * PER_MONTH[s.period], 2),
    )


def next_after(d: date, period: str) -> date:
    """The next due date one period after `d` (Jan 31 + 1 month = Feb 28/29)."""
    if period == "weekly":
        return d + timedelta(days=7)
    months = 12 if period == "yearly" else 1
    y, m = divmod(d.month - 1 + months, 12)
    year, month = d.year + y, m + 1
    return date(year, month, min(d.day, calendar.monthrange(year, month)[1]))


def _month_bounds(month: str) -> tuple[date, date]:
    try:
        first = date.fromisoformat(f"{month}-01")
    except ValueError as e:
        raise HTTPException(422, "month must be YYYY-MM") from e
    return first, next_after(first, "monthly") - timedelta(days=1)


async def _expense(db: AsyncSession, eid: int, user: User) -> Expense:
    e = await db.get(Expense, eid)
    if e is None or e.user_id != user.id:
        raise HTTPException(404, "Expense not found")
    return e


async def _sub(db: AsyncSession, sid: int, user: User) -> Subscription:
    s = await db.get(Subscription, sid)
    if s is None or s.user_id != user.id:
        raise HTTPException(404, "Recurring payment not found")
    return s


# ------------------------------------------------------------------ rate


@router.get("/rate", response_model=RateOut)
async def get_rate(
    day: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> rates.Rate:
    """USD → KZT (National Bank of Kazakhstan), for `day` or today."""
    return await rates.rate_for(db, day)


@router.put("/rate", response_model=RateOut)
async def set_rate(
    body: RateIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> rates.Rate:
    """Override today's rate by hand (e.g. the rate your bank actually gave you)."""
    today = date.today()
    await rates.save(db, today, body.usd_kzt, "manual")
    await db.commit()
    return rates.Rate(body.usd_kzt, today, "manual")


@router.delete("/rate", response_model=RateOut)
async def reset_rate(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> rates.Rate:
    """Drop today's manual rate and go back to the official one."""
    row = await db.get(FxRate, date.today())
    if row is not None:
        await db.delete(row)
        await db.commit()
    rates._tried.pop(date.today(), None)
    return await rates.rate_for(db)


# ------------------------------------------------------------------ expenses


@router.get("/expenses", response_model=list[ExpenseOut])
async def list_expenses(
    month: str | None = Query(default=None, description="YYYY-MM; default: every expense"),
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> list[Expense]:
    q = select(Expense).where(Expense.user_id == user.id)
    if month:
        first, last = _month_bounds(month)
        q = q.where(Expense.spent_on.between(first, last))
    q = q.order_by(Expense.spent_on.desc(), Expense.id.desc())
    return list(await db.scalars(q))


@router.post("/expenses", response_model=ExpenseOut, status_code=201)
async def create_expense(
    body: ExpenseIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Expense:
    day = body.spent_on or date.today()
    rate = await rates.rate_for(db, day)
    e = Expense(user_id=user.id, rate=rate.usd_kzt, **body.model_dump() | {"spent_on": day})
    db.add(e)
    await db.commit()
    await db.refresh(e)
    return e


@router.patch("/expenses/{eid}", response_model=ExpenseOut)
async def update_expense(
    eid: int,
    body: ExpensePatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Expense:
    e = await _expense(db, eid, user)
    data = body.model_dump(exclude_unset=True)
    for k, v in data.items():
        if v is not None or k == "notes":
            setattr(e, k, v)
    if "spent_on" in data and data["spent_on"]:
        e.rate = (await rates.rate_for(db, e.spent_on)).usd_kzt
    await db.commit()
    await db.refresh(e)
    return e


@router.delete("/expenses/{eid}", status_code=204)
async def delete_expense(
    eid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    await db.delete(await _expense(db, eid, user))
    await db.commit()
    return Response(status_code=204)


# ------------------------------------------------------------------ recurring payments


@router.get("/subscriptions", response_model=list[RecurringOut])
async def list_subscriptions(
    user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> list[RecurringOut]:
    rows = await db.scalars(
        select(Subscription)
        .where(Subscription.user_id == user.id)
        .order_by(Subscription.active.desc(), Subscription.next_due, Subscription.id)
    )
    return [_sub_out(s) for s in rows]


@router.post("/subscriptions", response_model=RecurringOut, status_code=201)
async def create_subscription(
    body: RecurringIn,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> RecurringOut:
    s = Subscription(user_id=user.id, **body.model_dump())
    db.add(s)
    await db.commit()
    await db.refresh(s)
    return _sub_out(s)


@router.patch("/subscriptions/{sid}", response_model=RecurringOut)
async def update_subscription(
    sid: int,
    body: RecurringPatch,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> RecurringOut:
    s = await _sub(db, sid, user)
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is not None or k in ("url", "notes"):
            setattr(s, k, v)
    await db.commit()
    await db.refresh(s)
    return _sub_out(s)


@router.delete("/subscriptions/{sid}", status_code=204)
async def delete_subscription(
    sid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_session)
) -> Response:
    """Deletes the recurring payment; expenses already logged for it stay."""
    await db.delete(await _sub(db, sid, user))
    await db.commit()
    return Response(status_code=204)


@router.post("/subscriptions/{sid}/pay", response_model=PaidOut)
async def pay_subscription(
    sid: int,
    day: date | None = None,
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> PaidOut:
    """Log this period's payment as an expense (on `day`, default today) and move the due
    date one period forward."""
    s = await _sub(db, sid, user)
    paid = day or date.today()
    rate = await rates.rate_for(db, paid)
    e = Expense(
        user_id=user.id,
        title=s.name,
        amount=s.amount,
        currency=s.currency,
        rate=rate.usd_kzt,
        category=s.category,
        spent_on=paid,
        subscription_id=s.id,
    )
    db.add(e)
    s.next_due = next_after(s.next_due, s.period)
    await db.commit()
    await db.refresh(e)
    await db.refresh(s)
    return PaidOut(expense=ExpenseOut.model_validate(e), subscription=_sub_out(s))


# ------------------------------------------------------------------ summary


@router.get("/summary", response_model=Summary)
async def summary(
    month: str | None = Query(default=None, description="YYYY-MM; default this month"),
    currency: Currency = "USD",
    user: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> Summary:
    today = date.today()
    month = month or today.strftime("%Y-%m")
    first, last = _month_bounds(month)
    start = first
    for _ in range(5):
        start = (start - timedelta(days=1)).replace(day=1)
    rows = list(
        await db.scalars(
            select(Expense).where(Expense.user_id == user.id, Expense.spent_on.between(start, last))
        )
    )

    def conv(e: Expense) -> float:
        return rates.convert(float(e.amount), e.currency, currency, e.rate)

    by_month: dict[str, float] = defaultdict(float)
    for e in rows:
        by_month[e.spent_on.strftime("%Y-%m")] += conv(e)
    this = [e for e in rows if first <= e.spent_on <= last]
    cats: dict[str, list[float]] = defaultdict(list)
    native = {"USD": 0.0, "KZT": 0.0}
    for e in this:
        cats[e.category].append(conv(e))
        native[e.currency] += float(e.amount)

    months, d = [], start
    while d <= first:
        key = d.strftime("%Y-%m")
        months.append(MonthTotal(month=key, total=round(by_month.get(key, 0.0), 2)))
        d = next_after(d, "monthly")
    prev_key = months[-2].month if len(months) > 1 else ""

    rate = await rates.rate_for(db)
    subs = [
        s
        for s in await db.scalars(
            select(Subscription).where(Subscription.user_id == user.id, Subscription.active)
        )
    ]
    recurring = sum(
        rates.convert(float(s.amount) * PER_MONTH[s.period], s.currency, currency, rate.usd_kzt)
        for s in subs
    )
    soon = today + timedelta(days=14)
    upcoming = sorted((s for s in subs if s.next_due <= soon), key=lambda s: s.next_due)

    return Summary(
        month=month,
        currency=currency,
        rate=RateOut(usd_kzt=rate.usd_kzt, day=rate.day, source=rate.source),
        total=round(sum(conv(e) for e in this), 2),
        count=len(this),
        prev_total=round(by_month.get(prev_key, 0.0), 2),
        native={k: round(v, 2) for k, v in native.items()},
        by_category=sorted(
            (
                CategoryTotal(category=c, total=round(sum(v), 2), count=len(v))  # type: ignore[arg-type]
                for c, v in cats.items()
            ),
            key=lambda x: -x.total,
        ),
        months=months,
        recurring_monthly=round(recurring, 2),
        recurring_count=len(subs),
        upcoming=[_sub_out(s) for s in upcoming],
    )
