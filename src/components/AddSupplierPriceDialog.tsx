"use client";

import { useRef, type ReactNode } from "react";

/** "Add supplier" button in the card header that opens the add-a-price form in a dialog (as in the prototype). */
export function AddSupplierPriceDialog({ children }: { children?: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>Add supplier</button>
      <dialog
        ref={dialog}
        className="modal"
        aria-labelledby="addsp-title"
        onClick={(e) => { if (e.target === e.currentTarget) dialog.current?.close(); }} // a click on the dimmed area closes it
      >
        <h3 id="addsp-title" style={{ marginBottom: 12 }}>Add a supplier price</h3>
        {children}
        <div style={{ marginTop: 10 }}>
          <button type="button" className="linkbtn" onClick={() => dialog.current?.close()}>Cancel</button>
        </div>
      </dialog>
    </>
  );
}
