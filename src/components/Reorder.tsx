"use client";

import { stackOrder } from "@/lib/stackOrder";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";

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

type Rows = string[][];
type Drop = { kind: "side"; key: string; side: "left" | "right" } | { kind: "row"; key: string; where: "before" | "after" } | { kind: "none" };
type Box = { left: number; top: number; w: number; h: number };
type StackDrag = { id: string; startX: number; startY: number; x: number; y: number; startScroll: number; rows: { ids: string[]; box: Box }[]; frame: Box; drop: Drop; raf: number };

/** Put the saved rows in step with the cards that exist today: drop cards that are gone, slot new ones in after the card they follow, split a pair that cannot stand. */
function stackRows(defaults: string[], saved: Rows, pairable: Set<string>): Rows {
  const rows = saved.map((r) => r.filter((id) => defaults.includes(id))).filter((r) => r.length > 0);
  const seen = new Set(rows.flat());
  defaults.forEach((id, i) => {
    if (seen.has(id)) return;
    let at = 0;
    for (let k = i - 1; k >= 0; k--) { const p = rows.findIndex((r) => r.includes(defaults[k])); if (p >= 0) { at = p + 1; break; } }
    rows.splice(at, 0, [id]); seen.add(id);
  });
  return rows.flatMap((r) => (r.length === 2 && !(pairable.has(r[0]) && pairable.has(r[1]))) ? [[r[0]], [r[1]]] : [r.slice(0, 2)]);
}
/** Take a card out of its row and put it where the drop says (decision 232). */
function applyDrop(rows: Rows, id: string, drop: Drop): Rows {
  if (drop.kind === "none") return rows;
  const rest = rows.map((r) => r.filter((x) => x !== id)).filter((r) => r.length > 0);
  const at = rest.findIndex((r) => r.includes(drop.key));
  if (at < 0) return rows;
  if (drop.kind === "side") { rest[at] = drop.side === "left" ? [id, drop.key] : [drop.key, id]; return rest; }
  rest.splice(drop.where === "before" ? at : at + 1, 0, [id]);
  return rest;
}
const same = (a: Rows, b: Rows) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Home's stack of cards in an order each person chooses (decision 187), with side-by-side cards (decision 232; a card that is only open for the moment is pinned when it is put beside another, decision 236). Each card is built
 * on the server and passed in; the layout (rows of one or two cards) lives in this browser, like whether a card is folded. Drag a card by its grip:
 * dropping it on the left or right edge of another optional card (`pairable`) puts the two side by side at the same height, dropping it
 * above or below any card makes it a full-width row. Arrow keys: up and down move it, left and right pair it with its neighbour or swap sides.
 * The Daily summary and To-do cards are never `pairable`.
 */
export function ReorderStack({ storageKey, cards, pairable = [], noun = "card", peek }: { storageKey: string; cards: { id: string; label: string; node: ReactNode }[]; pairable?: string[]; noun?: string; peek?: { slot: string; id: string; pin: () => void } }) {
  const defaults = cards.map((c) => c.id);
  const can = new Set(pairable);
  const [saved, setSaved] = useState<Rows>([]);
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(v)) setSaved(v.map((r) => (Array.isArray(r) ? r.map(String) : [String(r)])));
    } catch { /* no saved layout */ }
  }, [storageKey]);
  const rows = stackRows(defaults, saved, can);
  const byId = new Map(cards.map((c) => [c.id, c]));
  const cell = useRef(new Map<string, HTMLElement>());
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<StackDrag | null>(null);
  const focusId = useRef<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [ind, setInd] = useState<Box | null>(null);
  const [live, setLive] = useState("");

  const commit = (next: Rows, msg?: string) => {
    // A card that is only open for the moment (the "peek" slot) that is put beside another card is pinned by that: it takes its own id in the layout (decision 236).
    if (peek && next.some((r) => r.length === 2 && r.includes(peek.slot))) { next = next.map((r) => r.map((x) => (x === peek.slot ? peek.id : x))); peek.pin(); }
    setSaved(next);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* the layout just is not remembered */ }
    if (msg) setLive(msg);
  };
  useLayoutEffect(() => {
    const id = focusId.current; if (!id) return;
    focusId.current = null;
    cell.current.get(id)?.querySelector<HTMLElement>("[data-rl-handle]")?.focus();
  });

  const measure = (el: HTMLElement): Box => { const r = el.getBoundingClientRect(); return { left: r.left + window.scrollX, top: r.top + window.scrollY, w: r.width, h: r.height }; };
  const whereIs = (d: StackDrag): Drop => {
    const px = d.x + window.scrollX, py = d.y + window.scrollY;
    const me = d.rows.find((r) => r.ids.includes(d.id))!;
    const gap = 16;
    const others = d.rows;
    let hit = others.find((r) => py >= r.box.top - gap / 2 && py <= r.box.top + r.box.h + gap / 2);
    if (!hit) hit = py < others[0].box.top ? others[0] : others[others.length - 1];
    const above = py < hit.box.top + hit.box.h / 2;
    if (hit === me) {
      if (me.ids.length === 1) return { kind: "none" };
      const partner = me.ids.find((x) => x !== d.id)!;
      if (py < me.box.top + me.box.h * 0.25) return { kind: "row", key: partner, where: "before" };
      if (py > me.box.top + me.box.h * 0.75) return { kind: "row", key: partner, where: "after" };
      return { kind: "none" };
    }
    const key = hit.ids[0];
    if (hit.ids.length === 1 && can.has(d.id) && can.has(key)) {
      const rel = (px - hit.box.left) / hit.box.w;
      if (rel < 0.3) return { kind: "side", key, side: "left" };
      if (rel > 0.7) return { kind: "side", key, side: "right" };
    }
    return { kind: "row", key, where: above ? "before" : "after" };
  };
  const indicator = (d: StackDrag, drop: Drop): Box | null => {
    if (drop.kind === "none") return null;
    const row = d.rows.find((r) => r.ids.includes(drop.key))!.box;
    const f = d.frame; const gap = 16;
    if (drop.kind === "side") { const w = (row.w - gap) / 2; return { left: (drop.side === "left" ? row.left : row.left + w + gap) - f.left, top: row.top - f.top, w, h: row.h }; }
    return { left: row.left - f.left, top: (drop.where === "before" ? row.top - gap / 2 : row.top + row.h + gap / 2) - f.top - 2, w: row.w, h: 4 };
  };
  const paint = (d: StackDrag) => {
    const el = cell.current.get(d.id);
    if (el) el.style.transform = `translate(${d.x - d.startX}px, ${d.y - d.startY + (window.scrollY - d.startScroll)}px)`;
    d.drop = whereIs(d);
    const b = indicator(d, d.drop);
    setInd((old) => (old && b && old.left === b.left && old.top === b.top && old.w === b.w && old.h === b.h) || (!old && !b) ? old : b);
  };
  const tick = () => {
    const d = drag.current; if (!d) return;
    if (d.y < 70) window.scrollBy(0, -14); else if (d.y > window.innerHeight - 70) window.scrollBy(0, 14);
    paint(d);
    d.raf = requestAnimationFrame(tick);
  };
  function down(e: RPointerEvent<HTMLButtonElement>, id: string) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    const frame = measure(box.current!);
    const rr = rows.map((ids) => {
      const bs = ids.map((x) => measure(cell.current.get(x)!));
      const left = Math.min(...bs.map((b) => b.left)), top = Math.min(...bs.map((b) => b.top));
      return { ids, box: { left, top, w: Math.max(...bs.map((b) => b.left + b.w)) - left, h: Math.max(...bs.map((b) => b.top + b.h)) - top } };
    });
    drag.current = { id, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, startScroll: window.scrollY, rows: rr, frame, drop: { kind: "none" }, raf: 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    const el = cell.current.get(id); if (el) { el.classList.add("rl-lifted"); el.style.zIndex = "5"; }
    setDragging(id);
    drag.current.raf = requestAnimationFrame(tick);
  }
  function move(e: RPointerEvent<HTMLButtonElement>) { if (drag.current) { drag.current.x = e.clientX; drag.current.y = e.clientY; } }
  function finish(ok: boolean) {
    const d = drag.current; if (!d) return;
    cancelAnimationFrame(d.raf); drag.current = null;
    const el = cell.current.get(d.id); if (el) { el.style.transform = ""; el.style.zIndex = ""; el.classList.remove("rl-lifted"); }
    setDragging(null); setInd(null);
    if (!ok) return;
    const next = applyDrop(rows, d.id, d.drop);
    if (!same(next, rows)) commit(next, d.drop.kind === "side" ? `${byId.get(d.id)!.label} placed beside ${byId.get(d.drop.key)!.label}` : `${byId.get(d.id)!.label} moved to its own row`);
  }
  function key(e: KeyboardEvent<HTMLButtonElement>, id: string) {
    const r = rows.findIndex((x) => x.includes(id));
    const mine = rows[r];
    let next: Rows | null = null;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const t = e.key === "ArrowUp" ? r - 1 : r + 1;
      if (mine.length === 1) { if (t >= 0 && t < rows.length) { next = rows.slice(); next.splice(r, 1); next.splice(t, 0, mine); } }
      else { next = rows.map((x) => x.filter((y) => y !== id)); next.splice(e.key === "ArrowUp" ? r : r + 1, 0, [id]); }
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const right = e.key === "ArrowRight";
      if (mine.length === 2) { const [a, b] = mine; const idx = mine.indexOf(id); if ((right && idx === 0) || (!right && idx === 1)) { next = rows.slice(); next[r] = [b, a]; } }
      else {
        const nb = rows[right ? r + 1 : r - 1];
        if (nb && nb.length === 1 && can.has(id) && can.has(nb[0])) { next = rows.filter((_, i) => i !== r); const at = next.findIndex((x) => x[0] === nb[0]); next[at] = right ? [id, nb[0]] : [nb[0], id]; }
      }
    } else return;
    e.preventDefault();
    if (next && !same(next, rows)) { focusId.current = id; commit(next, `${byId.get(id)!.label} moved`); }
  }
  useEffect(() => () => { if (drag.current) cancelAnimationFrame(drag.current.raf); }, []);

  return (
    <>
      <div ref={box} className={`reorder home-stack${dragging ? " reordering" : ""}`}>
        {rows.flatMap((ids, ri) => ids.map((id, ci) => {
          const c = byId.get(id)!;
          const handle = (
            <button type="button" className="rl-handle" data-rl-handle
              data-tip={can.has(id) ? "Drag to reorder\nDrop on the side of another card to sit beside it" : "Drag to reorder\nor press the up and down arrow keys"}
              aria-label={`Reorder ${noun}: ${c.label}`}
              onPointerDown={(e) => down(e, id)} onPointerMove={move} onPointerUp={() => finish(true)} onPointerCancel={() => finish(false)} onKeyDown={(e) => key(e, id)}>
              <Grip />
            </button>
          );
          return (
            <div key={id} ref={(el) => { if (el) cell.current.set(id, el); else cell.current.delete(id); }} className="home-cell"
              style={{ gridRow: ri + 1, gridColumn: ids.length === 1 ? "1 / -1" : ci + 1 }}>
              <HandleCtx.Provider value={handle}>{c.node}</HandleCtx.Provider>
            </div>
          );
        }))}
        {ind && <div className={`home-drop${ind.h <= 4 ? " line" : ""}`} aria-hidden="true" style={{ left: ind.left, top: ind.top, width: ind.w, height: ind.h }} />}
      </div>
      <span className="sr-only" role="status" aria-live="polite">{live}</span>
    </>
  );
}
