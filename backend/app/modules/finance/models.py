"""Finance: expenses, income and recurring payments (subscriptions, rent) in USD and KZT."""

from datetime import date
from decimal import Decimal

from sqlalchemy import Boolean, Date, Float, ForeignKey, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin

CURRENCIES = ("USD", "KZT")
PERIODS = ("weekly", "monthly", "yearly")


class Expense(TimestampMixin, Base):
    """A money entry: an expense, or income when kind == "income"."""

    __tablename__ = "expenses"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10), default="expense", server_default="expense")
    title: Mapped[str] = mapped_column(String(200))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency: Mapped[str] = mapped_column(String(3))
    # KZT per 1 USD on the day it was spent: totals convert at the rate of that day
    rate: Mapped[float] = mapped_column(Float)
    category: Mapped[str] = mapped_column(String(30), default="other")
    spent_on: Mapped[date] = mapped_column(Date, index=True)
    notes: Mapped[str | None] = mapped_column(Text)
    # set when the expense is a payment of a recurring item
    subscription_id: Mapped[int | None] = mapped_column(
        ForeignKey("subscriptions.id", ondelete="SET NULL")
    )
    # who logged it: Finance is shared by the household, user_id is the owner's
    added_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class Subscription(TimestampMixin, Base):
    """A recurring payment: Netflix, ChatGPT, rent, internet..."""

    __tablename__ = "subscriptions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(200))
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    currency: Mapped[str] = mapped_column(String(3))
    category: Mapped[str] = mapped_column(String(30), default="subscriptions")
    period: Mapped[str] = mapped_column(String(10), default="monthly")
    next_due: Mapped[date] = mapped_column(Date)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    url: Mapped[str | None] = mapped_column(String(1000))
    notes: Mapped[str | None] = mapped_column(Text)


class FxRate(Base):
    """USD → KZT rate per day (National Bank of Kazakhstan, a fallback API, or set by hand)."""

    __tablename__ = "fx_rates"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    usd_kzt: Mapped[float] = mapped_column(Float)
    source: Mapped[str] = mapped_column(String(20))  # nbk | er-api | manual
