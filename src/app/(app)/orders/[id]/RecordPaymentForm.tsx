"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { changeOrderStatus } from "@/app/(app)/orders/actions";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { FormDialog } from "@/components/FormDialog";

/**
 * The Record a payment form (backlog 78, decision 217). It saves like any other form; when the order was still Pending, a saved
 * payment then asks whether the order should move to In production (a payment usually means the supplier has started).
 * Saying no leaves the status alone and the question is asked again with the next payment.
 */
export function RecordPaymentForm({ dialogId, orderId, orderNumber, status, children }: { dialogId: string; orderId: string; orderNumber: string; status: string; children: React.ReactNode }) {
  const router = useRouter();
  const { toast } = useToast();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  async function move() {
    setBusy(true);
    try {
      const res = await changeOrderStatus(orderId, "in_production");
      if (!res.ok) { toast(res.error, { kind: "error", persistent: true }); return; }
      toast("Status changed to In production");
      router.refresh();
    } catch {
      toast("The status could not be changed. Check your connection and try again.", { kind: "error", persistent: true });
    } finally {
      setBusy(false);
      setAsk(false);
    }
  }

  return (
    <>
      <FormDialog id={dialogId} heading="Record a payment">
        <ActionForm name="orders.recordPayment" success="Payment recorded" reset className="stack" guard onDone={() => { if (status === "pending") setAsk(true); }}>
          {children}
        </ActionForm>
      </FormDialog>
      <ConfirmDialog open={ask} heading="Move to In production?" confirmLabel="Move to In production" cancelLabel="Keep as Pending" busy={busy} onConfirm={move} onCancel={() => setAsk(false)}>
        <p className="muted" style={{ margin: 0 }}>{orderNumber} is still Pending and a payment was just recorded. Moving it to In production starts its cycle time. You can change the status at any time.</p>
      </ConfirmDialog>
    </>
  );
}
