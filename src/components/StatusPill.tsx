import { STATUS_LABEL, type OrderStatus } from "@/lib/format";

export function StatusPill({ status }: { status: OrderStatus }) {
  return <span className={`pill s-${status}`}>{STATUS_LABEL[status]}</span>;
}
