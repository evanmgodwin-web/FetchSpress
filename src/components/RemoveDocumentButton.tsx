"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ButtonIcon } from "@/components/ButtonIcon";
import { ConfirmDialog } from "@/components/ConfirmDialog";

/** Remove with a confirmation modal (decisions 85 and 141), then saved in place (decision 86). The stored file is deleted for good. */
export function RemoveDocumentButton({ orderId, fileId, name }: { orderId: string; fileId: string; name: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <ActionForm name="orders.removeDocument" success="Document deleted" className="row" onDone={() => setAsking(false)}>
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="file_id" value={fileId} />
      <button type="button" className="danger" onClick={() => setAsking(true)} aria-label={`Delete ${name}`}><ButtonIcon name="delete" />Delete</button>
      <ConfirmDialog open={asking} heading="Delete this document?" confirmLabel="Delete document" cancelLabel="Keep it" danger afterSubmit={() => setAsking(false)} onCancel={() => setAsking(false)}>
        <p className="muted" style={{ marginTop: 0 }}><b>{name}</b> will be deleted from this order and from storage. This can't be undone.</p>
      </ConfirmDialog>
    </ActionForm>
  );
}
