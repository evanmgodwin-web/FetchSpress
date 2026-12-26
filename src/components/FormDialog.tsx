"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button, type ButtonVariant } from "@/components/Button";

/**
 * A form in a pop-up, and the button that opens it (decision 274). They are separate so one form can be opened from the page header
 * and from its section. Keep the dialog outside collapsible sections: a closed section would hide it. A saved ActionForm closes it.
 */
export function FormDialog({ id, heading, children }: { id: string; heading: string; children: ReactNode }) {
  const close = () => (document.getElementById(id) as HTMLDialogElement | null)?.close();
  // Cancelled or saved, the next opening starts from the saved values.
  useEffect(() => {
    const d = document.getElementById(id) as HTMLDialogElement | null;
    const clear = () => d?.querySelectorAll("form").forEach((f) => f.reset());
    d?.addEventListener("close", clear);
    return () => d?.removeEventListener("close", clear);
  }, [id]);
  return (
    <dialog id={id} className="modal formdialog" aria-labelledby={`${id}-title`} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <h3 id={`${id}-title`} style={{ marginBottom: 12 }}>{heading}</h3>
      {children}
      <div style={{ marginTop: 10 }}><button type="button" className="linkbtn" onClick={close}>Cancel</button></div>
    </dialog>
  );
}

/** A pop-up opened and closed by the screen that owns it, for a form whose next step depends on what was typed (decision 294). */
export function ModalForm({ heading, busy = false, onClose, children }: { heading: string; busy?: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = dialog.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={dialog} className="modal formdialog" aria-label={heading}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <h3 style={{ marginBottom: 12 }}>{heading}</h3>
      {children}
    </dialog>
  );
}

export function OpenDialogButton({ dialog, variant, disabled, tip, children }: { dialog: string; variant?: ButtonVariant; disabled?: boolean; tip?: string; children: ReactNode }) {
  return <Button variant={variant} disabled={disabled} tip={tip} onClick={() => (document.getElementById(dialog) as HTMLDialogElement | null)?.showModal()}>{children}</Button>;
}

/** The same, as an item in an overflow menu. */
export function OpenDialogItem({ dialog, danger = false, children }: { dialog: string; danger?: boolean; children: ReactNode }) {
  return <button type="button" className={danger ? "danger" : undefined} onClick={() => (document.getElementById(dialog) as HTMLDialogElement | null)?.showModal()}>{children}</button>;
}
