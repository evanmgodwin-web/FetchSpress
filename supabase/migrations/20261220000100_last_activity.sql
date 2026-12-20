-- Sort the Catalogue by date of last activity (requirements decision 166, requested Dec 20 2026).
-- "Activity" on a product is any of: the product itself edited (details, categories, archive, import), a supplier price added or changed,
-- an order that includes it created or changed, cartons received, a carton opened or restored, or the carton count corrected.
-- One function (product_activity) lists those moments, so the sort and the date shown in the list can never disagree.
-- Both run with the caller's own permissions (security invoker), so workspace isolation is unchanged. No tables change.

create index if not exists supplier_products_product_idx on public.supplier_products (workspace_id, product_id);

create function public.product_activity(p_workspace uuid, p_product uuid)
returns table (at timestamptz, kind text)
language sql stable security invoker set search_path = ''
as $$
  select pr.updated_at, 'edited'::text from public.products pr
   where pr.workspace_id = p_workspace and pr.id = p_product
  union all
  select sp.updated_at, 'price' from public.supplier_products sp
   where sp.workspace_id = p_workspace and sp.product_id = p_product
  union all
  select greatest(o.updated_at, ol.updated_at), 'order'
    from public.order_lines ol join public.orders o on o.workspace_id = ol.workspace_id and o.id = ol.order_id
   where ol.workspace_id = p_workspace and ol.product_id = p_product
  union all
  select ie.created_at, case ie.event_type when 'receive' then 'received' when 'break' then 'carton_opened' else 'adjusted' end
    from public.inventory_events ie
   where ie.workspace_id = p_workspace and ie.product_id = p_product
  union all
  select ie.voided_at, 'carton_restored' from public.inventory_events ie
   where ie.workspace_id = p_workspace and ie.product_id = p_product and ie.voided_at is not null
$$;
revoke all on function public.product_activity(uuid, uuid) from public, anon;
grant execute on function public.product_activity(uuid, uuid) to authenticated, service_role;

-- The most recent activity (when and what) for a page of products.
create function public.product_last_activity(p_workspace uuid, p_products uuid[])
returns table (product_id uuid, at timestamptz, kind text)
language sql stable security invoker set search_path = ''
as $$
  select p.id, a.at, a.kind
    from unnest(coalesce(p_products, '{}'::uuid[])) as p(id)
   cross join lateral (select x.at, x.kind from public.product_activity(p_workspace, p.id) x order by x.at desc, x.kind limit 1) a
$$;
revoke all on function public.product_last_activity(uuid, uuid[]) from public, anon;
grant execute on function public.product_last_activity(uuid, uuid[]) to authenticated, service_role;

-- search_products: one more sort key, 'activity'.
create or replace function public.search_products(p_workspace uuid, p_query text, p_limit integer, p_offset integer,
                                       p_sort text default null, p_dir text default 'asc',
                                       p_archived text default 'active')
returns table (
  id                    uuid,
  name                  text,
  sku                   text,
  gtin                  text,
  msrp                  numeric,
  category_id           uuid,
  subcategory_id        uuid,
  primary_image_file_id uuid,
  archived_at           timestamptz,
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
             (select string_agg(lower(c.name) || ' ' || coalesce(lower(s.name), ''), ' ')
                from public.product_categories pc join public.categories c on c.id = pc.category_id left join public.subcategories s on s.id = pc.subcategory_id
               where pc.product_id = p.id),
             (select string_agg(lower(su.name), ' ') from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id
               where sp.product_id = p.id and sp.archived_at is null)) as other,
           concat_ws(' ',
             (select string_agg(regexp_replace(lower(c.name) || ' ' || coalesce(lower(s.name), ''), '[^a-z0-9 ]', '', 'g'), ' ')
                from public.product_categories pc join public.categories c on c.id = pc.category_id left join public.subcategories s on s.id = pc.subcategory_id
               where pc.product_id = p.id),
             (select string_agg(regexp_replace(lower(su.name), '[^a-z0-9]', '', 'g'), ' ') from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id
               where sp.product_id = p.id and sp.archived_at is null)) as other_sq
      from public.products p
     where p.workspace_id = p_workspace
       and case coalesce(p_archived, 'active') when 'archived' then p.archived_at is not null when 'all' then true else p.archived_at is null end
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
           end as k_num,
           case p_sort
             when 'activity' then (select max(a.at) from public.product_activity(p_workspace, h.id) a)
           end as k_ts
      from hits h
  )
  select k.id, k.name::text, k.sku::text, k.gtin::text, k.msrp::numeric, k.category_id, k.subcategory_id, k.primary_image_file_id, k.archived_at,
         count(*) over () as total
    from keyed k
   order by
     case when p_sort is null or p_sort not in ('name', 'category', 'supplier', 'msrp', 'cartons', 'activity') then (not k.exact) end,
     case when coalesce(p_dir, 'asc') <> 'desc' then k.k_text end asc nulls last,
     case when p_dir = 'desc' then k.k_text end desc nulls last,
     case when coalesce(p_dir, 'asc') <> 'desc' then k.k_num end asc nulls last,
     case when p_dir = 'desc' then k.k_num end desc nulls last,
     case when coalesce(p_dir, 'asc') <> 'desc' then k.k_ts end asc nulls last,
     case when p_dir = 'desc' then k.k_ts end desc nulls last,
     lower(k.name), k.id
   limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0)
$$;


revoke all on function public.search_products(uuid, text, integer, integer, text, text, text) from public, anon;
grant execute on function public.search_products(uuid, text, integer, integer, text, text, text) to authenticated, service_role;
