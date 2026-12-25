"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { deleteOrder, removeOrderTracking, saveOrderTracking } from "@/app/(app)/orders/actions";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { DatePicker } from "@/components/DatePicker";
import { ModalForm } from "@/components/FormDialog";
import { RowMenu, type RowMenuItem } from "@/components/RowMenu";
import { useToast } from "@/components/Toast";

type Step = null | "enter" | "confirm" | "remove" | "delete";

/** The overflow menu for one order on the Orders list (decision 294): Add or Edit tracking, and Delete order. */
export function OrderRowMenu({ id, number, status, trackingUrl, paid, readyOn, earliestReady, today }: { id: string; number: string; status: string; trackingUrl: string | null; paid: string | null; readyOn: string | null; earliestReady: string; today: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [step, setStep] = useState<Step>(null);
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState("");
  const [ready, setReady] = useState(readyOn ?? today);
  const [busy, start] = useTransition();
  const beforeShipped = status === "pending" || status === "in_production";
  const replaces = !!trackingUrl && link.trim() !== trackingUrl;

  const close = () => setStep(null);
  const save = (markShipped: boolean) => start(async () => {
    const res = await saveOrderTracking(id, link, markShipped, ready);
    if (!res.ok) { toast(res.error, { kind: "error", persistent: true }); return; }
    toast(markShipped ? `Tracking saved and ${number} marked shipped` : "Tracking saved");
    close();
    router.refresh();
  });
  const unlink = () => start(async () => {
    const res = await removeOrderTracking(id);
    if (!res.ok) { toast(res.error, { kind: "error", persistent: true }); return; }
    toast("Tracking removed");
    close();
    router.refresh();
  });
  const remove = () => start(async () => {
    const res = await deleteOrder(id);
    if (!res.ok) { toast(res.error, { kind: "error", persistent: true }); close(); return; }
    toast(`${number} deleted`);
    close();
    router.refresh();
  });
  const next = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^https?:\/\/\S+$/i.test(link.trim())) { setProblem("Enter a full web link starting with http:// or https://."); return; }
    if (replaces || beforeShipped) setStep("confirm"); else save(false);
  };

  const items: RowMenuItem[] = [
    ...(status !== "canceled"
      ? [{ label: trackingUrl ? "Edit tracking" : "Add tracking", icon: "tracking" as const, onSelect: () => { setLink(trackingUrl ?? ""); setReady(readyOn ?? today); setProblem(""); setStep("enter"); } }]
      : []),
    { label: "Delete order", icon: "delete" as const, onSelect: () => setStep("delete") },
  ];

  return (
    <>
      <RowMenu label={`More actions for ${number}`} items={items} />
      {/* Drawn on the page itself, so clicks inside a dialog never reach the row behind it. */}
      {step !== null && typeof document !== "undefined" && createPortal(
        <>
          {step === "enter" && (
            <ModalForm heading={`Tracking for ${number}`} busy={busy} onClose={close}>
              <form onSubmit={next} noValidate>
                <label className="field"><span>Tracking link</span>
                  <input type="url" autoFocus value={link} placeholder="https://" aria-invalid={!!problem || undefined} onChange={(e) => { setLink(e.target.value); setProblem(""); }} />
                </label>
                {problem && <p className="small due" role="alert">{problem}</p>}
                <div className="row" style={{ justifyContent: "flex-end", marginTop: 14 }}>
                  {trackingUrl && <button type="button" className="danger" style={{ marginRight: "auto" }} disabled={busy} onClick={() => setStep("remove")}>Remove tracking</button>}
                  <button type="button" disabled={busy} onClick={close}>Cancel</button>
                  <button type="submit" className="primary" disabled={busy}>{busy ? "Working…" : "Save"}</button>
                </div>
              </form>
            </ModalForm>
          )}
          <ConfirmDialog open={step === "confirm"} busy={busy} onCancel={close}
            heading={replaces ? "Replace the existing tracking?" : "Also mark as shipped?"}
            confirmLabel={beforeShipped ? (replaces ? "Replace and mark shipped" : "Save and mark shipped") : "Replace"}
            onConfirm={() => save(beforeShipped)}
            secondaryLabel={beforeShipped ? (replaces ? "Replace only" : "Save tracking only") : undefined}
            onSecondary={() => save(false)}>
            {replaces && <p>{number} already has a tracking link: <span className="mono" style={{ wordBreak: "break-all" }}>{trackingUrl}</span></p>}
            {beforeShipped && (
              <>
                <p>{number} is not marked shipped yet. To mark it shipped, confirm when it was ready.</p>
                <label className="field"><span>Ready to ship date</span><DatePicker value={ready} onChange={setReady} today={today} ariaLabel="Ready to ship date" /></label>
                {ready < earliestReady && ready !== readyOn && <p className="small due" role="alert">This is before production started.</p>}
              </>
            )}
          </ConfirmDialog>
          <ConfirmDialog open={step === "remove"} busy={busy} onCancel={close} danger heading="Remove tracking?" confirmLabel="Remove tracking" onConfirm={unlink}>
            <p>The tracking link will be taken off {number}. Its status stays the same.</p>
          </ConfirmDialog>
          <ConfirmDialog open={step === "delete"} busy={busy} onCancel={close} danger heading={`Delete ${number}?`} confirmLabel="Delete order" onConfirm={remove}>
            <p>{number} will be removed from FetchSpress, along with its files and totals.</p>
            {paid && <p>Its recorded payments ({paid}) will no longer count in Finances.</p>}
            {status === "delivered" && <p>Stock already received from it stays in inventory.</p>}
          </ConfirmDialog>
        </>,
        document.body,
      )}
    </>
  );
}
