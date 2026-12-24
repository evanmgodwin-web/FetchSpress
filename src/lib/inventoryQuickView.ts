import type { StockState } from "@/lib/stockChip";

export type CartonEvent = { id: string; kind: "receive" | "break" | "adjust_up" | "adjust_down"; change: number; after: number; on: string; receipt: string | null; order: string | null };

/** What the Inventory preview (the shared side pane) shows for one product (decision 264). Read-only. */
export type InventoryQuickViewData = {
  id: string; name: string; sku: string; imageUrl: string | null; categories: string[];
  stock: StockState;
  /** Pieces on orders that are In production or Shipped. */
  incoming: number;
  /** Cartons opened in the last 30 days (undone ones left out). */
  opened30: number;
  lastReceivedOn: string | null;
  orders: { id: string; number: string; status: string; supplier: string; qty: number; endsOn: string | null }[];
  history: CartonEvent[]; historyCount: number;
};

/** Newest first: each event's change, and the count it left behind, worked back from what is on hand now. */
export function cartonHistory<T extends { kind: string; cartons: number }>(newestFirst: T[], onHand: number): (T & { change: number; after: number })[] {
  let after = onHand;
  return newestFirst.map((e) => {
    const change = e.kind === "receive" || e.kind === "adjust_up" ? e.cartons : -e.cartons;
    const row = { ...e, change, after };
    after -= change;
    return row;
  });
}
