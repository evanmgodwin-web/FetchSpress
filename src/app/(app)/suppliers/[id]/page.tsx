import Link from "next/link";
import { Chip } from "@/components/Chip";
import { notFound, redirect } from "next/navigation";
import { ImageUpload } from "@/components/ImageUpload";
import { ActionForm } from "@/components/ActionForm";
import type { SupplierValues } from "@/components/SupplierForm";
import { STATUS_LABEL, UUID_RE, fmtDate, money } from "@/lib/format";
import { supplierPhotoUrls } from "@/lib/thumbs";
import { requireWorkspace } from "@/lib/workspace";
import { averageCycle, averageCycleLabel, daysBetween, todayIn } from "@/lib/forecast";
import { StatTile, StatTiles } from "@/components/StatTile";
import { StatusChip } from "@/components/Chip";
import { CompletionDate } from "@/components/CompletionDate";
import { LiveSearch } from "@/components/LiveSearch";
import { Pagination } from "@/components/Pagination";
import { searchAttrs, searchText } from "@/lib/liveSearch";
import { loadOrdersPage } from "@/lib/orderData";
import { pagingHref, parsePaging } from "@/lib/paging";
import { setSupplierPhoto } from "../photo-actions";
import { timedPage } from "@/lib/timingPage";
import { DataTable } from "@/components/DataTable";

export const dynamic = "force-dynamic";

async function SupplierPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; q?: string; page?: string; pp?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { error, q: search = "" } = sp;
  const { page: pageNo, pageSize, offset } = parsePaging(sp);
  if (!UUID_RE.test(id)) notFound();
  const { supabase, workspace } = await requireWorkspace();
  const { data } = await supabase.from("suppliers").select("id, name, contact_name, email, phone, whatsapp, address, notes, default_production_days, archived_at, contact_photo_file_id").eq("workspace_id", workspace.id).eq("id", id).maybeSingle();
  const supplier = data as (SupplierValues & { id: string; name: string; archived_at: string | null; contact_photo_file_id: string | null }) | null;
  if (!supplier) notFound();
  const photoUrl = (await supplierPhotoUrls(supabase, workspace.id, [{ id: supplier.id, contact_photo_file_id: supplier.contact_photo_file_id }])).get(supplier.id) ?? null;
  // This supplier's orders, one page at a time, newest first (decision 121).
  const today = todayIn(workspace.timezone);
  const history = await loadOrdersPage(supabase, workspace.id, { supplierId: id, search: search.trim(), limit: pageSize, offset });
  if (history.orders.length === 0 && pageNo > 1) redirect(pagingHref(`/suppliers/${id}`, { q: search.trim() || undefined }, 1, pageSize));
  const [{ count: productsPriced }, { data: lastOrderRows }] = await Promise.all([
    supabase.from("supplier_products").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("supplier_id", id).is("archived_at", null),
    supabase.from("orders").select("order_date").eq("workspace_id", workspace.id).eq("supplier_id", id).order("order_date", { ascending: false }).limit(1),
  ]);
  const lastOrder = ((lastOrderRows ?? []) as { order_date: string }[])[0]?.order_date ?? null;
  const [{ data: deliveredRows }, { count }, spendRes] = await Promise.all([
    supabase.from("orders").select("order_date, cycle_started_on, delivered_on, status").eq("workspace_id", workspace.id).eq("supplier_id", id).eq("status", "delivered").not("delivered_on", "is", null).limit(5000),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).eq("supplier_id", id),
    supabase.rpc("supplier_spend", { p_workspace: workspace.id, p_supplier_ids: [id] }),
  ]);
  const avgCycle = averageCycle((deliveredRows ?? []) as { order_date: string; cycle_started_on: string | null; delivered_on: string | null; status: string }[]);
  const spent = spendRes.error ? null : Number(((spendRes.data ?? []) as { spend: number | string }[])[0]?.spend ?? 0);

  return (
    <>
      <div className="pagehead">
        <div>
          <h1>{supplier.name}{supplier.archived_at && <Chip style={{ marginLeft: 10 }}>Archived</Chip>}</h1>
          <p className="muted">{supplier.contact_name ?? "No contact yet"}{supplier.phone && <> · <span className="mono">{supplier.phone}</span></>}</p>
        </div>
        <div className="row">
          <Link className="btn" href={`/suppliers/${id}/edit`}>Edit supplier</Link>
          <Link className="btn" href="/suppliers">Back to suppliers</Link>
        </div>
      </div>
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="card supdetails">
        <header><h3>Details</h3></header>
        <div className="supbody">
          <div className="supphoto">
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt={`Contact photo for ${supplier.name}`} />
            ) : (
              <div className="noimg"><span>No photo yet</span></div>
            )}
            <div className="supphotoctl">
              <ImageUpload allowPaste workspaceId={workspace.id} onUploaded={setSupplierPhoto.bind(null, id)} label={photoUrl ? "Replace" : "Add photo"} />
              {photoUrl && <ActionForm name="suppliers.removePhoto" success="Photo removed"><input type="hidden" name="id" value={id} /><button type="submit" className="linkbtn">Remove</button></ActionForm>}
            </div>
          </div>
          <dl className="sdl">
            <dt>Contact</dt><dd>{supplier.contact_name ?? <span className="muted">—</span>}</dd>
            <dt>Email</dt><dd>{supplier.email ? <a href={`mailto:${supplier.email}`}>{supplier.email}</a> : <span className="muted">—</span>}</dd>
            <dt>Phone</dt><dd className="mono">{supplier.phone ? <a href={`tel:${supplier.phone.replace(/[^\d+]/g, "")}`}>{supplier.phone}</a> : <span className="muted">—</span>}</dd>
            <dt>WhatsApp</dt><dd className="mono">{supplier.whatsapp ?? <span className="muted">—</span>}</dd>
          </dl>
          <dl className="sdl">
            <dt>Production</dt><dd>{supplier.default_production_days ? `${supplier.default_production_days} business days` : <span className="muted">—</span>}</dd>
            <dt>Address</dt><dd style={{ whiteSpace: "pre-line" }}>{supplier.address ?? <span className="muted">—</span>}</dd>
            <dt>Notes</dt><dd style={{ whiteSpace: "pre-line" }}>{supplier.notes ?? <span className="muted">—</span>}</dd>
          </dl>
        </div>
      </section>
      <StatTiles label={`${supplier.name} summary`}>
        <StatTile label="Orders" value={(count ?? 0).toLocaleString("en-US")} sub="with this supplier" />
        <StatTile label="Total spend" value={spent === null ? "—" : money(spent, workspace.currency)} sub="on all orders" />
        <StatTile label="Average cycle time" value={averageCycleLabel(avgCycle)} sub={avgCycle ? `${avgCycle.orders} delivered order${avgCycle.orders === 1 ? "" : "s"}` : "no delivered orders yet"} />
        <StatTile label="Products priced" value={(productsPriced ?? 0).toLocaleString("en-US")} sub="priced by this supplier" />
        <StatTile label="Last order" size="sm" value={lastOrder ? fmtDate(lastOrder) : "—"} sub={lastOrder ? (() => { const d = daysBetween(lastOrder, today); return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`; })() : "no orders yet"} />
      </StatTiles>
      <section className="card" id="order-history">
          <header className="row spread" style={{ marginBottom: 8 }}>
            <h3>Order history</h3>
            {(count ?? 0) > 0 && <LiveSearch initial={search} server placeholder="Search order number, product, status or date" label="Search this supplier's orders" emptyText="No orders match" />}
          </header>
          {history.orders.length === 0 ? (
            <div className="empty">{search.trim() ? `No orders match “${search.trim()}”.` : "No orders with this supplier yet."}</div>
          ) : (
            <DataTable>
                <thead><tr><th>Order</th><th>Status</th><th>Est. completion</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
                <tbody>
                  {history.orders.map((o) => (
                    <tr key={o.id} {...searchAttrs(searchText(o.order_number, STATUS_LABEL[o.status], o.order_date), search)}>
                      <td><Link href={`/orders/${o.id}`} className="ono rowlink">{o.order_number}</Link><div className="small muted">{fmtDate(o.order_date)}</div></td>
                      <td><StatusChip status={o.status} /></td>
                      <td><CompletionDate status={o.status} estimated={o.production_ends_on} deliveredOn={o.delivered_on} today={today} /></td>
                      <td className="num">{money(o.totals.grand, workspace.currency)}</td>
                      <td className="num">{money(o.totals.paid, workspace.currency)}</td>
                      <td className="num">{o.status === "canceled" ? "—" : <b className={o.totals.net < 0 ? "pass" : undefined}>{money(Math.abs(o.totals.net), workspace.currency)}{o.totals.net < 0 ? " credit" : ""}</b>}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
          )}
          <div className="empty" data-live-empty data-hide />
          {history.orders.length > 0 && <Pagination base={`/suppliers/${id}`} params={{ q: search.trim() || undefined }} page={pageNo} pageSize={pageSize} total={history.total} noun="orders" />}
        </section>
    </>
  );
}

export default timedPage("supplier", SupplierPage);
