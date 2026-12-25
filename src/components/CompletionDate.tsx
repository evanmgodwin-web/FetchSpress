import { fmtDate } from "@/lib/format";
import { SOON_DAYS, bizDaysUntil, daysBetween } from "@/lib/forecast";
import { ShiftMark } from "@/components/ShiftMark";
import type { ArrivalShift } from "@/lib/orderBoard";

/**
 * The "Est. arrival" cell (decisions 114, 124 and 287). The date is followed by a dot that says how the order is going:
 * green = delivered (a confirmed date, not an estimate), red = past the estimated arrival, amber = due within a few business
 * days. An open order that is on track shows the date with no dot; a canceled or Pending order shows a dash.
 */
export function CompletionDate({ status, arrival, deliveredOn, today, shift = null }: { status: string; /** Estimated arrival (Pace.arrival). */ arrival: string | null; deliveredOn: string | null; today: string; shift?: ArrivalShift | null }) {
  if (status === "canceled" || status === "pending") return <span className="muted">—</span>; // no estimate until production starts (decision 178)
  if (status === "delivered" && deliveredOn) {
    return (
      <span className="cdate done" data-tip="Delivered on this date (confirmed, not an estimate)" tabIndex={0}>
        {fmtDate(deliveredOn)}<i className="ddot" aria-hidden="true" /><span className="sr">Delivered</span>
      </span>
    );
  }
  if (!arrival) return <span className="muted">—</span>;
  const late = arrival < today;
  const soon = !late && bizDaysUntil(today, arrival) <= SOON_DAYS;
  if (!late && !soon) return <><span className="cdate">{fmtDate(arrival)}</span><ShiftMark shift={shift} /></>;
  const n = Math.abs(daysBetween(today, arrival));
  const text = late ? `Past estimated arrival by ${n} day${n === 1 ? "" : "s"}` : n === 0 ? "Arrives today" : `Arrives in ${n} day${n === 1 ? "" : "s"}`;
  return (
    <>
      <span className="cdate done" data-tip={text} tabIndex={0}>
        {fmtDate(arrival)}<i className={`ddot ${late ? "late" : "soon"}`} aria-hidden="true" /><span className="sr">{text}</span>
      </span>
      <ShiftMark shift={shift} />
    </>
  );
}
