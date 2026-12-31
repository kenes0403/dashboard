import {
  Check,
  ChevronDown,
  Pencil,
  Plus,
  RotateCcw,
  ShoppingCart,
  Store as StoreIcon,
  Trash2,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { firstName, useHousehold, usePeople } from "@/api/household";
import {
  type ShopItem,
  type ShopStore,
  useAddItem,
  useClearBought,
  useDeleteItem,
  useDeleteStore,
  useSaveStore,
  useShopping,
  useUpdateItem,
} from "@/api/shopping";
import { ColorPicker, EmptyState, PageHeader } from "@/components/common";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { seriesVar } from "@/lib/colors";
import { cn } from "@/lib/utils";

const ANYWHERE = 0; // pseudo store id for items with no store
const FILTER_KEY = "lifeos.shopping.filter";
const STORE_KEY = "lifeos.shopping.addTo";

type Filter = number | "all";

function loadFilter(): Filter {
  const v = localStorage.getItem(FILTER_KEY);
  return v === null || v === "all" ? "all" : Number(v);
}

// ------------------------------------------------------------------ rows

function ItemRow({
  item,
  by,
  onToggle,
  onEdit,
}: {
  item: ShopItem;
  by?: string;
  onToggle: () => void;
  onEdit: () => void;
}) {
  return (
    <li className="group/item flex items-center gap-1">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={item.done}
        aria-label={`${item.name}: ${item.done ? "bought, tap to buy again" : "mark bought"}`}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted/60"
      >
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
            item.done
              ? "border-[var(--series-green)] bg-[var(--series-green)] text-white"
              : "border-border",
          )}
        >
          {item.done && <Check className="size-3.5" strokeWidth={3} />}
        </span>
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "block truncate text-[15px] font-medium",
              item.done && "text-muted-foreground line-through",
            )}
          >
            {item.name}
            {item.qty && (
              <span className="ml-2 rounded-md bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
                {item.qty}
              </span>
            )}
          </span>
          {(item.note || by) && (
            <span className="block truncate text-xs text-muted-foreground">
              {[item.note, by && `added by ${by}`].filter(Boolean).join(" · ")}
            </span>
          )}
        </span>
      </button>
      <Button
        size="icon-sm"
        variant="ghost"
        aria-label={`Edit ${item.name}`}
        className="[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100"
        onClick={onEdit}
      >
        <Pencil />
      </Button>
    </li>
  );
}

function StoreCard({
  store,
  items,
  by,
  onEdit,
}: {
  store: { id: number; name: string; color: string };
  items: ShopItem[];
  by: (i: ShopItem) => string | undefined;
  onEdit: (i: ShopItem) => void;
}) {
  const update = useUpdateItem();
  const color = seriesVar(store.color);
  return (
    <section
      className="grid content-start gap-1 rounded-2xl border border-border/70 bg-card p-3 shadow-soft"
      aria-label={store.name}
    >
      <header className="flex items-center gap-2 px-2 pb-1">
        <span className="size-2.5 rounded-full" style={{ background: color }} />
        <h2 className="font-semibold">{store.name}</h2>
        <span className="text-sm text-muted-foreground tabular-nums">{items.length}</span>
      </header>
      {items.length === 0 ? (
        <p className="px-2 py-2 text-sm text-muted-foreground">Nothing to buy here.</p>
      ) : (
        <ul className="grid">
          {items.map((i) => (
            <ItemRow
              key={i.id}
              item={i}
              by={by(i)}
              onToggle={() => update.mutate({ id: i.id, patch: { done: true } })}
              onEdit={() => onEdit(i)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ dialogs

function ItemDialog({
  item,
  stores,
  onClose,
}: {
  item: ShopItem;
  stores: ShopStore[];
  onClose: () => void;
}) {
  const update = useUpdateItem();
  const del = useDeleteItem();
  const [f, setF] = useState({
    name: item.name,
    qty: item.qty ?? "",
    note: item.note ?? "",
    store: item.store_id ?? ANYWHERE,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{item.name}</DialogTitle>
          <DialogDescription>Change it, or move it to another store.</DialogDescription>
        </DialogHeader>
        <form
          id="item-form"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate(
              {
                id: item.id,
                patch: {
                  name: f.name.trim(),
                  qty: f.qty.trim() || null,
                  note: f.note.trim() || null,
                  store_id: f.store === ANYWHERE ? null : f.store,
                },
              },
              { onSuccess: onClose },
            );
          }}
        >
          <div className="grid grid-cols-[1fr_96px] gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="i-name">Item</Label>
              <Input
                id="i-name"
                required
                maxLength={200}
                value={f.name}
                onChange={(e) => setF({ ...f, name: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="i-qty">Qty</Label>
              <Input
                id="i-qty"
                maxLength={40}
                value={f.qty}
                placeholder="2"
                onChange={(e) => setF({ ...f, qty: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="i-note">Note</Label>
            <Input
              id="i-note"
              maxLength={300}
              value={f.note}
              placeholder="Brand, size, organic…"
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Store</Label>
            <StorePicker
              stores={stores}
              value={f.store}
              onChange={(store) => setF({ ...f, store })}
            />
          </div>
        </form>
        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            className="text-destructive"
            onClick={() => del.mutate(item.id, { onSuccess: onClose })}
          >
            <Trash2 /> Delete
          </Button>
          <Button type="submit" form="item-form" disabled={!f.name.trim()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StoresDialog({ stores, onClose }: { stores: ShopStore[]; onClose: () => void }) {
  const save = useSaveStore();
  const del = useDeleteStore();
  const [name, setName] = useState("");
  const [color, setColor] = useState("blue");
  const [editing, setEditing] = useState<ShopStore | null>(null);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Stores</DialogTitle>
          <DialogDescription>
            Shared with the family. Deleting a store keeps its items, under Anywhere.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-1">
          {stores.map((s) => (
            <li key={s.id} className="flex items-center gap-2 rounded-lg px-2 py-1">
              <span className="size-3 rounded-full" style={{ background: seriesVar(s.color) }} />
              <span className="flex-1 text-sm font-medium">{s.name}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Edit ${s.name}`}
                onClick={() => {
                  setEditing(s);
                  setName(s.name);
                  setColor(s.color);
                }}
              >
                <Pencil />
              </Button>
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Delete ${s.name}`}
                onClick={() => confirm(`Delete ${s.name}?`) && del.mutate(s.id)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="grid gap-3 rounded-xl border p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            save.mutate(
              { id: editing?.id, name: name.trim(), color },
              {
                onSuccess: () => {
                  setName("");
                  setEditing(null);
                },
              },
            );
          }}
        >
          <div className="flex gap-2">
            <Input
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              placeholder="Store, e.g. Walmart"
              aria-label="Store name"
            />
            <Button type="submit" disabled={!name.trim()}>
              {editing ? "Save" : "Add"}
            </Button>
          </div>
          <ColorPicker value={color} onChange={setColor} />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function StorePicker({
  stores,
  value,
  onChange,
}: {
  stores: ShopStore[];
  value: number;
  onChange: (id: number) => void;
}) {
  const all = [...stores, { id: ANYWHERE, name: "Anywhere", color: "gray", position: 999 }];
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Store">
      {all.map((s) => {
        const on = value === s.id;
        const c = s.id === ANYWHERE ? "var(--muted-foreground)" : seriesVar(s.color);
        return (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(s.id)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
              on ? "text-white" : "bg-card text-foreground hover:bg-muted",
            )}
            style={on ? { background: c, borderColor: c } : { borderColor: undefined }}
          >
            {s.name}
          </button>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ page

export function ShoppingPage() {
  const q = useShopping();
  const add = useAddItem();
  const update = useUpdateItem();
  const clear = useClearBought();
  const household = useHousehold();
  const people = usePeople();
  const partners = (household.data?.people ?? []).filter((p) => !p.me);
  const [filter, setFilterState] = useState<Filter>(loadFilter);
  // the store new items go to: the last one picked
  const [store, setStoreState] = useState<number>(
    () => Number(localStorage.getItem(STORE_KEY)) || ANYWHERE,
  );
  const setStore = (id: number) => {
    setStoreState(id);
    localStorage.setItem(STORE_KEY, String(id));
  };
  const [name, setName] = useState("");
  const [qty, setQty] = useState("");
  const [editing, setEditing] = useState<ShopItem | null>(null);
  const [storesOpen, setStoresOpen] = useState(false);
  const [showBought, setShowBought] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const setFilter = (f: Filter) => {
    setFilterState(f);
    localStorage.setItem(FILTER_KEY, String(f));
    if (f !== "all") setStore(f);
  };

  const data = q.data;
  const stores = useMemo(() => data?.stores ?? [], [data]);
  const toBuy = (data?.items ?? []).filter((i) => !i.done);
  const bought = (data?.items ?? []).filter((i) => i.done);
  const groups = useMemo(() => {
    const g = [
      ...stores.map((s) => ({ id: s.id, name: s.name, color: s.color })),
      { id: ANYWHERE, name: "Anywhere", color: "gray" },
    ].map((s) => ({ store: s, items: toBuy.filter((i) => (i.store_id ?? ANYWHERE) === s.id) }));
    return g;
  }, [stores, toBuy]);
  // who added it, once more than one person uses the list
  const by = (i: ShopItem) => {
    const p = i.added_by_id === null ? undefined : people.get(i.added_by_id);
    return partners.length && p ? (p.me ? "you" : firstName(p)) : undefined;
  };

  if (!data) return <Skeleton className="h-96 w-full" />;
  // a store deleted meanwhile falls back to Anywhere
  const addTo = stores.some((s) => s.id === store) ? store : ANYWHERE;

  const shown =
    filter === "all"
      ? groups.filter((g) => g.store.id !== ANYWHERE || g.items.length)
      : groups.filter((g) => g.store.id === filter);

  const submit = () => {
    const n = name.trim();
    if (!n) return;
    add.mutate(
      { name: n, qty: qty.trim() || null, store_id: addTo === ANYWHERE ? null : addTo },
      {
        onSuccess: () => {
          setName("");
          setQty("");
          input.current?.focus();
        },
      },
    );
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <PageHeader
        title="Shopping"
        description={
          partners.length
            ? `One list with ${partners.map(firstName).join(", ")}, by store. Tap an item when it's in the cart.`
            : "Your list by store. Tap an item when it's in the cart."
        }
        actions={
          <Button variant="outline" onClick={() => setStoresOpen(true)}>
            <StoreIcon /> Stores
          </Button>
        }
      />

      <form
        className="grid gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-soft"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex gap-2">
          <Input
            ref={input}
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            placeholder="Add an item: milk, eggs, paper towels…"
            aria-label="Item"
            className="h-11 text-base"
            enterKeyHint="done"
          />
          <Input
            value={qty}
            maxLength={40}
            onChange={(e) => setQty(e.target.value)}
            placeholder="Qty"
            aria-label="Quantity"
            className="h-11 w-20 text-base"
          />
          <Button type="submit" className="h-11" disabled={!name.trim() || add.isPending}>
            <Plus /> <span className="hidden sm:inline">Add</span>
          </Button>
        </div>
        <StorePicker stores={stores} value={addTo} onChange={setStore} />
      </form>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Show">
        {(
          [
            ["all", "All stores", toBuy.length],
            ...groups.map((g) => [g.store.id, g.store.name, g.items.length] as const),
          ] as const
        ).map(([id, label, n]) => (
          <button
            key={String(id)}
            type="button"
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id as Filter)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
              filter === id
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
            <span className="tabular-nums opacity-75">{n}</span>
          </button>
        ))}
      </div>

      {toBuy.length === 0 && filter === "all" ? (
        <EmptyState>
          <ShoppingCart className="mx-auto mb-2 size-6" />
          The list is empty. Add what you need above, at the store you'll get it.
        </EmptyState>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((g) => (
            <StoreCard
              key={g.store.id}
              store={g.store}
              items={g.items}
              by={by}
              onEdit={setEditing}
            />
          ))}
        </div>
      )}

      {bought.length > 0 && (
        <section className="grid gap-2 rounded-2xl border border-border/70 bg-card p-3 shadow-soft">
          <div className="flex items-center gap-2 px-2">
            <button
              type="button"
              onClick={() => setShowBought(!showBought)}
              aria-expanded={showBought}
              className="flex flex-1 items-center gap-2 text-left font-semibold"
            >
              <ChevronDown
                className={cn("size-4 transition-transform", !showBought && "-rotate-90")}
              />
              Bought
              <span className="text-sm font-normal text-muted-foreground">{bought.length}</span>
            </button>
            <Button size="sm" variant="ghost" onClick={() => clear.mutate(null)}>
              <Trash2 /> Clear
            </Button>
          </div>
          {showBought && (
            <ul className="grid">
              {bought.map((i) => (
                <li key={i.id} className="flex items-center gap-2 px-2 py-1.5">
                  <Check className="size-4 text-[var(--series-green)]" />
                  <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground line-through">
                    {i.name}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {stores.find((s) => s.id === i.store_id)?.name ?? "Anywhere"}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Buy ${i.name} again`}
                    onClick={() => update.mutate({ id: i.id, patch: { done: false } })}
                  >
                    <RotateCcw /> Again
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {editing && (
        <ItemDialog
          key={editing.id}
          item={editing}
          stores={stores}
          onClose={() => setEditing(null)}
        />
      )}
      {storesOpen && <StoresDialog stores={stores} onClose={() => setStoresOpen(false)} />}
    </div>
  );
}
