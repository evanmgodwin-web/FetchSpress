"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { snoozeReorder, unsnoozeReorder } from "@/app/(app)/home/snooze-actions";
import { DEFAULT_SNOOZE_DAYS, SNOOZE_CHOICES, SNOOZE_KEY as KEY, readLastSnooze, snoozeUntilLabel } from "@/lib/snoozeUi";
import { useToast } from "@/components/Toast";

/**
 * Snooze / Unsnooze on a Reorder soon row (decision 248). Snooze is a quiet clock icon at the row's right edge: when the row is hovered or focused its button slides gently left to make room for it; it opens a short app-drawn menu of lengths; the last one used is remembered on this
 * device and listed first. Unsnooze is a plain button. Both save for the whole team and refresh the page.
 */
export function SnoozeButton({ productId, cartons, snoozed }: { productId: string; cartons: number; snoozed?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ right: number; top: number } | null>(null);
  const [last, setLast] = useState(DEFAULT_SNOOZE_DAYS);
  const [err, setErr] = useState("");
  const [busy, start] = useTransition();
  const { toast } = useToast();
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => { setLast(readLastSnooze()); }, []);
  useLayoutEffect(() => {
    if (!open || !menu.current || !btn.current) return;
    const h = menu.current.offsetHeight, r = btn.current.getBoundingClientRect();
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

  const toggle = () => {
    if (open) { setOpen(false); return; }
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ right: Math.max(8, window.innerWidth - r.right), top: r.bottom + 4 });
    setOpen(true);
  };
  const choose = (days: number) => {
    setOpen(false); setErr("");
    try { localStorage.setItem(KEY, String(days)); } catch { /* storage unavailable */ }
    setLast(days);
    start(async () => {
      const r = await snoozeReorder(productId, days, cartons);
      if (!r.ok) setErr(r.error);
      else toast(`Snoozed until ${snoozeUntilLabel(days)}`, { action: { label: "Undo", onClick: () => { void unsnoozeReorder(productId); } } });
    });
  };
  const unsnooze = () => { setErr(""); start(async () => { const r = await unsnoozeReorder(productId); if (!r.ok) setErr(r.error); }); };
  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === "Tab") setOpen(false);
  };

  if (snoozed) return <><Button disabled={busy} onClick={unsnooze}>Unsnooze</Button>{err && <span className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</span>}</>;
  const ordered = [...SNOOZE_CHOICES].sort((a, b) => Number(b.days === last) - Number(a.days === last));
  return (
    <>
      <button ref={btn} type="button" className="snz" disabled={busy} data-tip="Snooze" aria-label="Snooze this product" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={toggle}>
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg>
      </button>
      {err && <span className="small" role="alert" style={{ color: "var(--bad)" }}>{err}</span>}
      {open && typeof document !== "undefined" && createPortal(
        <div ref={menu} id={id} role="menu" aria-label="Snooze for" className="rowmenu sortmenu snoozemenu" style={{ right: pos?.right ?? 8, top: pos?.top ?? 0 }} onKeyDown={onKey}>
          {ordered.map((c) => <button key={c.days} type="button" role="menuitem" className="rmitem smitem" onClick={() => choose(c.days)}><span>{c.label}</span>{c.days === last && <span className="small muted">last used</span>}</button>)}
        </div>,
        document.body,
      )}
    </>
  );
}
