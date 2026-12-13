"use client";

import { useState } from "react";
import { ActionForm } from "@/components/ActionForm";

/** Remove with a confirmation step (decision 85), then saved in place (decision 86). The stored file is kept; only the order's list entry goes. */
export function RemoveDocumentButton({ orderId, fileId, name }: { orderId: string; fileId: string; name: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="linkbtn" onClick={() => setAsking(true)} aria-label={`Remove ${name}`}>Remove</button>;
  return (
    <ActionForm name="orders.removeDocument" success="Document removed" className="row" style={{ gap: 8 }} onKeyDown={(e) => { if (e.key === "Escape") setAsking(false); }}>
      <input type="hidden" name="order_id" value={orderId} />
      <input type="hidden" name="file_id" value={fileId} />
      <span className="small">Remove this document from the order?</span>
      <button type="submit" className="linkbtn">Yes, remove</button>
      <button type="button" className="linkbtn" onClick={() => setAsking(false)} autoFocus>Keep it</button>
    </ActionForm>
  );
}
