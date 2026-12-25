"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ButtonIcon, type ButtonIconName } from "@/components/ButtonIcon";
import { OverflowDots } from "@/components/OverflowDots";

export type RowMenuItem = { label: string; icon: ButtonIconName } & ({ href: string } | { onSelect: () => void });

/**
 * The overflow menu at the end of a table row (decision 199): an ellipsis button (decision 272) that opens a short list of actions for that row.
 * Registered in docs/Design-System.md. Each action is a link, or a button that runs something on the page. The list opens under the button (above it near the bottom of the window),
 * closes on Escape, a click elsewhere, scrolling or choosing an item, and is drawn on the page itself so a row's own click (quick view, row link)
 * never sees its clicks. Arrow keys move through the items.
 */
export function RowMenu({ label, items }: { label: string; items: RowMenuItem[] }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  const toggle = () => {
    if (open) { setOpen(false); return; }
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 4 });
    setOpen(true);
  };

  // Flip above the button when the list would run off the bottom of the window, and move focus to the first item.
  useLayoutEffect(() => {
    if (!open || !menu.current || !btn.current) return;
    const h = menu.current.offsetHeight;
    const r = btn.current.getBoundingClientRect();
    if (r.bottom + 4 + h > window.innerHeight - 8) setPos((p) => (p ? { ...p, top: Math.max(8, r.top - h - 4) } : p));
    menu.current.querySelector<HTMLElement>("[role=menuitem]")?.focus();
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

  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === "Home") { e.preventDefault(); els[0]?.focus(); }
    else if (e.key === "End") { e.preventDefault(); els[els.length - 1]?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  };

  return (
    <>
      <button ref={btn} type="button" className="ico ovbtn" aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={toggle}>
        <OverflowDots />
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={menu} id={id} role="menu" aria-label={label} className="rowmenu" style={{ right: pos?.right ?? 8, top: pos?.top ?? 0 }} onKeyDown={onKey}>
          {items.map((it) => "href" in it
            ? <Link key={it.label} role="menuitem" className="rmitem" href={it.href} onClick={() => setOpen(false)}><ButtonIcon name={it.icon} />{it.label}</Link>
            : <button key={it.label} type="button" role="menuitem" className="rmitem" onClick={() => { setOpen(false); it.onSelect(); }}><ButtonIcon name={it.icon} />{it.label}</button>)}
        </div>,
        document.body,
      )}
    </>
  );
}
