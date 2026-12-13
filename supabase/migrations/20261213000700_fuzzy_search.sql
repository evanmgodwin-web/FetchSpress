-- Fuzzy product search (backlog 30, decision 106): "gameboy" finds "Game Boy", "blcvr" finds "BL-CVR", and a small typo still finds the product.
-- Replaces search_products (decision 99). Each typed word has to match somewhere in the name, SKU, barcode, category, subcategory or an
-- active supplier's name in one of three ways: (1) exactly as typed, (2) with spaces and punctuation ignored on both sides,
-- (3) for words of four or more letters, a close spelling (trigram similarity) against the name, category, subcategory or supplier.
-- Products that match every word exactly come first (then by name); looser matches follow (then by name).
-- Runs with the caller's own permissions, as before.

create extension if not exists pg_trgm with schema extensions;

create or replace function public.search_products(p_workspace uuid, p_query text, p_limit integer, p_offset integer)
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
  )
  select h.id, h.name::text, h.sku::text, h.gtin::text, h.msrp::numeric, h.category_id, h.subcategory_id, h.primary_image_file_id,
         count(*) over () as total
    from hits h
   order by (not h.exact), lower(h.name), h.id
   limit least(greatest(coalesce(p_limit, 50), 1), 500)
  offset greatest(coalesce(p_offset, 0), 0)
$$;
