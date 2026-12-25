import type { ArrivalShift } from "@/lib/orderBoard";

/** The early or late marker beside an estimated arrival, with the reason on hover or focus (decision 296). */
export function ShiftMark({ shift, focusable = true }: { shift: ArrivalShift | null; focusable?: boolean }) {
  if (!shift) return null;
  return <span className={`shiftmark ${shift.days < 0 ? "early" : "late"}`} data-tip={shift.tip} tabIndex={focusable ? 0 : undefined} aria-label={shift.tip}>{shift.label}</span>;
}
