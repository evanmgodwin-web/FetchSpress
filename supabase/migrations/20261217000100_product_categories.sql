-- Products in more than one category (backlog 65, requirements decision 156).
--
-- A product can now belong to any number of categories, and to any number of subcategories of those categories (for example
-- System > NES, System > Super Nintendo, Brand > Nintendo and Pre-Order at once). Each membership is one row of
-- product_categories: a category with or without one of its subcategories.
--
--  * products.category_id / subcategory_id stay as the product's "main" category: the first membership in the order the categories
--    are arranged on the Categories screen. The list sort ("Category") and older code keep using them. set_product_categories
--    keeps them in step; a trigger adds a membership whenever those two columns are set directly (the Shopify import still writes them).
--  * Rows are written only through set_product_categories (and the trigger), so the table is read-only for the app.
--  * search_products now also looks at every membership's names.

create table public.product_categories (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  product_id      uuid not null,
  category_id     uuid not null,
  subcategory_id  uuid,
  created_at      timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, product_id) references public.products (workspace_id, id) on delete cascade,
  foreign key (workspace_id, category_id) references public.categories (workspace_id, id),
  foreign key (workspace_id, category_id, subcategory_id) references public.subcategories (workspace_id, category_id, id)
);
create unique index product_categories_key on public.product_categories (product_id, category_id, coalesce(subcategory_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index product_categories_category_idx on public.product_categories (workspace_id, category_id);
create index product_categories_subcategory_idx on public.product_categories (workspace_id, subcategory_id) where subcategory_id is not null;
alter table public.product_categories enable row level security;
grant select on public.product_categories to authenticated;
create policy product_categories_select on public.product_categories for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- Every product's current category (and subcategory) becomes its first membership.
insert into public.product_categories (workspace_id, product_id, category_id, subcategory_id)
select workspace_id, id, category_id, subcategory_id from public.products where category_id is not null;

-- Setting products.category_id / subcategory_id directly (the Shopify import does) also records the membership.
create function private.product_primary_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.category_id is not null then
    insert into public.product_categories (workspace_id, product_id, category_id, subcategory_id)
    values (new.workspace_id, new.id, new.category_id, new.subcategory_id)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger products_primary_membership after insert or update of category_id, subcategory_id on public.products
  for each row execute function private.product_primary_membership();

-- Replaces a product's memberships. p_items is a JSON array like [{"c": "<category id>", "s": "<subcategory id or null>"}].
create function public.set_product_categories(p_workspace uuid, p_product uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prev jsonb; v_new jsonb; v_main record;
begin
  if auth.uid() is null or p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.products where workspace_id = p_workspace and id = p_product) then
    raise exception 'That product could not be found.' using errcode = 'P0002';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The categories must be a list.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 60 then
    raise exception 'Too many categories on one product.' using errcode = '22023';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('c', category_id, 's', subcategory_id) order by created_at, id), '[]'::jsonb) into v_prev
    from public.product_categories where product_id = p_product;

  delete from public.product_categories where workspace_id = p_workspace and product_id = p_product;
  insert into public.product_categories (workspace_id, product_id, category_id, subcategory_id)
  select distinct p_workspace, p_product, (e->>'c')::uuid, nullif(e->>'s', '')::uuid
    from jsonb_array_elements(p_items) e
  on conflict do nothing;

  -- The first membership in the arranged order becomes the main category (one with a subcategory wins over a bare category).
  select pc.category_id, pc.subcategory_id into v_main
    from public.product_categories pc
    join public.categories c on c.id = pc.category_id
    left join public.subcategories s on s.id = pc.subcategory_id
   where pc.product_id = p_product
   order by c.sort_order, c.name, c.id, (pc.subcategory_id is null), s.sort_order, s.name, pc.id
   limit 1;
  update public.products set category_id = v_main.category_id, subcategory_id = v_main.subcategory_id
   where workspace_id = p_workspace and id = p_product
     and (category_id is distinct from v_main.category_id or subcategory_id is distinct from v_main.subcategory_id);

  select coalesce(jsonb_agg(jsonb_build_object('c', category_id, 's', subcategory_id) order by created_at, id), '[]'::jsonb) into v_new
    from public.product_categories where product_id = p_product;
  if v_prev is distinct from v_new then
    perform private.log_audit(p_workspace, 'products', p_product, 'product_categories', jsonb_build_object('categories', v_prev), jsonb_build_object('categories', v_new));
  end if;
end $$;
revoke all on function public.set_product_categories(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_product_categories(uuid, uuid, jsonb) to authenticated, service_role;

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
