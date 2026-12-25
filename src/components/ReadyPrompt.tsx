"use client";

import { ConfirmDialog } from "@/components/ConfirmDialog";

/** Asked when a shipped order goes back to production: are the goods still ready? (decision 300) */
export function ReadyPrompt({ open, onAnswer, onCancel }: { open: boolean; onAnswer: (stillReady: boolean) => void; onCancel: () => void }) {
  return (
    <ConfirmDialog open={open} heading="Is this order still ready to ship?" confirmLabel="Yes, still ready" secondaryLabel="No, not ready" onSecondary={() => onAnswer(false)} onConfirm={() => onAnswer(true)} onCancel={onCancel}>
      <p className="muted small">Answering No clears the ready to ship date. Payments you recorded stay as they are.</p>
    </ConfirmDialog>
  );
}

/** Asked before an order goes back to Pending, which clears its production dates (decision 306). */
export function StartOverPrompt({ open, onConfirm, onCancel }: { open: boolean; onConfirm: () => void; onCancel: () => void }) {
  return (
    <ConfirmDialog open={open} heading="Move back to Pending?" confirmLabel="Move to Pending" onConfirm={onConfirm} onCancel={onCancel}>
      <p className="muted small">Pending is a draft, so this order starts over: its production start, ready to ship date and any arrival date you entered are cleared. Payments you recorded stay on the order.</p>
    </ConfirmDialog>
  );
}
