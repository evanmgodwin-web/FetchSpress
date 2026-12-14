"use client";

import { useEffect, useRef, useState } from "react";
import { ActionForm } from "@/components/ActionForm";

/**
 * The cartons-on-hand number on the Inventory list, editable in place (decisions 127 and 134): a pencil appears beside the
 * number on hover (always on a phone, and on keyboard focus). It opens a small box with Save and Cancel; Enter saves, Esc cancels.
 * Save first asks "Change cartons on hand?" in a confirmation window (decision 134) and only saves when the person confirms.
 * Use it for opening stock when a business starts, or to correct the count after a recount.
 */
export function CartonCount({ productId, productName, cartons, hasHistory }: { productId: string; productName: string; cartons: number; hasHistory: boolean }) {
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [ask, setAsk] = useState<number | null>(null); // the new count waiting for confirmation
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (ask !== null && !d.open) d.showModal();
    if (ask === null && d.open) d.close();
  }, [ask]);
  // Save: a number that is not valid goes straight to the server so its message shows under the box; the same number just closes the box.
  function review() {
    const raw = box.current?.querySelector<HTMLInputElement>("input[name=cartons]")?.value.trim() ?? "";
    if (!/^\d{1,4}$/.test(raw)) { box.current?.querySelector("form")?.requestSubmit(); return; }
    if (Number(raw) === cartons) { setEditing(false); return; }
    setAsk(Number(raw));
  }
  useEffect(() => {
    if (editing) box.current?.querySelector<HTMLInputElement>("input[name=cartons]")?.select();
  }, [editing]);

  if (!editing) {
    return (
      <div className="ie ccount">
        <button type="button" className="ieedit" data-tip={hasHistory ? "Correct the count" : "Enter opening stock"} aria-label={`${hasHistory ? "Correct" : "Set"} cartons on hand for ${productName}`} onClick={() => setEditing(true)}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9a2.1 2.1 0 00-3-3L5 17z" /><path d="M14.5 7.5l2 2" /></svg>
        </button>
        <b className="bigno">{cartons}</b>
      </div>
    );
  }
  return (
    <div ref={box} className="ccount editing">
      <ActionForm
        name="inventory.setCartons" className="ccform" guard onDone={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && ask === null) { e.stopPropagation(); setEditing(false); }
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); review(); }
        }}
      >
        <input type="hidden" name="product_id" value={productId} />
        <input name="cartons" type="text" inputMode="numeric" pattern="[0-9]*" maxLength={4} defaultValue={String(cartons)} aria-label={`Cartons on hand for ${productName}`} className="ccin"
          onInput={(e) => { e.currentTarget.value = e.currentTarget.value.replace(/\D/g, ""); }} />
        <button type="button" className="primary sm" onClick={review}>Save</button>
        <button type="button" className="sm" onClick={() => setEditing(false)}>Cancel</button>
        <dialog ref={dialog} className="modal" aria-labelledby={`cc-title-${productId}`} onCancel={() => setAsk(null)} onClick={(e) => { if (e.target === e.currentTarget) setAsk(null); }}>
          <h3 id={`cc-title-${productId}`} style={{ marginBottom: 8 }}>Change cartons on hand?</h3>
          <p style={{ marginTop: 0 }}><b>{productName}</b> will go from <b>{cartons}</b> to <b>{ask ?? ""}</b> carton{ask === 1 ? "" : "s"} on hand.</p>
          <p className="muted" style={{ marginTop: 0 }}>This is saved in the carton history as a count correction ({ask !== null && ask > cartons ? "+" : "−"}{ask === null ? 0 : Math.abs(ask - cartons)}). You can change the count again at any time.</p>
          <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
            <button type="button" onClick={() => setAsk(null)}>Cancel</button>
            <button type="submit" className="primary" onClick={() => setTimeout(() => setAsk(null), 0)}>Change to {ask ?? ""}</button>
          </div>
        </dialog>
      </ActionForm>
    </div>
  );
}
