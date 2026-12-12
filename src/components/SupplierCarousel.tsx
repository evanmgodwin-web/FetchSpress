"use client";

import { useRef, type ReactNode } from "react";

/** The supplier price cards in a row you can scroll, with Previous and Next buttons (as in the prototype). */
export function SupplierCarousel({ children, count }: { children?: ReactNode; count: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const go = (dir: -1 | 1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * Math.max(240, el.clientWidth * 0.8), behavior: "smooth" });
  };
  return (
    <div className="carwrap">
      {count > 1 && (
        <div className="carbtns">
          <button type="button" aria-label="Previous supplier price" onClick={() => go(-1)}>&#8249;</button>
          <button type="button" aria-label="Next supplier price" onClick={() => go(1)}>&#8250;</button>
        </div>
      )}
      <div
        ref={scroller}
        className="spgrid"
        role="region"
        aria-label="Supplier prices"
        tabIndex={0}
        onChange={(e) => {
          // Only one supplier price can be the one margin uses: ticking a box clears the others on screen straight away
          // (saving is still what stores the choice).
          const t = e.target as HTMLInputElement;
          if (t.name !== "use_for_margin" || !t.checked) return;
          (scroller.current?.querySelectorAll('input[name="use_for_margin"]') as NodeListOf<HTMLInputElement> | undefined)?.forEach((box) => { if (box !== t && !box.disabled) box.checked = false; });
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return; // arrow keys inside a field keep their normal meaning
          if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
          if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
        }}
      >
        {children}
      </div>
    </div>
  );
}
