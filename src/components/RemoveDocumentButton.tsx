"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmDialog } from "@/components/ConfirmDialog";

/** Remove with a confirmation modal (decisions 85 and 141), then saved in place (decision 86). The stored file is kept; only the order's list entry goes. */
export function RemoveDocumentButton({ orderId, fileId, name }: { orderId: string; fileId: string; name: string }) {
  const [asking, setAsking] = useState(false);
  return (
    <ActionForm name="orders.removeDocument" success="Document removed" className="row" onDone={() => setAsking(false)}>
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="file_id" value={fileId} />
      <button type="button" className="linkbtn" onClick={() => setAsking(true)} aria-label={`Remove ${name}`}>Remove</button>
      <ConfirmDialog open={asking} heading="Remove this document?" confirmLabel="Remove document" cancelLabel="Keep it" danger afterSubmit={() => setAsking(false)} onCancel={() => setAsking(false)}>
        <p className="muted" style={{ marginTop: 0 }}><b>{name}</b> will be taken off this order. The file itself is kept.</p>
      </ConfirmDialog>
    </ActionForm>
  );
}
