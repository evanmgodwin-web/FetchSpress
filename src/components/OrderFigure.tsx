import type { ReactNode } from "react";

/**
 * The key figure at the right of an order row on Home (decision 254): one big serif number or phrase, a small label under it and, where
 * progress means something, a thin bar. What goes in it is the one thing that matters in that container: the balance still owed, the days
 * until arrival or until ready, the amount due. `tone="bad"` turns it red (late, past due); `"good"` uses the accent. Server-safe.
 */
export function OrderFigure({ big, label, pct, tone }: { big: ReactNode; label?: ReactNode; pct?: number | null; tone?: "bad" | "good" }) {
  return (
    <div className={`ofig${tone ? ` ${tone}` : ""}`}>
      <div className="ofig-big">{big}</div>
      {label && <div className="ofig-lab">{label}</div>}
      {pct !== undefined && pct !== null && <div className="ofig-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>}
    </div>
  );
}
