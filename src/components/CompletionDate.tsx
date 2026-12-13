import { fmtDate } from "@/lib/format";

/**
 * The "Estimated completion" cell (decision 114). An open order shows its estimated ready date as plain text; a delivered order shows
 * the actual delivery date with a green dot, because that date is confirmed, not an estimate; a canceled order shows a dash.
 */
export function CompletionDate({ status, estimated, deliveredOn }: { status: string; estimated: string | null; deliveredOn: string | null }) {
  if (status === "canceled") return <span className="muted">—</span>;
  if (status === "delivered" && deliveredOn) {
    return (
      <span className="cdate done" data-tip="Delivered on this date (confirmed, not an estimate)" tabIndex={0}>
        <i className="ddot" aria-hidden="true" />{fmtDate(deliveredOn)}<span className="sr">Delivered</span>
      </span>
    );
  }
  return estimated ? <span className="cdate">{fmtDate(estimated)}</span> : <span className="muted">—</span>;
}
