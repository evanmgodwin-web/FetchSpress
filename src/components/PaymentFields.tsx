"use client";

import { useEffect, useRef, useState } from "react";
import { DatePicker } from "@/components/DatePicker";

type Kind = "deposit" | "balance" | "shipping";

type Props = {
  today: string;
  orderDate: string;
  /** A shipped or delivered order: the Shipping/Freight date starts empty, because it sets the ready to ship date. */
  askShippingDate: boolean;
  /** Why each type cannot be chosen ("" when it can). */
  blocked: Record<Kind, string>;
  /** The freight method to start with: the one on the order's charges, or "" when there are none or several. */
  method: string;
};

const TYPES: [Kind, string][] = [["deposit", "Deposit"], ["balance", "Balance"], ["shipping", "Shipping/Freight"]];

/** The fields of "Record a payment" (decision 317). Deposit and Balance pay the products; Shipping/Freight pays the freight charges. */
export function PaymentFields({ today, orderDate, askShippingDate, blocked, method }: Props) {
  const [picked, setPicked] = useState<Kind | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const type: Kind = picked && !blocked[picked] ? picked : (TYPES.find(([k]) => !blocked[k])?.[0] ?? "deposit");
  useEffect(() => {
    const form = root.current?.closest("form");
    const back = () => setPicked(null);
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  }, []);
  const blank = type === "shipping" && askShippingDate;

  return (
    <div className="grid3" ref={root}>
      <label className="field"><span>Type</span>
        <select name="type" value={type} onChange={(e) => setPicked(e.target.value as Kind)}>
          {TYPES.map(([k, label]) => <option key={k} value={k} disabled={!!blocked[k]}>{blocked[k] ? `${label} (${blocked[k]})` : label}</option>)}
        </select>
      </label>
      <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
      <label className="field"><span>Date</span><DatePicker key={blank ? "ask" : "today"} name="payment_date" defaultValue={blank ? "" : today} min={orderDate} max={today} today={today} /></label>
      <label className="field"><span>Confirmation number</span><input name="confirmation_number" /></label>
      {type === "shipping" && (
        <label className="field"><span>Freight method</span>
          <select name="freight_method" defaultValue={method}><option value="">Choose a method</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select>
        </label>
      )}
    </div>
  );
}
