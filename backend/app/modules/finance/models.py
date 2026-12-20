"""Finance: income, expenses and the list of things to buy."""

from datetime import date
from decimal import Decimal

from sqlalchemy import Date, ForeignKey, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, TimestampMixin


class FinanceSettings(Base):
    __tablename__ = "finance_settings"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    currency: Mapped[str] = mapped_column(String(3))  # one currency for everything


class Transaction(TimestampMixin, Base):
    __tablename__ = "finance_transactions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))  # expense | income
    amount: Mapped[Decimal] = mapped_column(Numeric(14, 2))  # always positive
    day: Mapped[date] = mapped_column(Date, index=True)
    category: Mapped[str] = mapped_column(String(60))
    note: Mapped[str | None] = mapped_column(Text)


class WishItem(TimestampMixin, Base):
    """Something to buy. Buying it records an expense and links it here."""

    __tablename__ = "finance_wishes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300))
    price: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))  # expected price
    url: Mapped[str | None] = mapped_column(String(1000))
    note: Mapped[str | None] = mapped_column(Text)
    transaction_id: Mapped[int | None] = mapped_column(
        # deleting the expense puts the item back on the list
        ForeignKey("finance_transactions.id", ondelete="SET NULL"),
        unique=True,
    )
