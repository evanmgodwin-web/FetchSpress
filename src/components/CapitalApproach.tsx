"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setCapitalApproach } from "@/app/(app)/finances/capital-actions";
import { FunLoader } from "@/components/FunLoader";
import { useToast } from "@/components/Toast";
import { APPROACHES, APPROACH_KEYS, type Approach } from "@/lib/workingCapital";

/**
 * The Conservative / Moderate / Aggressive switch on the Working capital tab (decision 224). It is a segmented control (one
 * choice of three), highlights the new choice at once, and shows the shared loader while the estimate is worked out again.
 */
export function CapitalApproach({ current }: { current: Approach }) {
  const router = useRouter();
  const { toast } = useToast();
  const [choice, setChoice] = useState<Approach>(current);
  const [busy, setBusy] = useState(false);

  async function pick(next: Approach) {
    if (busy || next === choice) return;
    const before = choice;
    setChoice(next); setBusy(true);
    try {
      const r = await setCapitalApproach(next);
      if (r.ok) { router.refresh(); toast(`${APPROACHES[next].label} estimate ready`); }
      else { setChoice(before); toast(r.error, { kind: "error" }); }
    } catch {
      setChoice(before);
      toast("The estimate took too long or the connection was interrupted. Try again.", { kind: "error" });
    } finally { setBusy(false); }
  }

  return (
    <div className="capapproach">
      <div className="seg" role="group" aria-label="Approach">
        {APPROACH_KEYS.map((k) => (
          <button key={k} type="button" aria-pressed={choice === k} disabled={busy} onClick={() => void pick(k)}>{APPROACHES[k].label}</button>
        ))}
      </div>
      {busy
        ? <FunLoader kind="work" label="Working out your working capital" compact />
        : <p className="muted small">{APPROACHES[choice].blurb} Chance a busy stretch of restocks is covered: {APPROACHES[choice].odds}.</p>}
    </div>
  );
}
