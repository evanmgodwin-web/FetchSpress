/** What the Orders preview (the shared side pane) shows for one order (decision 258). Read-only; the order page has everything else. */
export type OrderQuickViewData = {
  id: string; number: string; status: string; orderDate: string;
  supplierId: string; supplier: string; currency: string;
  total: number; paid: number; balance: number;
  /** "unrecorded" when no freight is recorded, so the total is too low. */
  freight: "entered" | "inferred" | "unrecorded";
  estimatedOn: string | null; deliveredOn: string | null; trackingUrl: string | null;
  lines: { productId: string; name: string; sku: string; qty: number; unitCost: number; imageUrl: string | null }[];
  lineCount: number; units: number;
  payments: { id: string; type: string; amount: number; date: string }[];
  documents: string[];
};
