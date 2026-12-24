"use client";

import { ButtonIcon } from "@/components/ButtonIcon";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { SelectionBar, useSelection } from "@/components/TableSelection";
import { archiveProducts, deleteProducts } from "@/app/(app)/catalogue/product-bulk-actions";

/**
 * Archiving and deleting products from the Catalogue (decision 153). The selecting itself is the shared TableSelection.
 * Archive and Restore act at once (they can be undone with the opposite button); Delete always asks first in a modal.
 */
function summary(deleted: number, kept: number): string {
  const d = `Deleted ${deleted} product${deleted === 1 ? "" : "s"}.`;
  return kept > 0 ? `${d} ${kept} ${kept === 1 ? "is" : "are"} still used by orders or stock, so ${kept === 1 ? "it was" : "they were"} kept. Archive ${kept === 1 ? "it" : "them"} instead.` : d;
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  return { busy, run: async (f: () => Promise<void>) => { setBusy(true); try { await f(); } finally { setBusy(false); } } };
}

/** The bar that appears when products are selected. `archivedView` shows Restore instead of Archive. */
export function BulkBar({ archivedView, pageIds }: { archivedView: boolean; pageIds: string[] }) {
  const { ids, clear } = useSelection();
  const { toast } = useToast();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const { busy, run } = useBusy();
  if (ids.size === 0) return null;
  const list = [...ids], n = list.length, noun = `${n} product${n === 1 ? "" : "s"}`;

  const archive = () => run(async () => {
    try {
      const r = await archiveProducts(list, !archivedView);
      if (!r.ok) { toast(r.message ?? "That could not be saved.", { kind: "error" }); return; }
      toast(`${archivedView ? "Restored" : "Archived"} ${r.changed} product${r.changed === 1 ? "" : "s"}.`);
      clear(); router.refresh();
    } catch { toast("The connection was interrupted.", { kind: "error" }); }
  });
  const del = () => run(async () => {
    try {
      const r = await deleteProducts(list);
      setAsking(false);
      if (!r.ok) { toast(r.message ?? "That could not be deleted.", { kind: "error" }); return; }
      toast(summary(r.deleted, r.kept.length), { kind: r.kept.length > 0 ? "error" : "ok", persistent: r.kept.length > 0 });
      clear(); router.refresh();
    } catch { setAsking(false); toast("The connection was interrupted.", { kind: "error" }); }
  });

  return (
    <SelectionBar label="Selected products" noun="product" pageIds={pageIds} busy={busy}>
      <button type="button" disabled={busy} onClick={() => void archive()}>{archivedView ? "Restore" : "Archive"}</button>
      <button type="button" className="danger" disabled={busy} onClick={() => setAsking(true)}><ButtonIcon name="delete" />Delete</button>
      <ConfirmDialog open={asking} heading={`Delete ${noun}?`} confirmLabel="Delete" danger busy={busy} onConfirm={() => void del()} onCancel={() => { if (!busy) setAsking(false); }}>
        <p className="muted" style={{ marginTop: 0 }}>This cannot be undone. A product that orders, receipts or stock refer to is not deleted; it is kept and you are told which, so you can archive it instead. Prices and pictures of a deleted product go with it.</p>
      </ConfirmDialog>
    </SelectionBar>
  );
}

/** Archive / Restore / Delete for the one product on its own page. */
export function ProductActions({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const { toast } = useToast();
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const { busy, run } = useBusy();
  const archive = () => run(async () => {
    try {
      const r = await archiveProducts([id], !archived);
      if (!r.ok) { toast(r.message ?? "That could not be saved.", { kind: "error" }); return; }
      toast(archived ? "Restored." : "Archived. It is hidden from the catalogue and from new orders."); router.refresh();
    } catch { toast("The connection was interrupted.", { kind: "error" }); }
  });
  const del = () => run(async () => {
    try {
      const r = await deleteProducts([id]);
      setAsking(false);
      if (!r.ok) { toast(r.message ?? "That could not be deleted.", { kind: "error" }); return; }
      if (r.kept.length > 0) { toast("This product is still used by orders or stock, so it was kept. Archive it instead.", { kind: "error", persistent: true }); return; }
      toast("Product deleted."); router.push("/catalogue");
    } catch { setAsking(false); toast("The connection was interrupted.", { kind: "error" }); }
  });
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void archive()}><ButtonIcon name={archived ? "restore" : "archive"} />{archived ? "Restore" : "Archive"}</button>
      <button type="button" className="danger" disabled={busy} onClick={() => setAsking(true)}><ButtonIcon name="delete" />Delete</button>
      <ConfirmDialog open={asking} heading="Delete this product?" confirmLabel="Delete" danger busy={busy} onConfirm={() => void del()} onCancel={() => { if (!busy) setAsking(false); }}>
        <p className="muted" style={{ marginTop: 0 }}><b>{name}</b> will be deleted for good, with its supplier prices and pictures. If orders, receipts or stock refer to it, it is kept instead, and you can archive it.</p>
      </ConfirmDialog>
    </>
  );
}
