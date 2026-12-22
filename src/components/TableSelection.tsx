"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

/**
 * Selection for tables and card lists: the shared, reusable part (decisions 153 and 200). Wrap a list in `SelectionProvider`,
 * give each row or card `data-qv={id}`, and use `RowSelect` (on the picture), `SelectAll` (in the first column title) and
 * `SelectionBar` (the toolbar with the actions). The look and motion live in the `.dtable` selection block of globals.css.
 *
 * How it behaves (the standard for any table that is selectable):
 *  - A box shows on a row's picture when you point at it. Nothing else changes until something is ticked.
 *  - Once ANY row is selected the list is in a "select" state: every picture slides right and each row's box rests in the
 *    gutter on the left; the first column title slides right with a select-all box in the same gutter. Only that title
 *    moves, other columns stay put. Deselect everything (or press Esc, or Clear) and it all slides back.
 *  - While selecting, clicking or tapping a row toggles it instead of opening it. On a touch screen a long press selects.
 *  - The toolbar sits above the list: "N selected" with "Select all N on this page" beside it on the left; the actions and
 *    Clear together on the right, centred on one line. No instructions text.
 */
type Sel = { ids: Set<string>; toggle: (id: string) => void; setMany: (ids: string[], on: boolean) => void; clear: () => void };
const Ctx = createContext<Sel>({ ids: new Set(), toggle: () => {}, setMany: () => {}, clear: () => {} });

const LONG_PRESS_MS = 500, MOVE_PX = 10;
// Things inside a row or card that do their own job when pressed.
const OWN_JOB = "a, button, input, select, textarea, label, summary, [data-qv-ignore]";

/**
 * Holds the selection and the "selecting" mode. Checkboxes are hidden until the person points at the corner where one belongs
 * (or focuses it with the keyboard); once ANY product is selected, every row and card shows an empty checkbox so a bulk action
 * can be built up. On a touch screen a long press on a row or card starts selecting it. While selecting, tapping a row or card
 * toggles it instead of opening the quick view. Escape clears the selection.
 */
export function SelectionProvider({ children, className = "" }: { children: ReactNode; className?: string }) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  const toggle = useCallback((id: string) => setIds((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }), []);
  const setMany = useCallback((list: string[], on: boolean) => setIds((s) => { const n = new Set(s); for (const id of list) { if (on) n.add(id); else n.delete(id); } return n; }), []);
  const clear = useCallback(() => setIds(new Set()), []);
  const value = useMemo(() => ({ ids, toggle, setMany, clear }), [ids, toggle, setMany, clear]);
  const root = useRef<HTMLDivElement>(null);
  const selecting = ids.size > 0;
  const live = useRef({ selecting, toggle, setMany });
  live.current = { selecting, toggle, setMany };

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let timer: number | undefined, startX = 0, startY = 0, swallowUntil = 0;
    const hostOf = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.<HTMLElement>("[data-qv]") ?? null;
    const cancel = () => { if (timer !== undefined) { window.clearTimeout(timer); timer = undefined; } };
    const down = (e: TouchEvent) => {
      const host = hostOf(e.target);
      if (!host || (e.target as HTMLElement).closest(OWN_JOB) || e.touches.length !== 1) return;
      startX = e.touches[0].clientX; startY = e.touches[0].clientY;
      cancel();
      timer = window.setTimeout(() => {
        timer = undefined;
        const id = host.getAttribute("data-qv");
        if (!id) return;
        live.current.setMany([id], true);
        swallowUntil = Date.now() + 800; // the finger lifting after a long press must not also open the quick view
        try { navigator.vibrate?.(12); } catch { /* not every phone allows it */ }
      }, LONG_PRESS_MS);
    };
    const move = (e: TouchEvent) => { if (timer !== undefined && Math.hypot(e.touches[0].clientX - startX, e.touches[0].clientY - startY) > MOVE_PX) cancel(); };
    const click = (e: MouseEvent) => {
      if (Date.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); return; }
      if (!live.current.selecting) return;
      const host = hostOf(e.target);
      if (!host || (e.target as HTMLElement).closest(OWN_JOB)) return;
      const id = host.getAttribute("data-qv");
      if (id) { e.stopPropagation(); e.preventDefault(); live.current.toggle(id); }
    };
    const menu = (e: Event) => { if (Date.now() < swallowUntil || timer !== undefined) e.preventDefault(); };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", move, { passive: true });
    el.addEventListener("touchend", cancel); el.addEventListener("touchcancel", cancel);
    el.addEventListener("click", click, true);
    el.addEventListener("contextmenu", menu);
    return () => {
      cancel();
      el.removeEventListener("touchstart", down); el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", cancel); el.removeEventListener("touchcancel", cancel);
      el.removeEventListener("click", click, true); el.removeEventListener("contextmenu", menu);
    };
  }, []);

  useEffect(() => {
    if (!selecting) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) clear(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [selecting, clear]);

  return <Ctx.Provider value={value}><div ref={root} className={`${className}${selecting ? " selecting" : ""}`.trim()}>{children}</div></Ctx.Provider>;
}

export function RowSelect({ id, name }: { id: string; name: string }) {
  const { ids, toggle } = useContext(Ctx);
  return <input type="checkbox" className="selbox" checked={ids.has(id)} aria-label={`Select ${name}`} onChange={() => toggle(id)} />;
}

/** The select-all box in the first column title; it shows only while rows are selected. */
export function SelectAll({ ids: pageIds, noun = "product" }: { ids: string[]; noun?: string }) {
  const { ids, setMany } = useContext(Ctx);
  const all = pageIds.length > 0 && pageIds.every((id) => ids.has(id));
  return <input type="checkbox" className="selbox" checked={all} aria-label={`Select every ${noun} on this page`} onChange={(e) => setMany(pageIds, e.target.checked)} />;
}

export function useSelection() { return useContext(Ctx); }

/** The toolbar that appears while rows are selected. Pass the actions as children; Clear is added after them. */
export function SelectionBar({ label, noun, pageIds, busy = false, children }: { label: string; noun: string; pageIds: string[]; busy?: boolean; children?: ReactNode }) {
  const { ids, setMany, clear } = useContext(Ctx);
  if (ids.size === 0) return null;
  return (
    <div className="bulkbar" role="region" aria-label={label}>
      <div className="bulkinfo">
        <b>{ids.size} selected</b>
        {!pageIds.every((id) => ids.has(id)) && <button type="button" className="linkbtn" disabled={busy} onClick={() => setMany(pageIds, true)}>Select all {pageIds.length} on this page</button>}
      </div>
      <div className="bulkacts">
        {children}
        <button type="button" className="linkbtn" disabled={busy} onClick={clear} aria-label={`Clear the selected ${noun}s`}>Clear</button>
      </div>
    </div>
  );
}
