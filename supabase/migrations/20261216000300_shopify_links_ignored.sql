-- Backlog 64, part B2 (decision 152): products remember which Shopify variant they came from, and a workspace can keep a list of
-- Shopify variants it never wants to see in a sync again.
--
-- 1. Link: products.shopify_variant_id / shopify_product_id. A variant can be linked to only one product per workspace. The sync
--    matches by this link first, then by SKU (decision 34), so a changed SKU in Shopify updates the product instead of creating a copy.
-- 2. Ignored: shopify_ignored holds the permanent "ignore" choices. "Ignore until next load" is not stored anywhere.
--    Any member can ignore and restore (like the rest of the import); the table is written directly under row-level security.

alter table public.products
  add column shopify_product_id text check (shopify_product_id is null or btrim(shopify_product_id) <> ''),
  add column shopify_variant_id text check (shopify_variant_id is null or btrim(shopify_variant_id) <> '');

create unique index products_shopify_variant_key on public.products (workspace_id, shopify_variant_id) where shopify_variant_id is not null;

create table public.shopify_ignored (
  workspace_id        uuid not null references public.workspaces (id) on delete cascade,
  shopify_variant_id  text not null check (btrim(shopify_variant_id) <> ''),
  shopify_product_id  text,
  title               text not null default '',
  sku                 text not null default '',
  ignored_by          uuid default auth.uid() references auth.users (id) on delete set null,
  ignored_at          timestamptz not null default now(),
  primary key (workspace_id, shopify_variant_id)
);
alter table public.shopify_ignored enable row level security;

grant select, insert, delete on public.shopify_ignored to authenticated;
create policy shopify_ignored_select on public.shopify_ignored for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy shopify_ignored_insert on public.shopify_ignored for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy shopify_ignored_delete on public.shopify_ignored for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
