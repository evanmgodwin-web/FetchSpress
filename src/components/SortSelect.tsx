"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";

/** One way to sort. `label` is the full wording shown on the button ("Est. delivery, soonest first"); `group` and `short` are how the menu lists it (under "Est. delivery", "Soonest first"). */
export type SortChoice = { value: string; label: string; href?: string; group?: string; short?: string };

/**
 * The Sort menu at the right of a list's search row (decision 243). A button in the search box's own style opens a short menu, drawn by the
 * app (the same look as the row menu): the default order, then each column with its two directions, the current one ticked.
 * Choosing one goes to its address (built with pagingHref on the server so the filters and page size are kept) with whatever is typed in the
 * search box carried along. `value` is the current choice; a sort set another way (a column title) shows as "Column title". Registered in docs/Design-System.md.
 * Closes on Escape, a click elsewhere, scrolling or choosing; arrow keys move through the choices.
 */
export function SortSelect({ choices, value, label = "Sort", menuLabel = "Sort by", className = "", onPick }: { choices: SortChoice[]; value: string; label?: string; menuLabel?: string; className?: string; /** For a list sorted on the screen: told the choice, and nothing is navigated. */ onPick?: (value: string) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = choices.find((c) => c.value === value);

  const toggle = () => {
    if (open) { setOpen(false); return; }
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ left: r.left, top: r.bottom + 6 });
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || !menu.current || !btn.current) return;
    const h = menu.current.offsetHeight, w = menu.current.offsetWidth;
    const r = btn.current.getBoundingClientRect();
    // Lines up with the button's right edge; where that would run off the left (the button sits at the left on a narrow screen), with its left edge.
    const left = r.right - w >= 8 ? r.right - w : Math.max(8, Math.min(r.left, document.documentElement.clientWidth - w - 8));
    const top = r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6;
    setPos({ left, top });
    (menu.current.querySelector<HTMLElement>("[aria-checked=true]") ?? menu.current.querySelector<HTMLElement>("[role=menuitemradio]"))?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!menu.current?.contains(t) && !btn.current?.contains(t)) close(); };
    document.addEventListener("pointerdown", down);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", down); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);

  const choose = (c: SortChoice) => {
    setOpen(false);
    btn.current?.focus();
    if (c.value === value) return;
    if (onPick) { onPick(c.value); return; }
    if (!c.href) return;
    const u = new URL(c.href, window.location.origin);
    const typed = document.querySelector<HTMLInputElement>("#live-search")?.value.trim() ?? "";
    if (typed) u.searchParams.set("q", typed); else u.searchParams.delete("q");
    router.push(`${u.pathname}${u.search}`);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); els[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); els[els.length - 1]?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  };

  let lastGroup: string | undefined;
  return (
    <>
      <button ref={btn} type="button" className={`sortbtn${className ? ` ${className}` : ""}`} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={toggle}>
        <span className="sortlbl">{label}</span>
        <b>{current ? current.label : "Column title"}</b>
        <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8l5 5 5-5" /></svg>
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={menu} id={id} role="menu" aria-label={menuLabel} className="rowmenu sortmenu" style={{ left: pos?.left ?? 8, top: pos?.top ?? 0, maxHeight: "calc(100vh - 16px)", overflowY: "auto" }} onKeyDown={onKey}>
          {choices.map((c) => {
            const head = c.group && c.group !== lastGroup ? <div className="smgroup" role="presentation">{c.group}</div> : null;
            lastGroup = c.group;
            const on = c.value === value;
            return (
              <div key={c.value} role="presentation">
                {head}
                <button type="button" role="menuitemradio" aria-checked={on} className={`rmitem smitem${on ? " on" : ""}`} onClick={() => choose(c)}>
                  <span>{c.short ?? c.label}</span>
                  {on && <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 10.5l3.5 3.5 7.5-8" /></svg>}
                </button>
              </div>
            );
          })}
        </div>,
        document.body,
      )}
    </>
  );
}
