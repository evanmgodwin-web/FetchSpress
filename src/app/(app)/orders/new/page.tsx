import Link from "next/link";
import { requireWorkspace } from "@/lib/workspace";
import { STATUS_LABEL } from "@/lib/format";
import { todayIn } from "@/lib/forecast";
import { NewOrderForm } from "@/components/NewOrderForm";

export const dynamic = "force-dynamic";

export default async function NewOrderPage() {
  const { supabase, workspace } = await requireWorkspace();
  const ws = workspace.id;
  // Only the suppliers are loaded up front; products are searched in the database as the person types (decision 111).
  const { data: supplierData } = await supabase.from("suppliers").select("id, name").eq("workspace_id", ws).is("archived_at", null).order("name");
  const suppliers = (supplierData ?? []) as { id: string; name: string }[];

  return (
    <>
      <div className="pagehead">
        <div><h1>New order</h1><div className="muted">Supplier costs fill in from the catalogue. Edited costs stay on this order unless you opt in.</div></div>
        <Link className="btn" href="/orders">Cancel</Link>
      </div>
      {suppliers.length === 0 ? (
        <div className="empty">Add a supplier first, then you can create orders from them.</div>
      ) : (
        <NewOrderForm
          workspaceId={ws} currency={workspace.currency} today={todayIn(workspace.timezone)} suppliers={suppliers}
          statuses={Object.entries(STATUS_LABEL).map(([value, label]) => ({ value, label }))}
        />
      )}
    </>
  );
}
