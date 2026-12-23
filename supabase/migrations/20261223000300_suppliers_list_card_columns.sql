-- Supplier cards (decision 247) show the default production time and a WhatsApp link, so the sorted supplier list view carries those two
-- columns too. New columns go at the end, which is what create or replace view allows.
create or replace view public.suppliers_list with (security_invoker = true) as
select s.id, s.workspace_id, s.name, s.contact_name, s.email, s.phone, s.archived_at, s.contact_photo_file_id,
       (select count(*) from public.orders o where o.workspace_id = s.workspace_id and o.supplier_id = s.id)::integer as order_count,
       (select count(*) from public.supplier_products sp where sp.workspace_id = s.workspace_id and sp.supplier_id = s.id and sp.archived_at is null)::integer as product_count,
       (select coalesce(sum(p.amount), 0) from public.payments p join public.orders o on o.workspace_id = p.workspace_id and o.id = p.order_id
         where p.workspace_id = s.workspace_id and o.supplier_id = s.id and p.voided_at is null)::numeric(14, 2) as spend,
       s.default_production_days, s.whatsapp
from public.suppliers s;
grant select on public.suppliers_list to authenticated;
