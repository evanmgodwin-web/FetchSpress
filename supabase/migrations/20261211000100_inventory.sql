-- Inventory receiving (requirements decisions 44-49).
-- A delivered order is received into inventory ONCE, by carton, with optional per-carton photos.
-- Cartons on hand = received cartons - broken cartons. Break Carton removes one carton; a break that leaves
-- one carton or none flags the product to reorder until new cartons are received.
--
-- Writes go through three functions (receive_inventory, break_carton, undo_carton_break) so each action is
-- atomic and validated. Clients get SELECT only. Photo rows are created by the server (service role) after it
-- has issued a signed upload URL, exactly like public.files.

create type public.inventory_event_type as enum ('receive', 'break');

create table public.inventory_counters (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  last_number  bigint not null default 0
);   -- touched only by the receipt-number trigger; no client policies

-- ------------------------------------------------------------------ receipts
create table public.inventory_receipts (
  id             uuid primary key default gen_random_uuid(),
  workspace_id   uuid not null references public.workspaces (id) on delete cascade,
  receipt_number text not null,                  -- assigned by trigger, e.g. RCV-00001
  order_id       uuid not null,
  received_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, receipt_number),
  unique (workspace_id, order_id),               -- one receipt per order (decision 44)
  foreign key (workspace_id, order_id) references public.orders (workspace_id, id)
);

create function private.assign_receipt_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_n bigint;
begin
  insert into public.inventory_counters as c (workspace_id, last_number) values (new.workspace_id, 1)
  on conflict (workspace_id) do update set last_number = c.last_number + 1
  returning c.last_number into v_n;
  new.receipt_number := 'RCV-' || lpad(v_n::text, 5, '0');
  return new;
end $$;
create trigger inventory_receipts_number before insert on public.inventory_receipts
  for each row execute function private.assign_receipt_number();

-- Only a delivered order can be received.
create function private.receipt_order_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.orders o
                  where o.workspace_id = new.workspace_id and o.id = new.order_id and o.status = 'delivered') then
    raise exception 'only a delivered order can be received into inventory' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger inventory_receipts_order_check before insert on public.inventory_receipts
  for each row execute function private.receipt_order_check();

-- ------------------------------------------------------------------ receipt lines (cartons per product)
create table public.inventory_receipt_lines (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  receipt_id   uuid not null,
  product_id   uuid not null,
  cartons      integer not null check (cartons between 1 and 9999),
  created_at   timestamptz not null default now(),
  unique (workspace_id, id),
  unique (workspace_id, receipt_id, product_id),
  unique (workspace_id, id, product_id, cartons),    -- target for the receive event's foreign key
  foreign key (workspace_id, receipt_id) references public.inventory_receipts (workspace_id, id),
  foreign key (workspace_id, product_id) references public.products (workspace_id, id)
);
create index inventory_receipt_lines_product_idx on public.inventory_receipt_lines (workspace_id, product_id);

-- A product can only be received on a receipt if it is on that receipt's order.
create function private.receipt_line_check() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1
      from public.inventory_receipts r
      join public.order_lines l on l.workspace_id = r.workspace_id and l.order_id = r.order_id
     where r.workspace_id = new.workspace_id and r.id = new.receipt_id and l.product_id = new.product_id) then
    raise exception 'product is not on the order being received' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger inventory_receipt_lines_check before insert on public.inventory_receipt_lines
  for each row execute function private.receipt_line_check();

-- ------------------------------------------------------------------ carton photos (bytes in private storage)
-- Convention: storage_path = '<workspace_id>/receipts/<receipt_id>/<photo_id>.<ext>' in bucket 'workspace-files'.
create table public.inventory_receipt_photos (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  receipt_line_id uuid not null,
  storage_path    text not null unique,
  content_type    text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp', 'image/heic')),
  size_bytes      bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  unique (workspace_id, id),
  constraint inventory_receipt_photos_path_in_workspace check (storage_path like (workspace_id::text || '/receipts/%')),
  foreign key (workspace_id, receipt_line_id) references public.inventory_receipt_lines (workspace_id, id)
);
create index inventory_receipt_photos_line_idx on public.inventory_receipt_photos (workspace_id, receipt_line_id);

-- At most 40 photos per product line (same limit as the prototype).
create function private.receipt_photo_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.inventory_receipt_photos p
       where p.workspace_id = new.workspace_id and p.receipt_line_id = new.receipt_line_id) >= 40 then
    raise exception 'at most 40 photos per product on a receipt' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger inventory_receipt_photos_limit before insert on public.inventory_receipt_photos
  for each row execute function private.receipt_photo_limit();

-- ------------------------------------------------------------------ carton events (the running log)
create table public.inventory_events (
  id              uuid primary key default gen_random_uuid(),
  seq             bigint generated always as identity,      -- strict ordering, independent of clocks
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  product_id      uuid not null,
  event_type      public.inventory_event_type not null,
  cartons         integer not null check (cartons between 1 and 9999),
  receipt_line_id uuid,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  voided_at       timestamptz,                               -- set only by undo_carton_break
  voided_by       uuid references auth.users (id) on delete set null,
  unique (workspace_id, id),
  constraint inventory_events_receive_has_line check ((event_type = 'receive') = (receipt_line_id is not null)),
  constraint inventory_events_break_is_one check (event_type <> 'break' or cartons = 1),
  constraint inventory_events_void_only_breaks check (voided_at is null or event_type = 'break'),
  constraint inventory_events_voided_by_needs_time check (voided_by is null or voided_at is not null),
  foreign key (workspace_id, product_id) references public.products (workspace_id, id),
  -- A receive event must match its receipt line exactly (same product, same carton count).
  foreign key (workspace_id, receipt_line_id, product_id, cartons)
    references public.inventory_receipt_lines (workspace_id, id, product_id, cartons)
);
create unique index inventory_events_line_uidx on public.inventory_events (workspace_id, receipt_line_id)
  where receipt_line_id is not null;
create index inventory_events_product_idx on public.inventory_events (workspace_id, product_id, seq);

-- Receipts and lines are never edited or removed by anyone (a deleted workspace cascades away).
create function private.inventory_immutable() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;   -- whole workspace is being deleted
  end if;
  raise exception '% rows cannot be edited or deleted', tg_table_name using errcode = 'restrict_violation';
end $$;
create trigger inventory_receipts_immutable before update or delete on public.inventory_receipts
  for each row execute function private.inventory_immutable();
create trigger inventory_receipt_lines_immutable before update or delete on public.inventory_receipt_lines
  for each row execute function private.inventory_immutable();

-- Events are append-only too. The single allowed change is voiding a break (undo): it may set voided_at once
-- and must leave every other column untouched. (Separate function: it reads columns only events have.)
create function private.inventory_events_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      return old;   -- whole workspace is being deleted
    end if;
    raise exception 'inventory events cannot be deleted' using errcode = 'restrict_violation';
  end if;
  if old.voided_at is null and new.voided_at is not null and new.event_type = 'break'
     and (new.id, new.seq, new.workspace_id, new.product_id, new.event_type, new.cartons,
          new.receipt_line_id, new.created_by, new.created_at)
         is not distinct from
         (old.id, old.seq, old.workspace_id, old.product_id, old.event_type, old.cartons,
          old.receipt_line_id, old.created_by, old.created_at) then
    return new;
  end if;
  raise exception 'inventory events are append-only' using errcode = 'restrict_violation';
end $$;
create trigger inventory_events_immutable before update or delete on public.inventory_events
  for each row execute function private.inventory_events_guard();

-- ------------------------------------------------------------------ read models (RLS applies via security_invoker)
-- One row per product: cartons on hand, whether it needs reordering, and a status the UI can show.
--   needs_reorder = the latest (non-undone) event is a break AND 1 or fewer cartons remain.
--   stock_status  = none (never stocked) | out | reorder | ok
create view public.inventory_levels with (security_invoker = true) as
select p.workspace_id, p.id as product_id,
       coalesce(s.on_hand, 0)::integer as cartons_on_hand,
       coalesce(l.last_type = 'break' and coalesce(s.on_hand, 0) <= 1, false) as needs_reorder,
       case when l.last_type is null then 'none'
            when coalesce(s.on_hand, 0) <= 0 then 'out'
            when l.last_type = 'break' and s.on_hand <= 1 then 'reorder'
            else 'ok' end as stock_status
from public.products p
left join lateral (
  select sum(case e.event_type when 'receive' then e.cartons else -e.cartons end) as on_hand
    from public.inventory_events e
   where e.workspace_id = p.workspace_id and e.product_id = p.id and e.voided_at is null) s on true
left join lateral (
  select e.event_type as last_type
    from public.inventory_events e
   where e.workspace_id = p.workspace_id and e.product_id = p.id and e.voided_at is null
   order by e.seq desc limit 1) l on true;

-- One row per receipt: totals and how many carton photos are still missing (decision 46).
create view public.inventory_receipt_summaries with (security_invoker = true) as
select r.workspace_id, r.id as receipt_id, r.receipt_number, r.order_id, r.received_by, r.created_at,
       t.product_count, t.total_cartons, t.photos_missing
from public.inventory_receipts r
cross join lateral (
  select count(*)::integer as product_count,
         coalesce(sum(l.cartons), 0)::integer as total_cartons,
         coalesce(sum(greatest(l.cartons - ph.n, 0)), 0)::integer as photos_missing
    from public.inventory_receipt_lines l
    cross join lateral (select count(*)::integer as n from public.inventory_receipt_photos p
                         where p.workspace_id = l.workspace_id and p.receipt_line_id = l.id) ph
   where l.workspace_id = r.workspace_id and l.receipt_id = r.id) t;

-- ------------------------------------------------------------------ row level security (read only for clients)
alter table public.inventory_counters       enable row level security;   -- no policies: server triggers only
alter table public.inventory_receipts       enable row level security;
alter table public.inventory_receipt_lines  enable row level security;
alter table public.inventory_receipt_photos enable row level security;
alter table public.inventory_events         enable row level security;

grant all on public.inventory_counters, public.inventory_receipts, public.inventory_receipt_lines,
             public.inventory_receipt_photos, public.inventory_events to service_role;
grant select on public.inventory_receipts, public.inventory_receipt_lines,
                public.inventory_receipt_photos, public.inventory_events to authenticated;
grant select on public.inventory_levels, public.inventory_receipt_summaries to authenticated, service_role;

create policy inventory_receipts_select on public.inventory_receipts for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy inventory_receipt_lines_select on public.inventory_receipt_lines for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy inventory_receipt_photos_select on public.inventory_receipt_photos for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy inventory_events_select on public.inventory_events for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- Photo bytes: a member may read an object only if a photo row for it exists in their workspace.
create policy "workspace members read receipt photos" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workspace-files'
    and exists (
      select 1 from public.inventory_receipt_photos ph
       where ph.storage_path = name
         and ph.workspace_id in (select private.member_workspace_ids())
    )
  );

-- ------------------------------------------------------------------ actions
-- receive_inventory: p_lines = [{"product_id": "<uuid>", "cartons": 3}, ...]. Returns the new receipt id.
create function public.receive_inventory(p_order_id uuid, p_lines jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid; v_status public.order_status; v_receipt uuid; v_line uuid; v_item jsonb;
  v_prod uuid; v_n integer; v_seen uuid[] := '{}'; v_total integer := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  -- Lock the order so a double-tap cannot create two receipts.
  select o.workspace_id, o.status into v_ws, v_status from public.orders o where o.id = p_order_id for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'order not found' using errcode = 'P0002';
  end if;
  if v_status <> 'delivered' then
    raise exception 'only a delivered order can be received into inventory' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inventory_receipts r where r.workspace_id = v_ws and r.order_id = p_order_id) then
    raise exception 'this order has already been received' using errcode = 'unique_violation';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'enter cartons for at least one product' using errcode = 'check_violation';
  end if;

  insert into public.inventory_receipts (workspace_id, order_id) values (v_ws, p_order_id) returning id into v_receipt;

  for v_item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'cartons', '') !~ '^[0-9]{1,4}$' then
      raise exception 'each line needs a product_id and whole-number cartons from 1 to 9999' using errcode = 'check_violation';
    end if;
    v_prod := (v_item->>'product_id')::uuid;
    v_n := (v_item->>'cartons')::integer;
    if v_n not between 1 and 9999 then
      raise exception 'cartons must be from 1 to 9999' using errcode = 'check_violation';
    end if;
    if v_prod = any (v_seen) then
      raise exception 'a product can appear only once per receipt' using errcode = 'check_violation';
    end if;
    v_seen := v_seen || v_prod;
    insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons)
      values (v_ws, v_receipt, v_prod, v_n) returning id into v_line;
    insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id)
      values (v_ws, v_prod, 'receive', v_n, v_line);
    v_total := v_total + v_n;
  end loop;

  perform private.log_audit(v_ws, 'inventory_receipts', v_receipt, 'inventory_receive', null,
    jsonb_build_object('order_id', p_order_id, 'products', array_length(v_seen, 1), 'cartons', v_total));
  return v_receipt;
end $$;

-- break_carton: removes one carton. Returns {event_id, cartons_on_hand, needs_reorder}.
create function public.break_carton(p_product_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_on_hand integer; v_event uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  -- Locking the product row serialises concurrent breaks, so the count can never go below zero.
  select p.workspace_id into v_ws from public.products p where p.id = p_product_id for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select coalesce(sum(case e.event_type when 'receive' then e.cartons else -e.cartons end), 0) into v_on_hand
    from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = p_product_id and e.voided_at is null;
  if v_on_hand <= 0 then
    raise exception 'no cartons on hand to break' using errcode = 'check_violation';
  end if;
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons)
    values (v_ws, p_product_id, 'break', 1) returning id into v_event;
  perform private.log_audit(v_ws, 'products', p_product_id, 'carton_break',
    jsonb_build_object('cartons_on_hand', v_on_hand), jsonb_build_object('cartons_on_hand', v_on_hand - 1));
  return jsonb_build_object('event_id', v_event, 'cartons_on_hand', v_on_hand - 1, 'needs_reorder', (v_on_hand - 1) <= 1);
end $$;

-- undo_carton_break: take back your own most recent break, within 15 minutes.
create function public.undo_carton_break(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_prod uuid; v_on_hand integer; v_last_type public.inventory_event_type; ev public.inventory_events;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select e.workspace_id, e.product_id into v_ws, v_prod from public.inventory_events e where e.id = p_event_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'carton break not found' using errcode = 'P0002';
  end if;
  perform 1 from public.products p where p.id = v_prod for update;   -- same lock order as break_carton
  select * into ev from public.inventory_events e where e.id = p_event_id for update;
  if ev.event_type <> 'break' or ev.voided_at is not null then
    raise exception 'only a break that has not been undone can be undone' using errcode = 'check_violation';
  end if;
  if ev.created_by is distinct from auth.uid() or ev.created_at < now() - interval '15 minutes' then
    raise exception 'you can only undo your own break, within 15 minutes' using errcode = 'check_violation';
  end if;
  if ev.seq <> (select max(e.seq) from public.inventory_events e
                 where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null) then
    raise exception 'a newer inventory change exists for this product' using errcode = 'check_violation';
  end if;
  update public.inventory_events set voided_at = now(), voided_by = auth.uid() where id = p_event_id;
  select coalesce(sum(case e.event_type when 'receive' then e.cartons else -e.cartons end), 0) into v_on_hand
    from public.inventory_events e where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null;
  select e.event_type into v_last_type from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null order by e.seq desc limit 1;
  perform private.log_audit(v_ws, 'products', v_prod, 'carton_break_undo',
    jsonb_build_object('cartons_on_hand', v_on_hand - 1), jsonb_build_object('cartons_on_hand', v_on_hand));
  return jsonb_build_object('cartons_on_hand', v_on_hand,
                            'needs_reorder', coalesce(v_last_type = 'break' and v_on_hand <= 1, false));
end $$;

revoke all on function public.receive_inventory(uuid, jsonb), public.break_carton(uuid), public.undo_carton_break(uuid) from public, anon;
grant execute on function public.receive_inventory(uuid, jsonb), public.break_carton(uuid), public.undo_carton_break(uuid)
  to authenticated, service_role;
