"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { OverflowDots } from "@/components/OverflowDots";

/**
 * The overflow menu for a record or a card (decisions 271 and 272). Its contents stay mounted, so a confirmation opened from it keeps
 * working. Use closeOnPick only when no item opens a dialog from inside the list, because closing the list would hide the dialog with it.
 */
export function MoreMenu({ label, children, closeOnPick = false }: { label: string; children: ReactNode; closeOnPick?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="moremenu" ref={box}>
      <button type="button" className="ico ovbtn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}><OverflowDots /></button>
      <div className="moremenu-list" hidden={!open} onClick={closeOnPick ? () => setOpen(false) : undefined}>{children}</div>
    </div>
  );
}
