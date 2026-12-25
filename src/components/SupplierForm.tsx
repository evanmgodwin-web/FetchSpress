import { ActionForm } from "@/components/ActionForm";
import { ShippingTimeFields } from "@/components/ShippingTimeFields";

export type SupplierValues = {
  id?: string; name?: string; contact_name?: string | null; email?: string | null; phone?: string | null; whatsapp?: string | null; address?: string | null; notes?: string | null; default_production_days?: number | null; default_ship_days?: number | null; use_actual_shipping?: boolean;
};

export function SupplierForm({ name, supplier, submitLabel }: { name: string; supplier?: SupplierValues; submitLabel: string }) {
  return (
    <ActionForm name={name} success="Supplier saved" className="stack" guard>
      {supplier?.id && <input type="hidden" name="id" value={supplier.id} />}
      <label>Company name<input name="name" required defaultValue={supplier?.name ?? ""} maxLength={200} /></label>
      <label>Contact name<input name="contact_name" defaultValue={supplier?.contact_name ?? ""} /></label>
      <div className="two">
        <label>Email<input name="email" type="email" defaultValue={supplier?.email ?? ""} /></label>
        <label>Phone<input name="phone" defaultValue={supplier?.phone ?? ""} placeholder="+86 ..." /></label>
      </div>
      <label>Default production days (business days, optional)<input name="default_production_days" inputMode="numeric" defaultValue={supplier?.default_production_days ?? ""} placeholder="e.g. 20" style={{ width: 120 }} />
        <span className="small muted">New orders for this supplier start with this number filled in. It can still be changed on each order.</span></label>
      <ShippingTimeFields days={supplier?.default_ship_days ?? null} useActual={supplier?.use_actual_shipping ?? true} />
      <label>WhatsApp<input name="whatsapp" defaultValue={supplier?.whatsapp ?? ""} /></label>
      <label>Address<textarea name="address" rows={2} defaultValue={supplier?.address ?? ""} /></label>
      <label>Notes<textarea name="notes" rows={3} defaultValue={supplier?.notes ?? ""} /></label>
      <div className="row"><button type="submit" className="primary">{submitLabel}</button></div>
    </ActionForm>
  );
}
