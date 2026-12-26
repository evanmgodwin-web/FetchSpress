"use client";

import { useEffect, useRef, useState } from "react";
import { DatePicker } from "@/components/DatePicker";

type Kind = "deposit" | "balance" | "shipping";

type Props = {
  today: string;
  orderDate: string;
  /**
   * What a Shipping/Freight payment asks about the ready to ship date (decision 319): "ask" whether an order in production is
   * ready, "date" for a shipped or delivered order with no date entered, "" when there is nothing to ask.
   */
  readyQuestion: "ask" | "date" | "";
  /** The earliest and latest ready to ship date allowed. */
  readyMin: string;
  readyMax: string;
  /** Why each type cannot be chosen ("" when it can). */
  blocked: Record<Kind, string>;
  /** The freight method to start with: the one on the order's charges, or "" when there are none or several. */
  method: string;
};

const TYPES: [Kind, string][] = [["deposit", "Deposit"], ["balance", "Balance"], ["shipping", "Shipping/Freight"]];

/** The fields of "Record a payment" (decision 317). Deposit and Balance pay the products; Shipping/Freight pays the freight charges. */
export function PaymentFields({ today, orderDate, readyQuestion, readyMin, readyMax, blocked, method }: Props) {
  const [picked, setPicked] = useState<Kind | null>(null);
  const [paidOn, setPaidOn] = useState(today);
  const [answer, setAnswer] = useState("");
  /** "" until the user picks a ready date of their own: until then it follows the payment date. */
  const [ownReady, setOwnReady] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const type: Kind = picked && !blocked[picked] ? picked : (TYPES.find(([k]) => !blocked[k])?.[0] ?? "deposit");
  useEffect(() => {
    const form = root.current?.closest("form");
    const back = () => { setPicked(null); setPaidOn(today); setAnswer(""); setOwnReady(null); };
    form?.addEventListener("reset", back);
    return () => form?.removeEventListener("reset", back);
  }, [today]);
  const shipping = type === "shipping";
  const follows = !paidOn ? "" : paidOn > readyMax ? readyMax : paidOn < readyMin ? readyMin : paidOn;
  const askDate = shipping && (readyQuestion === "date" || (readyQuestion === "ask" && answer === "yes"));

  return (
    <div className="grid3" ref={root}>
      <label className="field"><span>Type</span>
        <select name="type" value={type} onChange={(e) => setPicked(e.target.value as Kind)}>
          {TYPES.map(([k, label]) => <option key={k} value={k} disabled={!!blocked[k]}>{blocked[k] ? `${label} (${blocked[k]})` : label}</option>)}
        </select>
      </label>
      <label className="field"><span>Amount</span><input name="amount" inputMode="decimal" placeholder="0.00" required /></label>
      <label className="field"><span>Date</span><DatePicker name="payment_date" defaultValue={today} onChange={setPaidOn} min={orderDate} max={today} today={today} /></label>
      <label className="field"><span>Confirmation number</span><input name="confirmation_number" /></label>
      {type === "shipping" && (
        <label className="field"><span>Freight method</span>
          <select name="freight_method" defaultValue={method}><option value="">Choose a method</option><option value="express">Express</option><option value="ocean_freight">Ocean freight</option></select>
        </label>
      )}
      {shipping && readyQuestion === "ask" && (
        <label className="field"><span>Is this order ready to ship?</span>
          <select name="ready_answer" value={answer} onChange={(e) => setAnswer(e.target.value)} required><option value="">Choose an answer</option><option value="yes">Yes</option><option value="no">No, still in production</option></select>
        </label>
      )}
      {askDate && (
        <label className="field"><span>Ready to ship date</span><DatePicker name="ready_on" value={ownReady ?? follows} onChange={setOwnReady} min={readyMin} max={readyMax} today={today} /></label>
      )}
    </div>
  );
}
