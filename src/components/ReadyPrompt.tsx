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
