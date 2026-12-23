"use client";

import { Button } from "@/components/Button";
import { Chip } from "@/components/Chip";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { breakCarton, breakCartonQuick, undoBreakQuick, type QuickResult } from "@/app/(app)/inventory/actions";
import { confetti } from "@/lib/confetti";

const PRAISE = ["Snip! Carton opened.", "Fresh carton, cut clean.", "Nicely done. Open for business."];
const LOW = ["Last one standing. Time to reorder!", "Running low. Better restock soon!"];
const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];

/** Break one carton by sliding to cut the tape. Without JavaScript the plain form still works. */
export function BreakCarton({ productId, productName, cartons }: { productId: string; productName: string; cartons: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(0);
  const [result, setResult] = useState<(QuickResult & { line?: string }) | null>(null);
  const [undone, setUndone] = useState(false);
  const [pending, start] = useTransition();
  const rangeRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const finished = useRef(false);

  const close = () => {
    const changed = finished.current;
    setOpen(false); setCut(0); setResult(null); setUndone(false); finished.current = false;
    openerRef.current?.focus();
    if (changed) router.refresh();
  };

  useEffect(() => {
    if (!open) return;
    rangeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const onSlide = (v: number) => {
    setCut(v);
    if (v >= 97 && !finished.current) {
      finished.current = true;
      start(async () => {
        const r = await breakCartonQuick(productId);
        if (r.ok) {
          navigator.vibrate?.(30);
          const low = r.cartons <= 1;
          setResult({ ...r, line: pick(low ? LOW : PRAISE) });
          confetti(0.5, 0.4, low ? 24 : 56);
        } else {
          finished.current = false;
          setCut(0);
          setResult(r);
        }
      });
    }
  };

  const done = result && result.ok;
  return (
    <>
      <form action={breakCarton} onSubmit={(e) => { e.preventDefault(); setOpen(true); }}>
        <input type="hidden" name="product_id" value={productId} />
        <Button buttonRef={openerRef} type="submit" variant="action" disabled={cartons <= 0} aria-label={`Break one carton of ${productName}`}>Break carton</Button>
      </form>
      {/* In the page body, not inside the table cell: a cell passes on its no-wrap text, and its sticky column titles would paint over the dialog */}
      {open && typeof document !== "undefined" && createPortal(
        <>
          <div className="scrim rscrim" onClick={close} />
          <div className="cutbox" role="dialog" aria-modal="true" aria-labelledby="cutTitle">
            <h3 id="cutTitle">Break a carton</h3>
            <div className="muted small">{productName}</div>
            <div className="cutstage">
              <svg className={`cutsvg${done ? " open" : ""}`} viewBox="0 0 220 170" aria-hidden="true" style={{ ["--cut" as string]: cut / 100 }}>
                <g className="cbody"><rect x="30" y="70" width="160" height="90" rx="6" fill="#c8a373" /><rect x="30" y="70" width="160" height="14" fill="#b58f5d" /></g>
                <g className="lidL"><path d="M30 70 L30 48 L112 48 L112 70 Z" fill="#d6b184" /></g>
                <g className="lidR"><path d="M108 70 L108 48 L190 48 L190 70 Z" fill="#cda677" /></g>
                <rect className="tape" x="100" y="48" width="20" height="112" fill="#e9d9b4" opacity=".95" />
                <g className="sparkle"><circle cx="110" cy="58" r="4" fill="#f6c453" /><circle cx="78" cy="40" r="3" fill="#e86f9a" /><circle cx="146" cy="38" r="3" fill="#3f7d58" /></g>
              </svg>
            </div>
            {done ? (
              <div>
                <div className={`cutres${(result as { cartons: number }).cartons <= 1 ? " low" : ""}`} role="status">
                  <b>{undone ? "Carton break undone." : result.line}</b>
                  {!undone && <div>{result.cartons === 0 ? "Out of stock" : `${result.cartons} carton${result.cartons === 1 ? "" : "s"} left`} · {productName}</div>}
                  {!undone && result.needsReorder && <div style={{ marginTop: 6 }}><Chip tone="bad">Flagged to reorder</Chip></div>}
                </div>
                <div className="row" style={{ justifyContent: "center", marginTop: 10 }}>
                  {!undone && <button type="button" disabled={pending} onClick={() => start(async () => { const r = await undoBreakQuick(result.eventId); if (r.ok) setUndone(true); })}>Undo</button>}
                  <button type="button" className="primary" autoFocus onClick={close}>Done</button>
                </div>
              </div>
            ) : (
              <div>
                {result && !result.ok && <p className="alert" role="alert">{result.error}</p>}
                <label className="cutlbl" htmlFor="cutRange">Slide to cut the tape</label>
                <input ref={rangeRef} id="cutRange" className="cutrange" type="range" min={0} max={100} value={cut} disabled={pending} aria-valuetext={`${cut} percent cut`} onChange={(e) => onSlide(Number(e.target.value))} />
                <div className="small muted" style={{ textAlign: "center", marginTop: 6 }}>{cartons} carton{cartons === 1 ? "" : "s"} on hand now. Keyboard: press the right arrow or End.</div>
                <div className="row" style={{ justifyContent: "center", marginTop: 10 }}>
                  <button type="button" onClick={close}>Never mind</button>
                </div>
              </div>
            )}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
