"use client";

import { useEffect, useState } from "react";
import { FunLoader } from "@/components/FunLoader";
import { undoImportChunk, type UndoResult } from "@/app/(app)/catalogue/import/actions";
import { clearUndo, loadUndo, undoSize, type UndoRecord } from "@/lib/importUndo";

const CHUNK = 150;

/** Shown on the product list after an import, for as long as this browser tab is open: one click (and a confirmation) puts the catalogue back. */
export function ImportUndoBanner({ workspaceId }: { workspaceId: string }) {
  const [rec, setRec] = useState<UndoRecord | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<{ done: number; total: number } | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => { setRec(loadUndo(workspaceId)); }, [workspaceId]);
  if (!rec && !done) return null;

  async function undo() {
    if (!rec) return;
    setBusy(true);
    const sum = { removed: 0, restored: 0, keptInUse: 0, changedSince: 0, failed: 0 };
    let problem = "";
    const imagesFor = (ids: Set<string>) => rec!.images.filter((i) => ids.has(i.productId));
    // work through the import in pieces so each request stays small
    const steps: { created: string[]; updated: UndoRecord["updated"]; images: UndoRecord["images"] }[] = [];
    for (let i = 0; i < rec.created.length; i += CHUNK) steps.push({ created: rec.created.slice(i, i + CHUNK).map((c) => c.id), updated: [], images: [] });
    const updatedIds = new Set(rec.updated.map((u) => u.id));
    const createdIds = new Set(rec.created.map((c) => c.id));
    for (let i = 0; i < rec.updated.length; i += CHUNK) {
      const upd = rec.updated.slice(i, i + CHUNK);
      steps.push({ created: [], updated: upd, images: imagesFor(new Set(upd.map((u) => u.id))) });
    }
    const imageOnly = rec.images.filter((i) => !updatedIds.has(i.productId) && !createdIds.has(i.productId));
    for (let i = 0; i < imageOnly.length; i += CHUNK) steps.push({ created: [], updated: [], images: imageOnly.slice(i, i + CHUNK) });
    steps.push({ created: [], updated: [], images: [] }); // last step carries the categories this import created
    for (let n = 0; n < steps.length; n++) {
      setStep({ done: n, total: steps.length });
      const last = n === steps.length - 1;
      let r: UndoResult;
      try {
        r = await undoImportChunk({ ...steps[n], categories: last ? rec.categories : [], subcategories: last ? rec.subcategories : [] });
      } catch { r = { ok: false, message: "The connection was interrupted.", removed: 0, restored: 0, keptInUse: 0, changedSince: 0, failed: 0 }; }
      sum.removed += r.removed; sum.restored += r.restored; sum.keptInUse += r.keptInUse; sum.changedSince += r.changedSince; sum.failed += r.failed;
      if (!r.ok) { problem = r.message ?? "Part of the undo did not finish."; break; }
    }
    setBusy(false); setStep(null); setConfirming(false);
    if (problem) { setDone(`${problem} You can try Undo import again.`); return; }
    clearUndo(workspaceId); setRec(null);
    const parts = [`${sum.removed} product${sum.removed === 1 ? "" : "s"} removed`, `${sum.restored} restored to how ${sum.restored === 1 ? "it was" : "they were"}`];
    if (sum.keptInUse) parts.push(`${sum.keptInUse} kept because something now uses ${sum.keptInUse === 1 ? "it" : "them"}`);
    if (sum.changedSince) parts.push(`${sum.changedSince} left alone because you changed ${sum.changedSince === 1 ? "it" : "them"} since`);
    if (sum.failed) parts.push(`${sum.failed} could not be restored`);
    setDone(`Import undone: ${parts.join(", ")}. Refresh the page to see the list.`);
  }

  if (done) return (
    <p className="okmsg" role="status">{done} <button type="button" className="linkbtn" onClick={() => { setDone(null); window.location.reload(); }}>Refresh now</button></p>
  );
  if (!rec) return null;
  const n = undoSize(rec);
  return (
    <div className="note" role="status" style={{ marginBottom: 12 }}>
      <b>Import finished:</b> {rec.created.length} created, {rec.updated.length} updated{rec.images.length > 0 && `, ${rec.images.length} picture${rec.images.length === 1 ? "" : "s"} added`}.
      {!confirming ? (
        <span className="row" style={{ gap: 8, marginTop: 6 }}>
          <button type="button" onClick={() => setConfirming(true)} disabled={n === 0}>Undo import</button>
          <button type="button" className="linkbtn" onClick={() => { clearUndo(workspaceId); setRec(null); }}>Dismiss</button>
        </span>
      ) : (
        <div className="rmconfirm" style={{ marginTop: 6 }}>
          <p className="small" style={{ margin: "0 0 6px" }}>
            This removes the {rec.created.length} product{rec.created.length === 1 ? "" : "s"} the import created and puts the {rec.updated.length} it updated back as they were.
            Anything you changed since, or that is now used by an order or supplier price, is left alone.
          </p>
          {busy && step && <FunLoader kind="work" label="Undoing the import" done={step.done} total={step.total} compact />}
          <span className="row" style={{ gap: 8 }}>
            <button type="button" className="primary" disabled={busy} onClick={() => void undo()}>{busy ? "Undoing…" : "Yes, undo import"}</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          </span>
        </div>
      )}
    </div>
  );
}
