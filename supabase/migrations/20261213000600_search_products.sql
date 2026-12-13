-- Paged, searchable product list (decision 99, backlog: the 1,000-product limit).
-- The list screens show one page at a time, and a search has to look through every product, not just the page on screen.
-- Every word typed must appear somewhere in the product's name, SKU, barcode, category, subcategory or the name of a supplier
-- with an active price for it (any case), the same rule the screens use to filter the rows already on the page.
-- It runs with the caller's own permissions, so a person only ever sees their own workspaces' products.

create function public.search_products(p_workspace uuid, p_query text, p_limit integer, p_offset integer)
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
    select distinct lower(w) as w
      from regexp_split_to_table(coalesce(p_query, ''), '\s+') as w
     where w <> ''
     order by 1
     limit 8
  ), hits as (
    select p.*
      from public.products p
     where p.workspace_id = p_workspace
       and not exists (
         select 1 from words
          where not (
               strpos(lower(p.name), words.w) > 0
            or strpos(lower(p.sku), words.w) > 0
            or (p.gtin is not null and strpos(lower(p.gtin), words.w) > 0)
            or exists (select 1 from public.categories c where c.id = p.category_id and strpos(lower(c.name), words.w) > 0)
            or exists (select 1 from public.subcategories s where s.id = p.subcategory_id and strpos(lower(s.name), words.w) > 0)
            or exists (select 1 from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id
                        where sp.product_id = p.id and sp.archived_at is null and strpos(lower(su.name), words.w) > 0)
          )
       )
  )
  select h.id, h.name::text, h.sku::text, h.gtin::text, h.msrp::numeric, h.category_id, h.subcategory_id, h.primary_image_file_id,
         count(*) over () as total
    from hits h
   order by lower(h.name), h.id
   limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0)
$$;

revoke all on function public.search_products(uuid, text, integer, integer) from public, anon;
grant execute on function public.search_products(uuid, text, integer, integer) to authenticated, service_role;
