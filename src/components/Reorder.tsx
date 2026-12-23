"use client";

import { stackOrder } from "@/lib/stackOrder";
import { Fragment, createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";

/** The drag handle of the item being rendered, for components inside a sortable item (a card's title row). Null outside a sortable list. */
const HandleCtx = createContext<ReactNode>(null);
export const useReorderHandle = (): ReactNode => useContext(HandleCtx);

export type ReorderItem = {
  id: string;
  /** Names the item for screen readers ("Reorder To-do"). */
  label: string;
  className?: string;
  /** No handle and no dragging for this item (for example a task row that is being edited). */
  locked?: boolean;
  /** The content. A function receives the handle so it can be placed anywhere in the item. */
  node: ReactNode | ((handle: ReactNode) => ReactNode);
};

const Grip = () => (
  <svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true" fill="currentColor">
    <circle cx="4" cy="4" r="1.5" /><circle cx="10" cy="4" r="1.5" /><circle cx="4" cy="9" r="1.5" /><circle cx="10" cy="9" r="1.5" /><circle cx="4" cy="14" r="1.5" /><circle cx="10" cy="14" r="1.5" />
  </svg>
);

type Drag = { id: string; from: number; to: number; startY: number; startScroll: number; y: number; rects: { id: string; top: number; h: number }[]; gap: number; raf: number };

/**
 * A list whose items can be put in any order, with the grip beside each item (decision 187; registered in docs/Design-System.md). The older `Sortable` (grip plus up and down buttons, saves with a toast) is still used on the Categories screen. Drag an item by its grip
 * with a mouse, a finger or a pen, or focus the grip and press the up and down arrow keys. The list reports the new order
 * through `onReorder` and the caller saves it; the list itself keeps no order of its own.
 */
export function ReorderList({ items, onReorder, as = "div", className, noun = "item" }: { items: ReorderItem[]; onReorder: (ids: string[]) => void; as?: "div" | "ul"; className?: string; noun?: string }) {
  const els = useRef(new Map<string, HTMLElement>());
  const drag = useRef<Drag | null>(null);
  const focusId = useRef<string | null>(null);
  const [live, setLive] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const ids = items.map((i) => i.id);

  // After a keyboard move React re-inserts the item, which can drop focus: put it back on that item's grip.
  useLayoutEffect(() => {
    const id = focusId.current; if (!id) return;
    focusId.current = null;
    els.current.get(id)?.querySelector<HTMLElement>("[data-rl-handle]")?.focus();
  });

  const reset = () => {
    for (const el of els.current.values()) { el.style.transform = ""; el.style.transition = ""; el.style.zIndex = ""; el.style.position = ""; el.classList.remove("rl-lifted"); }
  };
  const paint = (d: Drag) => {
    const dy = d.y - d.startY + (window.scrollY - d.startScroll);
    const me = d.rects[d.from];
    const mid = me.top + me.h / 2 + dy;
    let to = 0;
    d.rects.forEach((r, i) => { if (i !== d.from && r.top + r.h / 2 < mid) to++; });
    d.to = to;
    const lifted = els.current.get(d.id);
    if (lifted) lifted.style.transform = `translateY(${dy}px)`;
    d.rects.forEach((r, i) => {
      if (i === d.from) return;
      const shift = d.from < to && i > d.from && i <= to ? -(me.h + d.gap) : d.from > to && i < d.from && i >= to ? me.h + d.gap : 0;
      const el = els.current.get(r.id);
      if (el) el.style.transform = shift ? `translateY(${shift}px)` : "";
    });
  };
  const tick = () => {
    const d = drag.current; if (!d) return;
    const edge = 70;
    if (d.y < edge) window.scrollBy(0, -14); else if (d.y > window.innerHeight - edge) window.scrollBy(0, 14);
    paint(d);
    d.raf = requestAnimationFrame(tick);
  };

  function down(e: RPointerEvent<HTMLButtonElement>, id: string) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const rects = items.map((it) => { const r = els.current.get(it.id)!.getBoundingClientRect(); return { id: it.id, top: r.top + window.scrollY, h: r.height }; });
    const from = items.findIndex((it) => it.id === id);
    const me = rects[from];
    const gap = from + 1 < rects.length ? rects[from + 1].top - (me.top + me.h) : from > 0 ? me.top - (rects[from - 1].top + rects[from - 1].h) : 0;
    drag.current = { id, from, to: from, startY: e.clientY, startScroll: window.scrollY, y: e.clientY, rects, gap, raf: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    for (const it of items) { const el = els.current.get(it.id); if (el && it.id !== id) el.style.transition = "transform .15s ease"; }
    const el = els.current.get(id); if (el) { el.classList.add("rl-lifted"); el.style.position = "relative"; el.style.zIndex = "5"; }
    setDragging(id);
    drag.current.raf = requestAnimationFrame(tick);
  }
  function move(e: RPointerEvent<HTMLButtonElement>) { if (drag.current) drag.current.y = e.clientY; }
  function finish(commit: boolean) {
    const d = drag.current; if (!d) return;
    cancelAnimationFrame(d.raf); drag.current = null;
    reset(); setDragging(null);
    if (commit && d.to !== d.from) {
      const next = ids.filter((x) => x !== d.id); next.splice(d.to, 0, d.id);
      onReorder(next);
      setLive(`${items[d.from].label} moved to position ${d.to + 1} of ${ids.length}`);
    }
  }
  function key(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    const i = ids.indexOf(id);
    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    if (to === i || to >= ids.length) return;
    const next = ids.filter((x) => x !== id); next.splice(to, 0, id);
    focusId.current = id;
    onReorder(next);
    setLive(`${items[i].label} moved to position ${to + 1} of ${ids.length}`);
  }
  useEffect(() => () => { if (drag.current) cancelAnimationFrame(drag.current.raf); }, []);

  const setRef = (id: string) => (el: HTMLElement | null) => { if (el) els.current.set(id, el); else els.current.delete(id); };
  const kids = items.map((it) => {
    const handle = it.locked ? null : (
      <button type="button" className="rl-handle" data-rl-handle data-tip={`Drag to reorder\nor press the up and down arrow keys`} aria-label={`Reorder ${noun}: ${it.label}`}
        onPointerDown={(e) => down(e, it.id)} onPointerMove={move} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)} onKeyDown={(e) => key(e, it.id)}>
        <Grip />
      </button>
    );
    const content = <HandleCtx.Provider value={handle}>{typeof it.node === "function" ? it.node(handle) : it.node}</HandleCtx.Provider>;
    return as === "ul"
      ? <li key={it.id} className={it.className} ref={setRef(it.id)}>{content}</li>
      : <div key={it.id} className={it.className} ref={setRef(it.id)}>{content}</div>;
  });
  const cls = `reorder${dragging ? " reordering" : ""}${className ? " " + className : ""}`;
  return (
    <>
      {as === "ul" ? <ul className={cls}>{kids}</ul> : <div className={cls}>{kids}</div>}
      <span className="sr-only" role="status" aria-live="polite">{live}</span>
    </>
  );
}

/**
 * Home's stack of cards in an order each person chooses (decision 187). Each card is built on the server and passed in; the saved
 * order lives in this browser, like whether a card is folded. A card that was not there when the order was saved (or is hidden
 * today) is slotted in after the card it follows in the default order.
 */
export function ReorderStack({ storageKey, cards, noun = "card", half = [] }: { storageKey: string; cards: { id: string; label: string; node: ReactNode }[]; noun?: string; half?: string[] }) {
  const defaults = cards.map((c) => c.id);
  const [saved, setSaved] = useState<string[]>([]);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(storageKey) ?? "[]"); if (Array.isArray(v)) setSaved(v.map(String)); } catch { /* no saved order */ }
  }, [storageKey]);
  const order = stackOrder(defaults, saved);
  const byId = new Map(cards.map((c) => [c.id, c]));
  // Two half-width cards that follow each other share one row (decision 232): the row is dragged as one item, and its two cards are
  // stretched to the same height. A half-width card with no half-width neighbour just takes the full width.
  const wide = new Set(half);
  const rows: string[][] = [];
  for (let i = 0; i < order.length; i++) {
    const a = order[i]; const b = order[i + 1];
    if (wide.has(a) && b && wide.has(b)) { rows.push([a, b]); i++; } else rows.push([a]);
  }
  const items: ReorderItem[] = rows.map((ids) => ids.length === 2
    ? { id: ids.join("|"), label: `${byId.get(ids[0])!.label} and ${byId.get(ids[1])!.label}`, className: "home-pair", node: <div className="home-pair-grid">{ids.map((id) => <Fragment key={id}>{byId.get(id)!.node}</Fragment>)}</div> }
    : { id: ids[0], label: byId.get(ids[0])!.label, node: byId.get(ids[0])!.node });
  return (
    <ReorderList noun={noun} className="home-stack" items={items} onReorder={(rowIds) => {
      const ids = rowIds.flatMap((r) => r.split("|"));
      setSaved(ids);
      try { localStorage.setItem(storageKey, JSON.stringify(ids)); } catch { /* the order just is not remembered */ }
    }} />
  );
}
