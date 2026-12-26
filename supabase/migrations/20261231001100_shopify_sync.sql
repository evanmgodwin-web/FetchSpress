begin;
-- Shopify: new-product check and sales import (decision 326).
--  shopify_sync: what the last checks of the connected store found, and how far sales have been read.
--  channel_sales: a sale that was later fully refunded or canceled stays, as 0 sold.
create table public.shopify_sync (
  id                  uuid not null default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces (id) on delete cascade,
  shop_domain         text not null,
  new_products        jsonb not null default '[]'::jsonb check (jsonb_typeof(new_products) = 'array'),
  products_checked_at timestamptz,
  sales_synced_at     timestamptz,
  primary key (workspace_id),
  unique (id),
  unique (workspace_id, id)
);
alter table public.shopify_sync enable row level security;
revoke all on public.shopify_sync from anon, authenticated;
grant select, insert, update on public.shopify_sync to authenticated;
create policy shopify_sync_select on public.shopify_sync for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy shopify_sync_insert on public.shopify_sync for insert to authenticated
  with check (workspace_id in (select private.owner_workspace_ids()));
create policy shopify_sync_update on public.shopify_sync for update to authenticated
  using (workspace_id in (select private.owner_workspace_ids()))
  with check (workspace_id in (select private.owner_workspace_ids()));

alter table public.channel_sales drop constraint channel_sales_quantity_check;
alter table public.channel_sales add constraint channel_sales_quantity_check check (quantity >= 0);
commit;
