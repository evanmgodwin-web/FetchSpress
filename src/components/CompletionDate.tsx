import { fmtDate } from "@/lib/format";
import { readyInfo, readyText } from "@/lib/forecast";

/**
 * The "Estimated completion" cell (decisions 114 and 124). The date is followed by a dot that says how the order is going:
 * green = delivered (the date is the confirmed delivery date, not an estimate), red = past the estimated ready date,
 * amber = ready within a few business days. An open order that is on track shows the date with no dot; a canceled order shows a dash.
 */
/** The label for a completion date: "Delivered on" when a delivery date is recorded (a confirmed date), otherwise "Est. completion" (the production estimate). */
export function completionLabel(status: string, deliveredOn: string | null): string {
  return status === "delivered" && deliveredOn ? "Delivered on" : "Est. completion";
}

export function CompletionDate({ status, estimated, deliveredOn, today, arrival = false }: { status: string; estimated: string | null; deliveredOn: string | null; today: string; /** The estimate is when a shipped order arrives, not when it is ready. */ arrival?: boolean }) {
  if (status === "canceled" || status === "pending") return <span className="muted">—</span>; // no estimate until production starts (decision 178)
  if (status === "delivered" && deliveredOn) {
    return (
      <span className="cdate done" data-tip="Delivered on this date (confirmed, not an estimate)" tabIndex={0}>
        {fmtDate(deliveredOn)}<i className="ddot" aria-hidden="true" /><span className="sr">Delivered</span>
      </span>
    );
  }
  if (!estimated) return <span className="muted">—</span>;
  if (arrival) return <span className="cdate" data-tip="Estimated arrival" tabIndex={0}>{fmtDate(estimated)}</span>;
  const ready = readyInfo(status, estimated, today);
  if (ready?.state === "overdue" || ready?.state === "soon") {
    const late = ready.state === "overdue";
    return (
      <span className="cdate done" data-tip={readyText(ready)} tabIndex={0}>
        {fmtDate(estimated)}<i className={`ddot ${late ? "late" : "soon"}`} aria-hidden="true" /><span className="sr">{late ? "Past the estimated ready date" : "Ready soon"}</span>
      </span>
    );
  }
  return <span className="cdate">{fmtDate(estimated)}</span>;
}
