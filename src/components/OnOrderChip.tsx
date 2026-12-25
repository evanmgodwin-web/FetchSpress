import Link from "next/link";
import { Chip } from "@/components/Chip";
import type { OnOrder } from "@/lib/onOrder";

/**
 * The tag for a product that is low on stock but already on an order that is In production or Shipped (decision 218): it replaces the
 * red "Reorder" tag so the list says "you need more, and it is on its way", with the order's number as a link. Shows "Arriving" once shipped.
 * `bare` leaves the order number off (the product cards, decision 245; the number is in the quick view). Used on Catalogue and Inventory; Home's Reorder soon card shows the same wording.
 */
export function OnOrderChip({ o, out = false, bare = false }: { o: OnOrder; out?: boolean; bare?: boolean }) {
  const word = o.status === "shipped" ? (o.late ? "Shipped, late" : "Arriving") : o.late ? "On order, late" : "On order";
  return (
    <Link href={`/orders/${o.order_id}`} className="onorderchip">
      <Chip tone={out || o.late ? "bad" : "info"}>{out ? `Out of stock · ${word.toLowerCase()}` : word}{bare ? "" : ` · ${o.number}`}</Chip>
    </Link>
  );
}
