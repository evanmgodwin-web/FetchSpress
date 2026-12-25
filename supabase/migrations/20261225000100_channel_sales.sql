-- Sales from the channels a workspace sells on (decision 284). Etsy first, from its "Order Items" file; Shopify and the
-- live connections later write the same two tables. No buyer details are stored.
--  channel_listings: one row per listing (and variation) on a channel, and which product it sells.
--  channel_sales:    one row per item sold (the channel's own line number, so importing a file twice changes nothing).
-- Members read both and change only a listing's link. Rows are written by import_channel_sales().

create table public.channel_listings (
  id              uuid not null default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  channel         text not null check (channel in ('etsy', 'shopify')),
  listing_id      text not null check (btrim(listing_id) <> ''),
  variation       text not null default '',
  title           text not null default '',
  sku             text not null default '',
  product_id      uuid,
  pieces_per_sale int not null default 1 check (pieces_per_sale between 1 and 1000),
  ignored         boolean not null default false,
  matched_by      text check (matched_by in ('sku', 'you')),
  created_at      timestamptz not null default now(),
  primary key (id),
  unique (workspace_id, id),
  unique (workspace_id, channel, listing_id, variation),
  check (not (ignored and product_id is not null)),
  foreign key (workspace_id, product_id) references public.products (workspace_id, id) on delete set null (product_id)
);

create table public.channel_sales (
  id              uuid not null default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  listing_ref     uuid not null,
  channel         text not null check (channel in ('etsy', 'shopify')),
  line_id         text not null check (btrim(line_id) <> ''),
  order_ref       text not null default '',
  sold_on         date not null,
  quantity        int not null check (quantity > 0),
  revenue         numeric(14,2) not null check (revenue >= 0),
  currency        text not null check (currency ~ '^[A-Z]{3}$'),
  created_at      timestamptz not null default now(),
  primary key (id),
  unique (workspace_id, id),
  unique (workspace_id, channel, line_id),
  foreign key (workspace_id, listing_ref) references public.channel_listings (workspace_id, id) on delete cascade
);
create index channel_sales_listing on public.channel_sales (workspace_id, listing_ref);

alter table public.channel_listings enable row level security;
alter table public.channel_sales enable row level security;
revoke all on public.channel_listings, public.channel_sales from anon, authenticated;
grant select on public.channel_listings, public.channel_sales to authenticated;
grant update (product_id, pieces_per_sale, ignored, matched_by) on public.channel_listings to authenticated;
create policy channel_listings_select on public.channel_listings for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy channel_listings_update on public.channel_listings for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy channel_sales_select on public.channel_sales for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

create view public.channel_listing_totals with (security_invoker = true) as
  select l.id, l.workspace_id, l.channel, l.listing_id, l.variation, l.title, l.sku, l.product_id, l.pieces_per_sale, l.ignored, l.matched_by,
         coalesce(sum(s.quantity), 0)::int as sold, coalesce(sum(s.revenue), 0)::numeric(14,2) as revenue, max(s.sold_on) as last_sold_on
    from public.channel_listings l
    left join public.channel_sales s on s.workspace_id = l.workspace_id and s.listing_ref = l.id
   group by l.id;
revoke all on public.channel_listing_totals from anon, authenticated;
grant select on public.channel_listing_totals to authenticated;

create function public.import_channel_sales(p_workspace_id uuid, p_channel text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_listing uuid;
  v_new boolean;
  v_added int := 0;
  v_updated int := 0;
  v_matched int := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id is null or p_workspace_id not in (select private.member_workspace_ids()) then
    raise exception 'not a member of this workspace' using errcode = '42501';
  end if;
  if p_channel not in ('etsy', 'shopify') or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'nothing to import, or too much at once' using errcode = '22023';
  end if;

  for r in
    select * from jsonb_to_recordset(p_rows) as x(line_id text, order_ref text, sold_on date, quantity int, revenue numeric,
      currency text, listing_id text, variation text, title text, sku text)
  loop
    insert into public.channel_listings as l (workspace_id, channel, listing_id, variation, title, sku)
      values (p_workspace_id, p_channel, r.listing_id, coalesce(r.variation, ''), coalesce(r.title, ''), coalesce(r.sku, ''))
    on conflict (workspace_id, channel, listing_id, variation) do update
      set title = case when excluded.title <> '' then excluded.title else l.title end,
          sku = case when excluded.sku <> '' then excluded.sku else l.sku end
    returning l.id into v_listing;

    insert into public.channel_sales as s (workspace_id, listing_ref, channel, line_id, order_ref, sold_on, quantity, revenue, currency)
      values (p_workspace_id, v_listing, p_channel, r.line_id, coalesce(r.order_ref, ''), r.sold_on, r.quantity, r.revenue, r.currency)
    on conflict (workspace_id, channel, line_id) do update
      set listing_ref = excluded.listing_ref, sold_on = excluded.sold_on, quantity = excluded.quantity,
          revenue = excluded.revenue, currency = excluded.currency
    returning (s.xmax = 0) into v_new;
    if v_new then v_added := v_added + 1; else v_updated := v_updated + 1; end if;
  end loop;

  -- Link by SKU (capitals and spaces aside) when exactly one active product has it. A choice a person made is never changed.
  with hit as (
    select l.id, (array_agg(p.id))[1] as product_id
      from public.channel_listings l
      join public.products p on p.workspace_id = l.workspace_id and p.archived_at is null
       and lower(regexp_replace(p.sku, '\s', '', 'g')) = lower(regexp_replace(l.sku, '\s', '', 'g'))
     where l.workspace_id = p_workspace_id and l.matched_by is null and l.product_id is null and not l.ignored and btrim(l.sku) <> ''
     group by l.id
    having count(*) = 1
  )
  update public.channel_listings l set product_id = hit.product_id, matched_by = 'sku' from hit where l.id = hit.id;
  get diagnostics v_matched = row_count;

  return jsonb_build_object('added', v_added, 'updated', v_updated, 'matched', v_matched);
end $$;
revoke all on function public.import_channel_sales(uuid, text, jsonb) from public, anon;
grant execute on function public.import_channel_sales(uuid, text, jsonb) to authenticated;
