-- Archive and delete products (requirements decision 153, backlog: "delete product, bulk delete, archive, bulk archive").
--
--  * products.archived_at: an archived product is hidden from the Catalogue (unless "Archived" is chosen) and from the order
--    pickers, but stays in the database so old orders, receipts and stock still show it. Archiving and restoring are plain
--    updates under the existing row-level security, written to the History by the two functions below.
--  * search_products gets p_archived ('active' = default, 'archived', 'all') and returns archived_at.
--  * delete_products really deletes products that nothing depends on. A product with orders, inventory or any other reference is
--    kept and reported back (the person archives those instead). Its picture and attachment rows and its supplier prices go with it.
--    Picture and attachment FILES stay in storage, as with "Undo import".

alter table public.products add column archived_at timestamptz;
create index products_workspace_archived_idx on public.products (workspace_id) where archived_at is not null;

drop function if exists public.search_products(uuid, text, integer, integer, text, text);

create function public.search_products(p_workspace uuid, p_query text, p_limit integer, p_offset integer,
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
           end as k_num
      from hits h
  )
  select k.id, k.name::text, k.sku::text, k.gtin::text, k.msrp::numeric, k.category_id, k.subcategory_id, k.primary_image_file_id, k.archived_at,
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

revoke all on function public.search_products(uuid, text, integer, integer, text, text, text) from public, anon;
grant execute on function public.search_products(uuid, text, integer, integer, text, text, text) to authenticated, service_role;

-- ------------------------------------------------------------------ archive / restore
create function public.set_products_archived(p_workspace uuid, p_ids uuid[], p_archive boolean) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_row record; v_count integer := 0;
begin
  if auth.uid() is null or p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 200 then
    raise exception 'Too many products in one request.' using errcode = '22023';
  end if;
  for v_row in
    select id, sku, name from public.products
     where workspace_id = p_workspace and id = any (coalesce(p_ids, '{}'))
       and ((p_archive and archived_at is null) or (not p_archive and archived_at is not null))
  loop
    update public.products set archived_at = case when p_archive then now() else null end where id = v_row.id;
    perform private.log_audit(p_workspace, 'products', v_row.id, case when p_archive then 'product_archive' else 'product_unarchive' end,
      jsonb_build_object('sku', v_row.sku, 'name', v_row.name), null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- ------------------------------------------------------------------ delete
-- Returns the ids that could NOT be deleted because something still refers to them.
create function public.delete_products(p_workspace uuid, p_ids uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_sku text; v_name text; v_kept uuid[] := '{}';
begin
  if auth.uid() is null or p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 200 then
    raise exception 'Too many products in one request.' using errcode = '22023';
  end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    select sku, name into v_sku, v_name from public.products where workspace_id = p_workspace and id = v_id;
    if not found then continue; end if;
    begin
      update public.products set primary_image_file_id = null where id = v_id and primary_image_file_id is not null;
      delete from public.files where workspace_id = p_workspace and product_id = v_id and purpose in ('product_image', 'product_attachment');
      delete from public.supplier_products where workspace_id = p_workspace and product_id = v_id;
      delete from public.products where workspace_id = p_workspace and id = v_id;
      perform private.log_audit(p_workspace, 'products', v_id, 'product_delete', jsonb_build_object('sku', v_sku, 'name', v_name), null);
    exception when foreign_key_violation then
      v_kept := v_kept || v_id;   -- the sub-transaction rolls back everything for this product, including its price rows
    end;
  end loop;
  return v_kept;
end $$;

revoke all on function public.set_products_archived(uuid, uuid[], boolean) from public, anon;
revoke all on function public.delete_products(uuid, uuid[]) from public, anon;
grant execute on function public.set_products_archived(uuid, uuid[], boolean) to authenticated, service_role;
grant execute on function public.delete_products(uuid, uuid[]) to authenticated, service_role;
