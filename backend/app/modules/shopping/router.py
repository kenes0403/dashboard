"""Shared shopping list. Items to buy are grouped by store; bought items stay in "Bought"
to add again with one tap, until cleared."""

from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import current_user, shared_user
from app.auth.models import User
from app.db import get_session
from app.modules.shopping.models import ShoppingItem, ShoppingStore

router = APIRouter(prefix="/shopping", tags=["shopping"])

DEFAULT_STORES = [("Costco", "red"), ("H-E-B", "orange"), ("Target", "magenta")]


class StoreIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str = Field(default="blue", max_length=20)


class StorePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=60)
    color: str | None = Field(default=None, max_length=20)


class StoreOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    color: str
    position: int


class ItemIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    qty: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=300)
    store_id: int | None = None


class ItemPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    qty: str | None = Field(default=None, max_length=40)
    note: str | None = Field(default=None, max_length=300)
    store_id: int | None = None
    done: bool | None = None


class ItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    qty: str | None
    note: str | None
    store_id: int | None
    done: bool
    done_at: datetime | None
    added_by_id: int | None
    created_at: datetime


class ShoppingList(BaseModel):
    stores: list[StoreOut]
    items: list[ItemOut]


class ClearIn(BaseModel):
    store_id: int | None = None


async def _stores(db: AsyncSession, owner: User) -> list[ShoppingStore]:
    q = select(ShoppingStore).where(ShoppingStore.user_id == owner.id)
    rows = list(await db.scalars(q.order_by(ShoppingStore.position, ShoppingStore.id)))
    if not rows:
        rows = [
            ShoppingStore(user_id=owner.id, name=n, color=c, position=i)
            for i, (n, c) in enumerate(DEFAULT_STORES)
        ]
        db.add_all(rows)
        await db.commit()
    return rows


async def _store_id(db: AsyncSession, owner: User, sid: int | None) -> int | None:
    if sid is None:
        return None
    s = await db.get(ShoppingStore, sid)
    if s is None or s.user_id != owner.id:
        raise HTTPException(404, "Store not found")
    return s.id


async def _item(db: AsyncSession, owner: User, iid: int) -> ShoppingItem:
    i = await db.get(ShoppingItem, iid)
    if i is None or i.user_id != owner.id:
        raise HTTPException(404, "Item not found")
    return i


@router.get("", response_model=ShoppingList)
async def get_list(
    owner: User = Depends(shared_user), db: AsyncSession = Depends(get_session)
) -> ShoppingList:
    stores = await _stores(db, owner)
    items = await db.scalars(
        select(ShoppingItem)
        .where(ShoppingItem.user_id == owner.id)
        .order_by(ShoppingItem.done, ShoppingItem.done_at.desc(), ShoppingItem.id)
    )
    return ShoppingList(
        stores=[StoreOut.model_validate(s) for s in stores],
        items=[ItemOut.model_validate(i) for i in items],
    )


@router.post("/items", response_model=ItemOut, status_code=201)
async def add_item(
    body: ItemIn,
    owner: User = Depends(shared_user),
    me: User = Depends(current_user),
    db: AsyncSession = Depends(get_session),
) -> ShoppingItem:
    """Add an item. The same name already on the list (to buy or bought) is brought back
    instead of duplicated."""
    store_id = await _store_id(db, owner, body.store_id)
    name = body.name.strip()
    same = await db.scalar(
        select(ShoppingItem).where(
            ShoppingItem.user_id == owner.id, func.lower(ShoppingItem.name) == name.lower()
        )
    )
    if same is not None:
        same.done, same.done_at = False, None
        same.store_id = store_id if body.store_id is not None else same.store_id
        if body.qty is not None:
            same.qty = body.qty
        if body.note is not None:
            same.note = body.note
        same.added_by_id = me.id
        item = same
    else:
        item = ShoppingItem(
            user_id=owner.id,
            added_by_id=me.id,
            name=name,
            qty=body.qty,
            note=body.note,
            store_id=store_id,
        )
        db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


@router.patch("/items/{item_id}", response_model=ItemOut)
async def update_item(
    item_id: int,
    body: ItemPatch,
    owner: User = Depends(shared_user),
    db: AsyncSession = Depends(get_session),
) -> ShoppingItem:
    item = await _item(db, owner, item_id)
    data = body.model_dump(exclude_unset=True)
    if "store_id" in data:
        item.store_id = await _store_id(db, owner, data.pop("store_id"))
    if "done" in data:
        done = bool(data.pop("done"))
        item.done, item.done_at = done, (datetime.now(UTC) if done else None)
    for k, v in data.items():
        if k == "name" and v is None:
            continue
        setattr(item, k, v)
    await db.commit()
    await db.refresh(item)
    return item


@router.delete("/items/{item_id}", status_code=204)
async def delete_item(
    item_id: int, owner: User = Depends(shared_user), db: AsyncSession = Depends(get_session)
) -> None:
    await db.delete(await _item(db, owner, item_id))
    await db.commit()


@router.post("/clear", status_code=204)
async def clear_bought(
    body: ClearIn, owner: User = Depends(shared_user), db: AsyncSession = Depends(get_session)
) -> None:
    """Delete the bought items (of one store, or all)."""
    q = delete(ShoppingItem).where(ShoppingItem.user_id == owner.id, ShoppingItem.done.is_(True))
    if body.store_id is not None:
        q = q.where(ShoppingItem.store_id == body.store_id)
    await db.execute(q)
    await db.commit()


@router.post("/stores", response_model=StoreOut, status_code=201)
async def add_store(
    body: StoreIn, owner: User = Depends(shared_user), db: AsyncSession = Depends(get_session)
) -> ShoppingStore:
    stores = await _stores(db, owner)
    s = ShoppingStore(
        user_id=owner.id,
        name=body.name.strip(),
        color=body.color,
        position=max((x.position for x in stores), default=-1) + 1,
    )
    db.add(s)
    await db.commit()
    await db.refresh(s)
    return s


@router.patch("/stores/{store_id}", response_model=StoreOut)
async def update_store(
    store_id: int,
    body: StorePatch,
    owner: User = Depends(shared_user),
    db: AsyncSession = Depends(get_session),
) -> ShoppingStore:
    s = await db.get(ShoppingStore, await _store_id(db, owner, store_id))
    assert s is not None
    for k, v in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(s, k, v.strip() if k == "name" else v)
    await db.commit()
    await db.refresh(s)
    return s


@router.delete("/stores/{store_id}", status_code=204)
async def delete_store(
    store_id: int, owner: User = Depends(shared_user), db: AsyncSession = Depends(get_session)
) -> None:
    """Its items stay on the list, under "Anywhere"."""
    sid = await _store_id(db, owner, store_id)
    await db.execute(update(ShoppingItem).where(ShoppingItem.store_id == sid).values(store_id=None))
    await db.execute(delete(ShoppingStore).where(ShoppingStore.id == sid))
    await db.commit()
