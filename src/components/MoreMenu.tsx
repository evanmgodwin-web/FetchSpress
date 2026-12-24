"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** The "•••" button beside a record's main buttons (decision 271). Its contents stay mounted, so a confirmation opened from it keeps working. */
export function MoreMenu({ label, children }: { label: string; children: ReactNode }) {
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
      <button type="button" className="btn" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>•••</button>
      <div className="moremenu-list" hidden={!open}>{children}</div>
    </div>
  );
}
