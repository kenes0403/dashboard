"""USD → KZT exchange rate: the National Bank of Kazakhstan's official rate, cached per day.

Order: a stored rate for the day (a manual one always wins) → fetch from the National Bank
→ a public fallback API → the latest stored rate before the day → DEFAULT_RATE.
Fetching happens at most once per DAY_RETRY seconds per day, so an offline server never
stalls every request.
"""

import logging
import time
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import date

import httpx
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.finance.models import FxRate

log = logging.getLogger("app.finance")

NBK_URL = "https://nationalbank.kz/rss/get_rates.cfm"
FALLBACK_URL = "https://open.er-api.com/v6/latest/USD"
DEFAULT_RATE = 500.0  # only until the first successful fetch
DAY_RETRY = 15 * 60
_tried: dict[date, float] = {}


@dataclass
class Rate:
    usd_kzt: float
    day: date  # the day the rate is for (may be earlier than asked when offline)
    source: str  # nbk | er-api | manual | default


def parse_nbk(xml: str) -> float | None:
    root = ET.fromstring(xml)
    for item in root.iter("item"):
        if (item.findtext("title") or "").strip() == "USD":
            value = float((item.findtext("description") or "0").replace(",", "."))
            quant = float(item.findtext("quant") or 1)
            return value / quant if value > 0 else None
    return None


async def fetch(day: date) -> tuple[float, str] | None:
    """The rate for `day` from the internet, or None when every source fails."""
    async with httpx.AsyncClient(timeout=6) as client:
        try:
            r = await client.get(NBK_URL, params={"fdate": day.strftime("%d.%m.%Y")})
            r.raise_for_status()
            if (v := parse_nbk(r.text)) is not None:
                return v, "nbk"
        except (httpx.HTTPError, ET.ParseError, ValueError) as e:
            log.warning("NBK rate for %s failed: %s", day, e)
        if day >= date.today():  # the fallback only knows today's rate
            try:
                r = await client.get(FALLBACK_URL)
                r.raise_for_status()
                v = float(r.json()["rates"]["KZT"])
                if v > 0:
                    return v, "er-api"
            except (httpx.HTTPError, KeyError, TypeError, ValueError) as e:
                log.warning("fallback rate failed: %s", e)
    return None


async def save(db: AsyncSession, day: date, value: float, source: str) -> None:
    stmt = insert(FxRate).values(day=day, usd_kzt=value, source=source)
    await db.execute(
        stmt.on_conflict_do_update(
            index_elements=[FxRate.day], set_={"usd_kzt": value, "source": source}
        )
    )


async def rate_for(db: AsyncSession, day: date | None = None) -> Rate:
    day = min(day or date.today(), date.today())
    row = await db.get(FxRate, day)
    if row is not None:
        return Rate(row.usd_kzt, row.day, row.source)
    if time.monotonic() - _tried.get(day, -DAY_RETRY) >= DAY_RETRY:
        _tried[day] = time.monotonic()
        got = await fetch(day)
        if got is not None:
            await save(db, day, *got)
            await db.commit()
            return Rate(got[0], day, got[1])
    prev = await db.scalar(select(FxRate).where(FxRate.day < day).order_by(FxRate.day.desc()))
    if prev is not None:
        return Rate(prev.usd_kzt, prev.day, prev.source)
    return Rate(DEFAULT_RATE, day, "default")


def convert(amount: float, currency: str, to: str, usd_kzt: float) -> float:
    if currency == to:
        return amount
    return amount * usd_kzt if currency == "USD" else amount / usd_kzt
