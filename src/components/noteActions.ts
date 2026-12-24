"use server";

import { STATUS_LABEL, type OrderStatus } from "@/lib/format";
import { requireWorkspace } from "@/lib/workspace";

export type OrderRef = { id: string; number: string; supplier: string; status: string; date: string };

/** The orders offered when "\" is typed in a note (decision 289), newest first. */
export async function listOrderRefs(): Promise<OrderRef[]> {
  const { supabase, workspace } = await requireWorkspace();
  const [orders, suppliers] = await Promise.all([
    supabase.from("orders").select("id, order_number, order_date, status, supplier_id").eq("workspace_id", workspace.id).order("order_date", { ascending: false }).limit(1000),
    supabase.from("suppliers").select("id, name").eq("workspace_id", workspace.id),
  ]);
  const name = new Map(((suppliers.data ?? []) as { id: string; name: string }[]).map((s): [string, string] => [s.id, s.name]));
  return ((orders.data ?? []) as { id: string; order_number: string; order_date: string; status: OrderStatus; supplier_id: string }[])
    .map((o) => ({ id: o.id, number: o.order_number, supplier: name.get(o.supplier_id) ?? "", status: STATUS_LABEL[o.status], date: o.order_date }));
}
