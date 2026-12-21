"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The one way to ask "are you sure?" or to acknowledge a consequence before it happens (backlog 39, decision 141).
 * A modal with a title, a short explanation and two buttons: the safe one (focused first) and the one that goes ahead.
 * Never put these questions inline on the page.
 *
 * Two ways to use it:
 *  - `onConfirm`: the confirm button is a plain button that calls it (New order's supplier change).
 *  - no `onConfirm`: put the dialog inside a form; the confirm button submits that form (Remove document, cartons on hand).
 *    `afterSubmit` runs right after that click (normally closing the dialog, so a message from the save is not hidden behind it).
 * Escape, the Cancel button and a click on the dimmed area all cancel.
 */
export function ConfirmDialog({ open, heading, children, confirmLabel, cancelLabel = "Cancel", busy = false, danger = false, onConfirm, afterSubmit, onCancel, secondaryLabel, onSecondary }: {
  open: boolean; heading: string; children: ReactNode; confirmLabel: string; cancelLabel?: string; busy?: boolean; danger?: boolean;
  onConfirm?: () => void; afterSubmit?: () => void; onCancel: () => void;
  /** An optional middle choice (for example "This order only") between Cancel and the confirm button. */
  secondaryLabel?: string; onSecondary?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={dialog} className="modal" aria-label={heading}
      onCancel={(e) => { e.preventDefault(); if (!busy) onCancel(); }}
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <h3 style={{ marginBottom: 8 }}>{heading}</h3>
      <div style={{ marginTop: 0 }}>{children}</div>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
        <button type="button" disabled={busy} autoFocus onClick={onCancel}>{cancelLabel}</button>
        {secondaryLabel && onSecondary && <button type="button" disabled={busy} onClick={onSecondary}>{secondaryLabel}</button>}
        {onConfirm
          ? <button type="button" className={danger ? "danger" : "primary"} disabled={busy} onClick={onConfirm}>{busy ? "Working…" : confirmLabel}</button>
          : <button type="submit" className={danger ? "danger" : "primary"} disabled={busy} onClick={() => { if (afterSubmit) setTimeout(afterSubmit, 0); }}>{confirmLabel}</button>}
      </div>
    </dialog>
  );
}
