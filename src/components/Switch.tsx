"use client";

/**
 * The on/off switch (decision 216): a small track with a sliding knob and a text label, for a setting that applies the moment it is
 * flipped (a filter, a view option). It is a real button with role="switch", so keyboards and screen readers treat it as one.
 * Use a checkbox instead for a choice inside a form that is saved with a button.
 */
export function Switch({ checked, onChange, label, count }: { checked: boolean; onChange: (next: boolean) => void; label: string; count?: number }) {
  return (
    <button type="button" role="switch" aria-checked={checked} className="switch" onClick={() => onChange(!checked)}>
      <span className="swtrack" aria-hidden="true"><i /></span>
      <span>{label}{count !== undefined ? ` (${count})` : ""}</span>
    </button>
  );
}
