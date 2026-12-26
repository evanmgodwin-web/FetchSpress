"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { changeOrderStatus } from "@/app/(app)/orders/actions";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useToast } from "@/components/Toast";
import { FormDialog } from "@/components/FormDialog";
import { fmtDate } from "@/lib/format";

/**
 * The Record a payment form (backlog 78, decision 217). It saves like any other form; when the order was still Pending, a saved
 * payment then asks whether the order should move to In production (a payment usually means the supplier has started).
 * Saying no leaves the status alone and the question is asked again with the next payment.
 * A shipping payment on an order that is ready to ship asks about Shipped instead (decisions 296 and 319).
 */
export function RecordPaymentForm({ dialogId, orderId, orderNumber, status, readyEntered, children }: { dialogId: string; orderId: string; orderNumber: string; status: string; readyEntered: string | null; children: React.ReactNode }) {
  const router = useRouter();
  const { toast } = useToast();
  const [ask, setAsk] = useState<null | "in_production" | "shipped">(null);
  const sent = useRef({ type: "", ready: "" });
  const [readyOn, setReadyOn] = useState("");
  const [busy, setBusy] = useState(false);

  function saved() {
    const ready = readyEntered ?? sent.current.ready;
    if (sent.current.type === "shipping" && status === "in_production" && ready) { setReadyOn(ready); setAsk("shipped"); }
    else if (status === "pending") setAsk("in_production");
  }

  async function move() {
    if (!ask) return;
    setBusy(true);
    try {
      const res = await changeOrderStatus(orderId, ask);
      if (!res.ok) { toast(res.error, { kind: "error", persistent: true }); return; }
      toast(ask === "shipped" ? "Status changed to Shipped" : "Status changed to In production");
      router.refresh();
    } catch {
      toast("The status could not be changed. Check your connection and try again.", { kind: "error", persistent: true });
    } finally {
      setBusy(false);
      setAsk(null);
    }
  }

  return (
    <>
      <FormDialog id={dialogId} heading="Record a payment">
        {/* Noted as the form is sent, because it clears itself once saved. */}
        <div onSubmitCapture={(e) => { const d = new FormData(e.target as HTMLFormElement); sent.current = { type: String(d.get("type") ?? ""), ready: d.get("ready_answer") === "yes" ? String(d.get("ready_on") ?? "") : "" }; }}>
          <ActionForm name="orders.recordPayment" success="Payment recorded" reset className="stack" guard onDone={saved}>
            {children}
          </ActionForm>
        </div>
      </FormDialog>
      <ConfirmDialog open={ask !== null} busy={busy} onConfirm={move} onCancel={() => setAsk(null)}
        heading={ask === "shipped" ? "Mark as Shipped?" : "Move to In production?"}
        confirmLabel={ask === "shipped" ? "Mark as Shipped" : "Move to In production"}
        cancelLabel={status === "pending" ? "Keep as Pending" : "Keep as In production"}>
        <p className="muted" style={{ margin: 0 }}>{ask === "shipped"
          ? `${orderNumber} is ready to ship, as of ${fmtDate(readyOn)}. Mark it Shipped if it is on its way.`
          : `${orderNumber} is still Pending and a payment was just recorded. Moving it to In production starts its cycle time. You can change the status at any time.`}</p>
      </ConfirmDialog>
    </>
  );
}
