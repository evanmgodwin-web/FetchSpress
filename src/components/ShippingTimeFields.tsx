"use client";

import { useState } from "react";
import { ZERO_SHIP_NOTE } from "@/lib/shipping";

/** A supplier's shipping time and whether its own delivered orders replace it (decision 297). */
export function ShippingTimeFields({ days, useActual }: { days: number | null; useActual: boolean }) {
  const [value, setValue] = useState(days === null ? "" : String(days));
  return (
    <>
      <label className="field"><span>Default shipping time (days in transit, optional)</span>
        <input name="default_ship_days" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. 14" style={{ width: 120 }} />
        <span className="small muted">Added to the ready to ship date to estimate arrival. Calendar days.</span></label>
      {value.trim() === "0" && <p className="small due" role="status" style={{ margin: 0 }}>{ZERO_SHIP_NOTE}</p>}
      <label className="shipcheck"><input type="checkbox" name="use_actual_shipping" defaultChecked={useActual} />
        <span>Use actual data collected from orders with this supplier to update calculations on shipping duration</span></label>
    </>
  );
}
