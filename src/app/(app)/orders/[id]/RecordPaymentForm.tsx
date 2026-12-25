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
 * A shipping payment on an order not yet Shipped asks about Shipped instead (decision 296): its date is the ready to ship date.
 */
export function RecordPaymentForm({ dialogId, orderId, orderNumber, status, readyEntered, children }: { dialogId: string; orderId: string; orderNumber: string; status: string; readyEntered: string | null; children: React.ReactNode }) {
  const router = useRouter();
  const { toast } = useToast();
  const [ask, setAsk] = useState<null | "in_production" | "shipped">(null);
  const sent = useRef({ type: "", date: "" });
  const [paidOn, setPaidOn] = useState("");
  const [busy, setBusy] = useState(false);

  function saved() {
    const beforeShipped = status === "pending" || status === "in_production";
    if (sent.current.type === "shipping" && beforeShipped) { setPaidOn(sent.current.date); setAsk("shipped"); }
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
        <div onSubmitCapture={(e) => { const d = new FormData(e.target as HTMLFormElement); sent.current = { type: String(d.get("type") ?? ""), date: String(d.get("payment_date") ?? "") }; }}>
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
          ? `A shipping payment was just recorded for ${orderNumber}. Its ready to ship date is ${readyEntered ? `${fmtDate(readyEntered)}, the date you entered` : `taken from the first shipping payment${paidOn ? ` (this one is dated ${fmtDate(paidOn)})` : ""}`}.`
          : `${orderNumber} is still Pending and a payment was just recorded. Moving it to In production starts its cycle time. You can change the status at any time.`}</p>
      </ConfirmDialog>
    </>
  );
}
