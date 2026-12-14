-- Column sorting on the list screens (requirements decision 136, backlog 43).
-- The list screens sort in the database so a sort covers every row, not just the page on screen, and works with paging and search.
--   * search_products takes a sort column and direction (Catalogue and Inventory).
--   * orders_list adds the supplier name, order total, balance, cycle days and completion date to each order (Orders).
--   * suppliers_list adds order count, product count and total spend to each supplier (Suppliers).
--   * payments_list adds the order number and supplier name to each payment (Finances > Payments).
--   * inventory_receipt_summaries also carries the order number (Inventory > Received).
-- All views run with the caller's own permissions (security_invoker), so workspace isolation is unchanged.

-- ------------------------------------------------------------------ search_products with a sort
drop function if exists public.search_products(uuid, text, integer, integer);

create function public.search_products(p_workspace uuid, p_query text, p_limit integer, p_offset integer,
                                       p_sort text default null, p_dir text default 'asc')
returns table (
  id                    uuid,
  name                  text,
  sku                   text,
  gtin                  text,
  msrp                  numeric,
  category_id           uuid,
  subcategory_id        uuid,
  primary_image_file_id uuid,
  total                 bigint
)
language sql stable security invoker set search_path = ''
as $$
  with words as (
    select distinct lower(w) as w, regexp_replace(lower(w), '[^a-z0-9]', '', 'g') as sq
      from regexp_split_to_table(coalesce(p_query, ''), '\s+') as w
     where w <> ''
     order by 1
     limit 8
  ), cand as (
    select p.*,
           lower(p.name) as n,
           lower(p.sku) as s,
           lower(coalesce(p.gtin, '')) as g,
           concat_ws(' ',
             (select lower(c.name) from public.categories c where c.id = p.category_id),
             (select lower(s.name) from public.subcategories s where s.id = p.subcategory_id),
             (select string_agg(lower(su.name), ' ') from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id
               where sp.product_id = p.id and sp.archived_at is null)) as other,
           concat_ws(' ',
             (select regexp_replace(lower(c.name), '[^a-z0-9]', '', 'g') from public.categories c where c.id = p.category_id),
             (select regexp_replace(lower(s.name), '[^a-z0-9]', '', 'g') from public.subcategories s where s.id = p.subcategory_id),
             (select string_agg(regexp_replace(lower(su.name), '[^a-z0-9]', '', 'g'), ' ') from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id
               where sp.product_id = p.id and sp.archived_at is null)) as other_sq
      from public.products p
     where p.workspace_id = p_workspace
  ), scored as (
    select c.*,
           not exists (
             select 1 from words
              where not (strpos(c.n, words.w) > 0 or strpos(c.s, words.w) > 0 or strpos(c.g, words.w) > 0 or strpos(c.other, words.w) > 0)
           ) as exact,
           not exists (
             select 1 from words
              where not (
                   strpos(c.n, words.w) > 0 or strpos(c.s, words.w) > 0 or strpos(c.g, words.w) > 0 or strpos(c.other, words.w) > 0
                or (words.sq <> '' and (
                       strpos(regexp_replace(c.n, '[^a-z0-9]', '', 'g'), words.sq) > 0
                    or strpos(regexp_replace(c.s, '[^a-z0-9]', '', 'g'), words.sq) > 0
                    or strpos(regexp_replace(c.g, '[^a-z0-9]', '', 'g'), words.sq) > 0
                    or strpos(c.other_sq, words.sq) > 0))
                or (length(words.sq) >= 4 and (
                       extensions.word_similarity(words.w, c.n) >= 0.55
                    or extensions.word_similarity(words.w, c.other) >= 0.55))
              )
           ) as loose
      from cand c
  ), hits as (
    select * from scored where loose
  ), keyed as (
    -- Only the chosen sort key is worked out (a CASE branch that is not chosen is never evaluated).
    select h.*,
           case p_sort
             when 'name' then lower(h.name)
             when 'category' then (select concat_ws(' ', lower(c.name), (select lower(s.name) from public.subcategories s where s.id = h.subcategory_id))
                                     from public.categories c where c.id = h.category_id)
             when 'supplier' then (select lower(su.name) from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id
                                    where sp.product_id = h.id and sp.archived_at is null order by sp.created_at, sp.id limit 1)
           end as k_text,
           case p_sort
             when 'msrp' then h.msrp
             when 'cartons' then (select il.cartons_on_hand::numeric from public.inventory_levels il where il.product_id = h.id)
           end as k_num
      from hits h
  )
  select k.id, k.name::text, k.sku::text, k.gtin::text, k.msrp::numeric, k.category_id, k.subcategory_id, k.primary_image_file_id,
         count(*) over () as total
    from keyed k
   order by
     case when p_sort is null or p_sort not in ('name', 'category', 'supplier', 'msrp', 'cartons') then (not k.exact) end,
     case when coalesce(p_dir, 'asc') <> 'desc' then k.k_text end asc nulls last,
     case when p_dir = 'desc' then k.k_text end desc nulls last,
     case when coalesce(p_dir, 'asc') <> 'desc' then k.k_num end asc nulls last,
     case when p_dir = 'desc' then k.k_num end desc nulls last,
     lower(k.name), k.id
   limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

revoke all on function public.search_products(uuid, text, integer, integer, text, text) from public, anon;
grant execute on function public.search_products(uuid, text, integer, integer, text, text) to authenticated, service_role;

-- ------------------------------------------------------------------ orders_list
-- Money is worked out in whole cents with the same rules as the app (src/lib/totals.ts): each line is quantity x unit cost rounded
-- to the cent; entered freight charges replace the inferred amount; with none entered, active shipping payments stand in for it.
create view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.delivered_on is not null then o.delivered_on - o.order_date
            when o.status = 'canceled' then null
            else greatest(current_date - o.order_date, 0) end as cycle_days,
       case when o.status = 'canceled' then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on
from public.orders o
join public.suppliers s on s.workspace_id = o.workspace_id and s.id = o.supplier_id
cross join lateral (
  select
    (select coalesce(sum(round(l.quantity * round(l.unit_cost * 10000) / 100)), 0)
       from public.order_lines l where l.workspace_id = o.workspace_id and l.order_id = o.id) as sub,
    (select count(*) from public.order_freight_charges f where f.workspace_id = o.workspace_id and f.order_id = o.id) as freight_n,
    (select coalesce(sum(round(f.amount * 100)), 0)
       from public.order_freight_charges f where f.workspace_id = o.workspace_id and f.order_id = o.id) as freight,
    (select coalesce(sum(round(p.amount * 100)), 0)
       from public.payments p where p.workspace_id = o.workspace_id and p.order_id = o.id and p.voided_at is null and p.type = 'shipping') as ship,
    (select coalesce(sum(round(p.amount * 100)), 0)
       from public.payments p where p.workspace_id = o.workspace_id and p.order_id = o.id and p.voided_at is null) as paid
) t;

-- ------------------------------------------------------------------ suppliers_list
-- Spend counts every active payment on the supplier's orders (the same rule as supplier_spend and Finances).
create view public.suppliers_list with (security_invoker = true) as
select s.id, s.workspace_id, s.name, s.contact_name, s.email, s.phone, s.archived_at, s.contact_photo_file_id,
       (select count(*) from public.orders o where o.workspace_id = s.workspace_id and o.supplier_id = s.id)::integer as order_count,
       (select count(*) from public.supplier_products sp where sp.workspace_id = s.workspace_id and sp.supplier_id = s.id and sp.archived_at is null)::integer as product_count,
       (select coalesce(sum(p.amount), 0) from public.payments p join public.orders o on o.workspace_id = p.workspace_id and o.id = p.order_id
         where p.workspace_id = s.workspace_id and o.supplier_id = s.id and p.voided_at is null)::numeric(14, 2) as spend
from public.suppliers s;

-- ------------------------------------------------------------------ payments_list
create view public.payments_list with (security_invoker = true) as
select p.id, p.workspace_id, p.order_id, p.type, p.amount, p.payment_date, p.confirmation_number, p.freight_method, p.voided_at, p.created_at,
       o.order_number, s.name::text as supplier_name
from public.payments p
join public.orders o on o.workspace_id = p.workspace_id and o.id = p.order_id
join public.suppliers s on s.workspace_id = o.workspace_id and s.id = o.supplier_id;

-- ------------------------------------------------------------------ receipt summaries carry the order number
create or replace view public.inventory_receipt_summaries with (security_invoker = true) as
select r.workspace_id, r.id as receipt_id, r.receipt_number, r.order_id, r.received_by, r.created_at,
       t.product_count, t.total_cartons, t.photos_missing, o.order_number
from public.inventory_receipts r
join public.orders o on o.workspace_id = r.workspace_id and o.id = r.order_id
cross join lateral (
  select count(*)::integer as product_count,
         coalesce(sum(l.cartons), 0)::integer as total_cartons,
         coalesce(sum(greatest(l.cartons - ph.n, 0)), 0)::integer as photos_missing
    from public.inventory_receipt_lines l
    cross join lateral (select count(*)::integer as n from public.inventory_receipt_photos p
                         where p.workspace_id = l.workspace_id and p.receipt_line_id = l.id and p.removed_at is null) ph
   where l.workspace_id = r.workspace_id and l.receipt_id = r.id) t;

grant select on public.orders_list, public.suppliers_list, public.payments_list to authenticated, service_role;
