"use server";

import { todayIn } from "@/lib/forecast";
import { UUID_RE } from "@/lib/format";
import { orderPace, transitTimes, typicalCycles } from "@/lib/orderBoard";
import { addEstimateDates, loadCycleHistory, loadShippingSettings } from "@/lib/orderData";
import { orderTotals } from "@/lib/totals";
import type { OrderQuickViewData } from "@/lib/orderQuickView";
import { productImageUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";

/** What the Orders preview shows for one order (decision 258). Read-only. */
export async function quickViewOrder(id: string): Promise<{ ok: true; data: OrderQuickViewData } | { ok: false; error: string }> {
  if (!UUID_RE.test(String(id))) return { ok: false, error: "That order could not be found." };
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  const oRes = await supabase.from("orders")
    .select("id, order_number, order_date, status, supplier_id, tracking_url, production_ends_on, delivered_on, cycle_started_on, production_done_on, arrival_set_on")
    .eq("workspace_id", ws).eq("id", id).maybeSingle();
  const o = oRes.data as { id: string; order_number: string; order_date: string; status: string; supplier_id: string; tracking_url: string | null; production_ends_on: string | null; delivered_on: string | null; cycle_started_on: string | null; production_done_on: string | null; arrival_set_on: string | null } | null;
  if (oRes.error || !o) return { ok: false, error: "That order could not be found." };

  const [supRes, lineRes, freightRes, payRes, fileRes] = await Promise.all([
    supabase.from("suppliers").select("name").eq("workspace_id", ws).eq("id", o.supplier_id).maybeSingle(),
    supabase.from("order_lines").select("product_id, quantity, unit_cost").eq("workspace_id", ws).eq("order_id", id).limit(500),
    supabase.from("order_freight_charges").select("amount").eq("workspace_id", ws).eq("order_id", id),
    supabase.from("payments").select("id, type, amount, payment_date, voided_at").eq("workspace_id", ws).eq("order_id", id).order("payment_date", { ascending: false }),
    supabase.from("files").select("original_name").eq("workspace_id", ws).eq("purpose", "order_document").is("removed_at", null).eq("order_id", id).order("created_at", { ascending: false }).limit(20),
  ]);
  const lines = (lineRes.data ?? []) as { product_id: string; quantity: number; unit_cost: number | string }[];
  const pays = (payRes.data ?? []) as { id: string; type: string; amount: number | string; payment_date: string; voided_at: string | null }[];
  const today = todayIn(workspace.timezone);
  const history = await loadCycleHistory(supabase, ws);
  await addEstimateDates(supabase, ws, [o]);
  const typical = typicalCycles(history);
  const transit = transitTimes(await loadShippingSettings(supabase, ws), history);
  const totals = orderTotals(lines, (freightRes.data ?? []) as { amount: number | string }[], pays);

  const ids = [...new Set(lines.map((l) => l.product_id))].slice(0, 200);
  const pRes = ids.length ? await supabase.from("products").select("id, name, sku, primary_image_file_id").eq("workspace_id", ws).in("id", ids) : { data: [] };
  const products = new Map(((pRes.data ?? []) as { id: string; name: string; sku: string; primary_image_file_id: string | null }[]).map((p) => [p.id, p]));
  const shown = lines.slice(0, 8);
  const images = await productImageUrls(supabase, ws, shown.map((l) => products.get(l.product_id)).filter((p): p is NonNullable<typeof p> => !!p).map((p) => ({ id: p.id, primary_image_file_id: p.primary_image_file_id })));

  return {
    ok: true,
    data: {
      id: o.id, number: o.order_number, status: o.status, orderDate: o.order_date,
      supplierId: o.supplier_id, supplier: ((supRes.data as { name: string } | null)?.name) ?? "Supplier", currency: workspace.currency,
      total: totals.grand, paid: totals.paid, balance: totals.net, freight: totals.basis,
      estimatedOn: orderPace(o, today, typical.bySupplier.get(o.supplier_id) ?? null, transit.get(o.supplier_id) ?? null).arrival, deliveredOn: o.delivered_on, trackingUrl: o.tracking_url,
      lines: shown.map((l) => { const p = products.get(l.product_id); return { productId: l.product_id, name: p?.name ?? "A product", sku: p?.sku ?? "", qty: l.quantity, unitCost: Number(l.unit_cost), imageUrl: images.get(l.product_id) ?? null }; }),
      lineCount: lines.length, units: lines.reduce((n, l) => n + l.quantity, 0),
      payments: pays.filter((p) => !p.voided_at).slice(0, 6).map((p) => ({ id: p.id, type: p.type, amount: Number(p.amount), date: p.payment_date })),
      documents: ((fileRes.data ?? []) as { original_name: string }[]).map((f) => f.original_name),
    },
  };
}
