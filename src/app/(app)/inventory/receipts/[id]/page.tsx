import Link from "next/link";
import { Chip } from "@/components/Chip";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/workspace";
import { UUID_RE, fmtDate } from "@/lib/format";
import { CartonPhotos } from "@/components/CartonPhotos";

export const dynamic = "force-dynamic";

type Summary = { receipt_id: string; receipt_number: string; order_id: string; created_at: string; total_cartons: number; photos_missing: number };
type Line = { id: string; product_id: string; cartons: number };

export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;

  const sumRes = await supabase.from("inventory_receipt_summaries").select("receipt_id, receipt_number, order_id, created_at, total_cartons, photos_missing").eq("workspace_id", ws).eq("receipt_id", id).maybeSingle();
  const summary = sumRes.data as Summary | null;
  if (!summary) notFound();

  const [linesRes, orderRes] = await Promise.all([
    supabase.from("inventory_receipt_lines").select("id, product_id, cartons").eq("workspace_id", ws).eq("receipt_id", id),
    supabase.from("orders").select("order_number").eq("workspace_id", ws).eq("id", summary.order_id).maybeSingle(),
  ]);
  const lines = (linesRes.data ?? []) as Line[];
  const productsRes = await supabase.from("products").select("id, name, sku").eq("workspace_id", ws).in("id", lines.map((l) => l.product_id));
  const products = new Map<string, { name: string; sku: string }>(((productsRes.data ?? []) as { id: string; name: string; sku: string }[]).map((p): [string, { name: string; sku: string }] => [p.id, p]));
  // Photos that were not removed (migration 20261212000400). If it is not applied yet, fall back to every photo.
  const photoCols = "id, receipt_line_id, storage_path, created_at";
  const lineIds = lines.map((l) => l.id);
  let photosRes = await supabase.from("inventory_receipt_photos").select(photoCols).eq("workspace_id", ws).in("receipt_line_id", lineIds).is("removed_at", null).order("created_at");
  if (photosRes.error) photosRes = await supabase.from("inventory_receipt_photos").select(photoCols).eq("workspace_id", ws).in("receipt_line_id", lineIds).order("created_at");
  const photoRows = (photosRes.data ?? []) as { id: string; receipt_line_id: string; storage_path: string }[];
  const signed = photoRows.length ? await supabase.storage.from("workspace-files").createSignedUrls(photoRows.map((p) => p.storage_path), 3600) : { data: [] as { path: string | null; signedUrl: string }[] };
  const urlOf = new Map<string, string>();
  for (const r of signed.data ?? []) if (r.path && r.signedUrl) urlOf.set(r.path, r.signedUrl);
  const orderNumber = (orderRes.data as { order_number: string } | null)?.order_number ?? "";

  return (
    <>
      <div className="pagehead">
        <div>
          <h1 className="mono">{summary.receipt_number}</h1>
          <p className="muted">
            Received {fmtDate(summary.created_at)} · order <Link href={`/orders/${summary.order_id}`} className="mono">{orderNumber}</Link> · {summary.total_cartons} carton{summary.total_cartons === 1 ? "" : "s"}
            {summary.photos_missing > 0 && <> · <Chip tone="warn">{summary.photos_missing} photo{summary.photos_missing === 1 ? "" : "s"} missing</Chip></>}
          </p>
        </div>
        <Link className="btn" href="/inventory/received">Back to received</Link>
      </div>
      <div className="stack">
        {lines.map((l) => (
          <section key={l.id} className="card">
            <header>
              <h3>{products.get(l.product_id)?.name ?? "Product"}</h3>
              <span className="muted small"><span className="mono">{products.get(l.product_id)?.sku}</span> · <b>{l.cartons}</b> carton{l.cartons === 1 ? "" : "s"}</span>
            </header>
            <CartonPhotos
              workspaceId={ws} receiptId={id} lineId={l.id} productName={products.get(l.product_id)?.name ?? "product"} cartons={l.cartons}
              photos={photoRows.filter((p) => p.receipt_line_id === l.id).map((p) => ({ id: p.id, url: urlOf.get(p.storage_path) ?? null }))}
            />
          </section>
        ))}
      </div>
      <p className="muted small">Photos are optional: one per carton is the goal, and the receipt shows how many are missing.</p>
    </>
  );
}
