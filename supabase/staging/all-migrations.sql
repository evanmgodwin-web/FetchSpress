-- FetchSpress: all migrations in order, for a brand-new EMPTY Supabase project (staging).
-- Generated from supabase/migrations. Run once, in the SQL editor, on a project with no FetchSpress tables yet.
-- Do NOT run this on production (it already has these).

begin;

-- ===== 20261203000100_foundations.sql =====
-- Milestone 1 / 01: foundations (private schema, enums, money domains, shared helpers).
-- Requires Postgres 15+ (ON DELETE SET NULL (column list) is used later).

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create type public.workspace_role as enum ('owner', 'member');
create type public.order_status   as enum ('pending', 'in_production', 'shipped', 'delivered', 'canceled');
create type public.payment_type   as enum ('deposit', 'balance', 'shipping');
create type public.freight_method as enum ('express', 'ocean_freight');
create type public.file_purpose   as enum ('product_image', 'product_attachment', 'supplier_contact_photo', 'order_document');

-- Money is stored as fixed-precision decimals. Extra precision is REJECTED, never silently rounded.
-- Phase 1 assumes a 2-decimal currency (see docs/Phase-1-Requirements.md change log).
create domain public.money_amt as numeric
  check (value = round(value, 2) and value >= 0 and value < 1000000000000);
-- Merchandise unit costs allow up to four decimal places.
create domain public.unit_cost_amt as numeric
  check (value = round(value, 4) and value >= 0 and value < 1000000000);

-- Valid IANA time zone name?
create function private.is_valid_timezone(tz text) returns boolean
language plpgsql stable set search_path = '' as $$
begin
  perform now() at time zone tz;
  return true;
exception when others then
  return false;
end $$;

-- GTIN-8/12/13/14 format and GS1 mod-10 check digit. NULL passes (optional field).
create function private.is_valid_gtin(g text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  n int;
  i int;
  total int := 0;
begin
  if g is null then return null; end if;
  if g !~ '^[0-9]+$' then return false; end if;
  n := length(g);
  if n not in (8, 12, 13, 14) then return false; end if;
  for i in 1 .. n - 1 loop
    total := total + substr(g, n - i, 1)::int * case when i % 2 = 1 then 3 else 1 end;
  end loop;
  return ((10 - total % 10) % 10) = substr(g, n, 1)::int;
end $$;

-- Who is acting? The signed-in user, or app.actor_id when the server uses the service role.
create function private.current_actor() returns uuid
language sql stable set search_path = '' as $$
  select coalesce(auth.uid(), nullif(current_setting('app.actor_id', true), '')::uuid)
$$;

-- Generic trigger: bump updated_at and row_version (optimistic concurrency token).
-- Clients cannot choose their own row_version: it is always old + 1.
create function private.touch_row() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.row_version := old.row_version + 1;
  return new;
end $$;

-- Same, plus: a business record can never move to another workspace.
create function private.touch_business_row() returns trigger language plpgsql as $$
begin
  if new.workspace_id is distinct from old.workspace_id then
    raise exception 'workspace_id cannot be changed' using errcode = 'check_violation';
  end if;
  new.updated_at := now();
  new.row_version := old.row_version + 1;
  return new;
end $$;

revoke all on function private.is_valid_timezone(text), private.is_valid_gtin(text), private.current_actor() from public;
grant execute on function private.is_valid_timezone(text), private.is_valid_gtin(text), private.current_actor()
  to authenticated, service_role;


-- ===== 20261203000200_workspaces.sql =====
-- Milestone 1 / 02: workspaces, memberships, tenancy helpers.

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> ''),
  currency    text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone    text not null default 'UTC' check (private.is_valid_timezone(timezone)),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version bigint not null default 1
);

create function private.workspaces_guard() returns trigger language plpgsql as $$
begin
  if new.currency is distinct from old.currency then
    raise exception 'workspace currency cannot be changed in Phase 1' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger workspaces_guard before update on public.workspaces
  for each row execute function private.workspaces_guard();
create trigger workspaces_touch before update on public.workspaces
  for each row execute function private.touch_row();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         public.workspace_role not null default 'member',
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- A workspace must always keep at least one Owner.
create function private.protect_last_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_leaving boolean := false;
begin
  if old.role = 'owner' then
    if tg_op = 'DELETE' then
      v_leaving := true;
    else
      v_leaving := new.role <> 'owner' or new.workspace_id <> old.workspace_id or new.user_id <> old.user_id;
    end if;
    -- If the workspace itself is being deleted (cascade) the parent row is already gone: allow.
    if v_leaving
       and exists (select 1 from public.workspaces w where w.id = old.workspace_id)
       and not exists (select 1 from public.workspace_members m
                        where m.workspace_id = old.workspace_id and m.role = 'owner' and m.user_id <> old.user_id) then
      raise exception 'a workspace must keep at least one owner' using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger workspace_members_protect_last_owner before update or delete on public.workspace_members
  for each row execute function private.protect_last_owner();

-- Tenancy helpers. SECURITY DEFINER so policies on workspace_members itself cannot recurse.
-- Returned as sets so policies can use "workspace_id in (select ...)", which Postgres evaluates once per query.
create function private.member_workspace_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.workspace_members m where m.user_id = (select auth.uid())
$$;

create function private.owner_workspace_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.workspace_members m
   where m.user_id = (select auth.uid()) and m.role = 'owner'
$$;

revoke all on function private.member_workspace_ids(), private.owner_workspace_ids() from public;
grant execute on function private.member_workspace_ids(), private.owner_workspace_ids()
  to authenticated, service_role;


-- ===== 20261203000300_catalogue.sql =====
-- Milestone 1 / 03: suppliers, brands, systems, products, supplier prices.
-- Every business table has workspace_id and UNIQUE (workspace_id, id) so children can use
-- composite foreign keys (workspace_id, parent_id): a cross-workspace link is impossible.
-- Composite FKs use NO ACTION (not RESTRICT) so deleting a whole workspace can cascade cleanly.

create table public.suppliers (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces (id) on delete cascade,
  name                  text not null check (btrim(name) <> ''),
  address               text,
  contact_name          text,
  phone                 text,          -- strings: keep '+', leading zeros, spaces
  whatsapp              text,
  email                 text,
  contact_photo_file_id uuid,          -- FK added in the files migration
  notes                 text,
  archived_at           timestamptz,   -- archive, never delete: history stays reachable
  created_by            uuid default auth.uid() references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  row_version           bigint not null default 1,
  unique (workspace_id, id)
);
create index suppliers_workspace_name_idx on public.suppliers (workspace_id, lower(name));

create table public.brands (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name         text not null check (btrim(name) <> ''),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  row_version  bigint not null default 1,
  unique (workspace_id, id)
);
create unique index brands_workspace_name_uidx on public.brands (workspace_id, lower(name));

create table public.systems (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  brand_id     uuid not null,
  name         text not null check (btrim(name) <> ''),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  row_version  bigint not null default 1,
  unique (workspace_id, id),
  unique (workspace_id, brand_id, id),   -- target for products' brand/system consistency FK
  foreign key (workspace_id, brand_id) references public.brands (workspace_id, id)
);
create unique index systems_brand_name_uidx on public.systems (workspace_id, brand_id, lower(name));

create table public.products (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces (id) on delete cascade,
  name                  text not null check (btrim(name) <> ''),
  sku                   text not null check (btrim(sku) <> '' and sku = btrim(sku)),
  primary_image_file_id uuid,          -- FK added in the files migration
  brand_id              uuid,
  system_id             uuid,
  -- Dimensions are length x width x height, stored as entered with the entry unit, and normalised to mm.
  length_value          numeric(12,4) check (length_value > 0),
  width_value           numeric(12,4) check (width_value > 0),
  height_value          numeric(12,4) check (height_value > 0),
  dimension_unit        text not null default 'mm' check (dimension_unit in ('mm', 'cm', 'in')),
  length_mm numeric generated always as
    (length_value * case dimension_unit when 'cm' then 10 when 'in' then 25.4 else 1 end) stored,
  width_mm numeric generated always as
    (width_value * case dimension_unit when 'cm' then 10 when 'in' then 25.4 else 1 end) stored,
  height_mm numeric generated always as
    (height_value * case dimension_unit when 'cm' then 10 when 'in' then 25.4 else 1 end) stored,
  gtin                  text check (gtin is null or private.is_valid_gtin(gtin)),
  msrp                  public.money_amt,       -- workspace currency
  notes                 text,
  created_by            uuid default auth.uid() references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  row_version           bigint not null default 1,
  unique (workspace_id, id),
  constraint products_dimensions_all_or_none check (num_nonnulls(length_value, width_value, height_value) in (0, 3)),
  constraint products_system_requires_brand check (system_id is null or brand_id is not null),
  constraint products_brand_fk foreign key (workspace_id, brand_id) references public.brands (workspace_id, id),
  -- A selected system must belong to the selected brand (and the same workspace).
  constraint products_system_fk foreign key (workspace_id, brand_id, system_id)
    references public.systems (workspace_id, brand_id, id)
);
create unique index products_workspace_sku_uidx on public.products (workspace_id, lower(sku));
create index products_workspace_brand_idx on public.products (workspace_id, brand_id);
create index products_workspace_system_idx on public.products (workspace_id, system_id);

create table public.supplier_products (
  id                uuid primary key default gen_random_uuid(),
  workspace_id      uuid not null references public.workspaces (id) on delete cascade,
  product_id        uuid not null,
  supplier_id       uuid not null,
  current_unit_cost public.unit_cost_amt not null,   -- workspace currency, <= 4 decimals
  archived_at       timestamptz,
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  row_version       bigint not null default 1,
  unique (workspace_id, id),
  unique (workspace_id, product_id, supplier_id),
  foreign key (workspace_id, product_id)  references public.products (workspace_id, id),
  foreign key (workspace_id, supplier_id) references public.suppliers (workspace_id, id)
);
create index supplier_products_supplier_idx on public.supplier_products (workspace_id, supplier_id);

create trigger suppliers_touch         before update on public.suppliers         for each row execute function private.touch_business_row();
create trigger brands_touch            before update on public.brands            for each row execute function private.touch_business_row();
create trigger systems_touch           before update on public.systems           for each row execute function private.touch_business_row();
create trigger products_touch          before update on public.products          for each row execute function private.touch_business_row();
create trigger supplier_products_touch before update on public.supplier_products for each row execute function private.touch_business_row();


-- ===== 20261203000400_orders_payments.sql =====
-- Milestone 1 / 04: purchase orders, order lines, payments, and their database-level rules.

create table public.order_counters (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  last_number  bigint not null default 0
);   -- touched only by the order-number trigger; no client policies

create table public.orders (
  id                     uuid primary key default gen_random_uuid(),
  workspace_id           uuid not null references public.workspaces (id) on delete cascade,
  order_number           text not null,       -- assigned by trigger; immutable
  supplier_invoice_number text,
  order_date             date not null,
  supplier_id            uuid not null,       -- fixed after creation
  status                 public.order_status not null default 'in_production',
  -- NULL = freight charge not entered (inferred from shipping payments); 0 = explicit zero charge.
  quoted_shipping_charge public.money_amt,
  freight_method         public.freight_method,
  idempotency_key        text check (idempotency_key is null or btrim(idempotency_key) <> ''),
  created_by             uuid default auth.uid() references auth.users (id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  row_version            bigint not null default 1,
  unique (workspace_id, id),
  unique (workspace_id, order_number),
  foreign key (workspace_id, supplier_id) references public.suppliers (workspace_id, id)
);
create unique index orders_idempotency_uidx on public.orders (workspace_id, idempotency_key)
  where idempotency_key is not null;
create index orders_status_date_idx   on public.orders (workspace_id, status, order_date desc);
create index orders_supplier_idx      on public.orders (workspace_id, supplier_id, order_date desc);

-- Server-generated, per-workspace, gap-free (the counter increment rolls back with the order).
create function private.assign_order_number() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_n bigint;
begin
  insert into public.order_counters as c (workspace_id, last_number) values (new.workspace_id, 1)
  on conflict (workspace_id) do update set last_number = c.last_number + 1
  returning c.last_number into v_n;
  new.order_number := 'PO-' || lpad(v_n::text, 5, '0');
  return new;
end $$;
create trigger orders_assign_number before insert on public.orders
  for each row execute function private.assign_order_number();

create function private.orders_guard() returns trigger language plpgsql as $$
begin
  if new.order_number is distinct from old.order_number then
    raise exception 'order number is immutable' using errcode = 'check_violation';
  end if;
  if new.supplier_id is distinct from old.supplier_id then
    raise exception 'order supplier is fixed after creation' using errcode = 'check_violation';
  end if;
  if new.created_at is distinct from old.created_at or new.created_by is distinct from old.created_by
     or new.idempotency_key is distinct from old.idempotency_key then
    raise exception 'order creation metadata is immutable' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger orders_guard before update on public.orders for each row execute function private.orders_guard();
create trigger orders_touch before update on public.orders for each row execute function private.touch_business_row();

create table public.order_lines (
  id                    uuid primary key default gen_random_uuid(),
  workspace_id          uuid not null references public.workspaces (id) on delete cascade,
  order_id              uuid not null,
  product_id            uuid not null,
  product_name_snapshot text not null,     -- filled from the product by trigger; keeps history readable
  sku_snapshot          text not null,
  quantity              integer not null check (quantity > 0),
  unit_cost             public.unit_cost_amt not null,   -- snapshot; never follows catalogue price changes
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  row_version           bigint not null default 1,
  unique (workspace_id, id),
  unique (workspace_id, order_id, product_id),
  foreign key (workspace_id, order_id)   references public.orders (workspace_id, id),
  foreign key (workspace_id, product_id) references public.products (workspace_id, id)
);
create index order_lines_order_idx   on public.order_lines (workspace_id, order_id);
create index order_lines_product_idx on public.order_lines (workspace_id, product_id);

-- Snapshot name and SKU from the product at insert time (client-supplied values are ignored).
create function private.order_lines_snapshot() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_sku text;
begin
  select p.name, p.sku into v_name, v_sku
    from public.products p where p.id = new.product_id and p.workspace_id = new.workspace_id;
  if not found then
    raise exception 'product % not found in workspace', new.product_id using errcode = 'foreign_key_violation';
  end if;
  new.product_name_snapshot := v_name;
  new.sku_snapshot := v_sku;
  return new;
end $$;
create trigger order_lines_snapshot before insert on public.order_lines
  for each row execute function private.order_lines_snapshot();

-- Lines are locked once the order has an active (non-voided) payment; identity/snapshots never change.
create function private.order_lines_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  if tg_op = 'INSERT' then v_order := new.order_id; else v_order := old.order_id; end if;

  if exists (select 1 from public.payments p where p.order_id = v_order and p.voided_at is null) then
    raise exception 'order lines are locked: the order has an active payment' using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' then
    if (new.workspace_id, new.order_id, new.product_id, new.product_name_snapshot, new.sku_snapshot)
       is distinct from (old.workspace_id, old.order_id, old.product_id, old.product_name_snapshot, old.sku_snapshot) then
      raise exception 'order line identity and snapshots are immutable' using errcode = 'check_violation';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger order_lines_guard before insert or update or delete on public.order_lines
  for each row execute function private.order_lines_guard();
create trigger order_lines_touch before update on public.order_lines
  for each row execute function private.touch_business_row();

-- An order must have at least one line. Deferred so order + lines can be written in one transaction.
create function private.require_order_line() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_order uuid;
begin
  if tg_table_name = 'orders' then v_order := new.id; else v_order := old.order_id; end if;
  if exists (select 1 from public.orders o where o.id = v_order)
     and not exists (select 1 from public.order_lines l where l.order_id = v_order) then
    raise exception 'order % must have at least one line', v_order using errcode = 'check_violation';
  end if;
  return null;
end $$;
create constraint trigger orders_require_line after insert on public.orders
  deferrable initially deferred for each row execute function private.require_order_line();
create constraint trigger order_lines_require_line after delete on public.order_lines
  deferrable initially deferred for each row execute function private.require_order_line();

create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  workspace_id        uuid not null references public.workspaces (id) on delete cascade,
  order_id            uuid not null,
  type                public.payment_type not null,
  amount              public.money_amt not null check (amount > 0),
  payment_date        date not null,
  confirmation_number text,
  freight_method      public.freight_method,
  idempotency_key     text check (idempotency_key is null or btrim(idempotency_key) <> ''),
  created_by          uuid default auth.uid() references auth.users (id) on delete set null,
  created_at          timestamptz not null default now(),
  voided_at           timestamptz,
  voided_by           uuid references auth.users (id) on delete set null,
  void_reason         text,
  updated_at          timestamptz not null default now(),
  row_version         bigint not null default 1,
  unique (workspace_id, id),
  foreign key (workspace_id, order_id) references public.orders (workspace_id, id),
  -- Shipping payments require Express or Ocean Freight; other types must not carry one.
  constraint payments_shipping_method check ((type = 'shipping') = (freight_method is not null)),
  constraint payments_void_consistent check (
    (voided_at is null and voided_by is null and void_reason is null)
    or (voided_at is not null and void_reason is not null and btrim(void_reason) <> ''))
);
create unique index payments_idempotency_uidx on public.payments (workspace_id, idempotency_key)
  where idempotency_key is not null;
create index payments_order_idx on public.payments (workspace_id, order_id);

-- Payments are append-only except for voiding. Setting void_reason voids the payment; the server
-- stamps who/when so clients cannot spoof it.
create function private.payments_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'payments cannot be deleted; void them instead' using errcode = 'restrict_violation';
  end if;
  if (new.workspace_id, new.order_id, new.type, new.amount, new.payment_date, new.confirmation_number,
      new.freight_method, new.idempotency_key, new.created_by, new.created_at)
     is distinct from
     (old.workspace_id, old.order_id, old.type, old.amount, old.payment_date, old.confirmation_number,
      old.freight_method, old.idempotency_key, old.created_by, old.created_at) then
    raise exception 'payments are immutable; void and re-enter instead' using errcode = 'check_violation';
  end if;
  if old.voided_at is not null then
    raise exception 'payment is already voided' using errcode = 'check_violation';
  end if;
  if new.void_reason is not null then
    new.voided_at := now();
    new.voided_by := private.current_actor();
  end if;
  return new;
end $$;
create trigger payments_guard before update or delete on public.payments
  for each row execute function private.payments_guard();
create trigger payments_touch before update on public.payments
  for each row execute function private.touch_business_row();


-- ===== 20261203000500_files.sql =====
-- Milestone 1 / 05: private file metadata. Bytes live in the private 'workspace-files' bucket.
-- Convention: storage_path = '<workspace_id>/<file_id>/<sanitised name>'.

create table public.files (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  purpose       public.file_purpose not null,
  storage_path  text not null unique,
  original_name text not null check (btrim(original_name) <> ''),
  content_type  text not null check (btrim(content_type) <> ''),
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 26214400),   -- 25 MiB
  uploaded_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  product_id    uuid,
  supplier_id   uuid,
  order_id      uuid,
  unique (workspace_id, id),
  unique (workspace_id, id, product_id),    -- targets for primary image / contact photo FKs
  unique (workspace_id, id, supplier_id),
  constraint files_path_in_workspace check (storage_path like (workspace_id::text || '/%')),
  constraint files_single_parent check (num_nonnulls(product_id, supplier_id, order_id) = 1),
  constraint files_purpose_matches_parent check (
    (purpose in ('product_image', 'product_attachment') and product_id is not null)
    or (purpose = 'supplier_contact_photo' and supplier_id is not null)
    or (purpose = 'order_document' and order_id is not null)),
  foreign key (workspace_id, product_id)  references public.products  (workspace_id, id),
  foreign key (workspace_id, supplier_id) references public.suppliers (workspace_id, id),
  foreign key (workspace_id, order_id)    references public.orders    (workspace_id, id)
);
create index files_product_idx  on public.files (workspace_id, product_id)  where product_id  is not null;
create index files_supplier_idx on public.files (workspace_id, supplier_id) where supplier_id is not null;
create index files_order_idx    on public.files (workspace_id, order_id)    where order_id    is not null;

-- The primary image must be a file that belongs to THAT product; likewise the contact photo.
alter table public.products add constraint products_primary_image_fk
  foreign key (workspace_id, primary_image_file_id, id)
  references public.files (workspace_id, id, product_id)
  on delete set null (primary_image_file_id);

alter table public.suppliers add constraint suppliers_contact_photo_fk
  foreign key (workspace_id, contact_photo_file_id, id)
  references public.files (workspace_id, id, supplier_id)
  on delete set null (contact_photo_file_id);


-- ===== 20261203000600_audit.sql =====
-- Milestone 1 / 06: append-only audit trail written by triggers (not by clients).

create table public.audit_events (
  id              uuid primary key default gen_random_uuid(),
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  actor_id        uuid,                                  -- no FK: history outlives user deletion
  occurred_at     timestamptz not null default now(),    -- timestamptz is stored as UTC
  table_name      text not null,
  record_id       uuid not null,
  action          text not null,
  previous_values jsonb,
  new_values      jsonb,
  unique (workspace_id, id)
);
create index audit_events_record_idx on public.audit_events (workspace_id, table_name, record_id, occurred_at);
create index audit_events_time_idx   on public.audit_events (workspace_id, occurred_at desc);

create function private.audit_events_append_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
    return old;   -- whole workspace is being deleted
  end if;
  raise exception 'audit events are append-only' using errcode = 'restrict_violation';
end $$;
create trigger audit_events_append_only before update or delete on public.audit_events
  for each row execute function private.audit_events_append_only();

create function private.log_audit(p_ws uuid, p_table text, p_record uuid, p_action text, p_prev jsonb, p_new jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_events (workspace_id, actor_id, table_name, record_id, action, previous_values, new_values)
  values (p_ws, private.current_actor(), p_table, p_record, p_action, p_prev, p_new);
$$;

-- Payment voids.
create function private.audit_payment_void() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.voided_at is null and new.voided_at is not null then
    perform private.log_audit(new.workspace_id, 'payments', new.id, 'payment_void',
      jsonb_build_object('order_id', old.order_id, 'type', old.type, 'amount', old.amount,
                         'payment_date', old.payment_date, 'confirmation_number', old.confirmation_number),
      jsonb_build_object('voided_at', new.voided_at, 'void_reason', new.void_reason));
  end if;
  return null;
end $$;
create trigger payments_audit after update on public.payments
  for each row execute function private.audit_payment_void();

-- Supplier price (catalogue cost) updates.
create function private.audit_supplier_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.current_unit_cost is distinct from old.current_unit_cost then
    perform private.log_audit(new.workspace_id, 'supplier_products', new.id, 'supplier_cost_update',
      jsonb_build_object('supplier_id', old.supplier_id, 'product_id', old.product_id, 'current_unit_cost', old.current_unit_cost),
      jsonb_build_object('current_unit_cost', new.current_unit_cost));
  end if;
  return null;
end $$;
create trigger supplier_products_audit after update on public.supplier_products
  for each row execute function private.audit_supplier_cost();

-- Freight adjustments (quoted charge or method).
create function private.audit_freight() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.quoted_shipping_charge is distinct from old.quoted_shipping_charge
     or new.freight_method is distinct from old.freight_method then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'freight_adjustment',
      jsonb_build_object('quoted_shipping_charge', old.quoted_shipping_charge, 'freight_method', old.freight_method),
      jsonb_build_object('quoted_shipping_charge', new.quoted_shipping_charge, 'freight_method', new.freight_method));
  end if;
  return null;
end $$;
create trigger orders_audit after update on public.orders
  for each row execute function private.audit_freight();

-- Order line price/quantity changes on an order that already existed before this transaction.
-- ("Submitted" is undefined in the spec because there is no draft status; see change log.)
create function private.audit_order_lines() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_order uuid; v_ws uuid;
begin
  if tg_op = 'DELETE' then v_order := old.order_id; v_ws := old.workspace_id;
  else v_order := new.order_id; v_ws := new.workspace_id; end if;

  if not exists (select 1 from public.orders o where o.id = v_order and o.created_at < now()) then
    return null;   -- order is being created in this very transaction
  end if;

  if tg_op = 'INSERT' then
    perform private.log_audit(v_ws, 'order_lines', new.id, 'order_line_added', null,
      jsonb_build_object('order_id', new.order_id, 'product_id', new.product_id, 'sku', new.sku_snapshot,
                         'quantity', new.quantity, 'unit_cost', new.unit_cost));
  elsif tg_op = 'UPDATE' then
    if new.quantity is distinct from old.quantity or new.unit_cost is distinct from old.unit_cost then
      perform private.log_audit(v_ws, 'order_lines', new.id, 'order_line_changed',
        jsonb_build_object('quantity', old.quantity, 'unit_cost', old.unit_cost),
        jsonb_build_object('quantity', new.quantity, 'unit_cost', new.unit_cost));
    end if;
  else
    perform private.log_audit(v_ws, 'order_lines', old.id, 'order_line_removed',
      jsonb_build_object('order_id', old.order_id, 'product_id', old.product_id, 'sku', old.sku_snapshot,
                         'quantity', old.quantity, 'unit_cost', old.unit_cost), null);
  end if;
  return null;
end $$;
create trigger order_lines_audit after insert or update or delete on public.order_lines
  for each row execute function private.audit_order_lines();


-- ===== 20261203000700_rls.sql =====
-- Milestone 1 / 07: row level security. GENERATED PATTERN: every business table is readable and writable
-- only by members of the row's workspace; writes also re-check the workspace (WITH CHECK).
-- Privileges are granted explicitly and minimally; anon gets nothing.

alter table public.workspaces        enable row level security;
alter table public.workspace_members enable row level security;
alter table public.order_counters    enable row level security;   -- no policies: server triggers only
alter table public.suppliers enable row level security;
alter table public.brands enable row level security;
alter table public.systems enable row level security;
alter table public.products enable row level security;
alter table public.supplier_products enable row level security;
alter table public.orders enable row level security;
alter table public.order_lines enable row level security;
alter table public.payments enable row level security;
alter table public.files enable row level security;
alter table public.audit_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
grant all on all tables in schema public to service_role;

-- workspaces: members read; owners may rename / change time zone (currency is locked by trigger).
grant select on public.workspaces to authenticated;
grant update (name, timezone) on public.workspaces to authenticated;
create policy workspaces_select on public.workspaces for select to authenticated
  using (id in (select private.member_workspace_ids()));
create policy workspaces_update on public.workspaces for update to authenticated
  using (id in (select private.owner_workspace_ids()))
  with check (id in (select private.owner_workspace_ids()));

-- workspace_members: members see the roster; only owners manage it. Creating a workspace is service-role only.
grant select, insert, delete on public.workspace_members to authenticated;
grant update (role) on public.workspace_members to authenticated;
create policy workspace_members_select on public.workspace_members for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy workspace_members_insert on public.workspace_members for insert to authenticated
  with check (workspace_id in (select private.owner_workspace_ids()));
create policy workspace_members_update on public.workspace_members for update to authenticated
  using (workspace_id in (select private.owner_workspace_ids()))
  with check (workspace_id in (select private.owner_workspace_ids()));
create policy workspace_members_delete on public.workspace_members for delete to authenticated
  using (workspace_id in (select private.owner_workspace_ids()));

-- suppliers
grant select, insert, update on public.suppliers to authenticated;
create policy suppliers_select on public.suppliers for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy suppliers_update on public.suppliers for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- brands
grant select, insert, update, delete on public.brands to authenticated;
create policy brands_select on public.brands for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy brands_insert on public.brands for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy brands_update on public.brands for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy brands_delete on public.brands for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- systems
grant select, insert, update, delete on public.systems to authenticated;
create policy systems_select on public.systems for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy systems_insert on public.systems for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy systems_update on public.systems for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy systems_delete on public.systems for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- products
grant select, insert, update, delete on public.products to authenticated;
create policy products_select on public.products for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy products_insert on public.products for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy products_update on public.products for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy products_delete on public.products for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- supplier_products
grant select, insert, update on public.supplier_products to authenticated;
create policy supplier_products_select on public.supplier_products for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy supplier_products_insert on public.supplier_products for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy supplier_products_update on public.supplier_products for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- orders
grant select, insert, update on public.orders to authenticated;
create policy orders_select on public.orders for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy orders_insert on public.orders for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids())
    and created_by = (select auth.uid()));
create policy orders_update on public.orders for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- order_lines
grant select, insert, update, delete on public.order_lines to authenticated;
create policy order_lines_select on public.order_lines for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy order_lines_insert on public.order_lines for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy order_lines_update on public.order_lines for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy order_lines_delete on public.order_lines for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- payments
grant select, insert, update on public.payments to authenticated;
create policy payments_select on public.payments for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy payments_insert on public.payments for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids())
    and created_by = (select auth.uid()));
create policy payments_update on public.payments for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- files
grant select, insert on public.files to authenticated;
create policy files_select on public.files for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy files_insert on public.files for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids())
    and uploaded_by = (select auth.uid()));

-- audit_events
grant select on public.audit_events to authenticated;
create policy audit_events_select on public.audit_events for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- Sanity: the helper functions used by policies must be callable by signed-in users.


-- ===== 20261203000800_storage.sql =====
-- Milestone 1 / 08: private storage bucket and read policy.
-- Clients get NO direct write access to storage.objects. The API authorises the parent record, inserts the
-- public.files row, then issues a short-lived signed upload URL with the service role.
-- Reads: a signed-in member may read an object only if a public.files row for it exists in a workspace
-- they belong to. Bare objects without a files row (orphans) are invisible to every client.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workspace-files', 'workspace-files', false, 26214400, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf',
  'text/csv', 'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "workspace members read their files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workspace-files'
    and exists (
      select 1 from public.files f
       where f.storage_path = name
         and f.workspace_id in (select private.member_workspace_ids())
    )
  );


-- ===== 20261203000900_provisioning.sql =====
-- Milestone 1 / 09: workspace provisioning (service role / SQL editor only) and default lookup values.

create function private.seed_default_lookups(p_workspace uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with b as (
    insert into public.brands (workspace_id, name)
    values (p_workspace, 'Nintendo'), (p_workspace, 'Sega'), (p_workspace, 'Sony')
    returning id, name
  )
  insert into public.systems (workspace_id, brand_id, name)
  select p_workspace, b.id, s.system_name
    from b
    join (values
      ('Nintendo', 'NES'), ('Nintendo', 'Super Nintendo'), ('Nintendo', 'Nintendo 64'),
      ('Nintendo', 'GameCube'), ('Nintendo', 'Game Boy'),
      ('Sega', 'Master System'), ('Sega', 'Genesis / Mega Drive'), ('Sega', 'Saturn'), ('Sega', 'Dreamcast'),
      ('Sony', 'PlayStation'), ('Sony', 'PlayStation 2'), ('Sony', 'PSP')
    ) as s(brand_name, system_name) on s.brand_name = b.name;
end $$;

-- Creates a workspace, makes p_owner its Owner, and seeds editable example brands/systems.
create function private.provision_workspace(
  p_owner uuid, p_name text, p_currency text default 'USD', p_timezone text default 'UTC',
  p_workspace_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  insert into public.workspaces (id, name, currency, timezone, created_by)
  values (coalesce(p_workspace_id, gen_random_uuid()), p_name, p_currency, p_timezone, p_owner)
  returning id into v_ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, p_owner, 'owner');
  perform private.seed_default_lookups(v_ws);
  return v_ws;
end $$;

revoke all on function private.seed_default_lookups(uuid), private.provision_workspace(uuid, text, text, text, uuid) from public;
grant execute on function private.provision_workspace(uuid, text, text, text, uuid) to service_role;


-- ===== 20261204000100_freight_charges_cycle_time.sql =====
-- Change 2026-12-03 (evening): several freight charges per order, and order cycle time.
-- See docs/Phase-1-Requirements.md, decisions 13-15.

-- ---------------------------------------------------------------- freight charges
create table public.order_freight_charges (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  order_id     uuid not null,
  method       public.freight_method,          -- optional: Express or Ocean Freight
  amount       public.money_amt not null,      -- 0 is allowed: an explicit "no freight charge"
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  row_version  bigint not null default 1,
  unique (workspace_id, id),
  foreign key (workspace_id, order_id) references public.orders (workspace_id, id)
);
create index order_freight_charges_order_idx on public.order_freight_charges (workspace_id, order_id);
create trigger order_freight_charges_touch before update on public.order_freight_charges
  for each row execute function private.touch_business_row();

-- Keep what was already entered: one charge per order that had a quoted amount.
insert into public.order_freight_charges (workspace_id, order_id, method, amount, created_by)
select workspace_id, id, freight_method, quoted_shipping_charge, created_by
  from public.orders
 where quoted_shipping_charge is not null;

drop trigger orders_audit on public.orders;
drop function private.audit_freight();
alter table public.orders drop column quoted_shipping_charge;
alter table public.orders drop column freight_method;

-- Audit trail, recorded against the order whose total changes.
create function private.audit_freight_charges() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.log_audit(new.workspace_id, 'orders', new.order_id, 'freight_charge_added', null,
      jsonb_build_object('method', new.method, 'amount', new.amount));
  elsif tg_op = 'UPDATE' then
    if new.amount is distinct from old.amount or new.method is distinct from old.method then
      perform private.log_audit(new.workspace_id, 'orders', new.order_id, 'freight_adjustment',
        jsonb_build_object('method', old.method, 'amount', old.amount),
        jsonb_build_object('method', new.method, 'amount', new.amount));
    end if;
  else
    -- Skip when the whole workspace is being deleted (cascade): the audit row would have no parent.
    if exists (select 1 from public.workspaces w where w.id = old.workspace_id) then
      perform private.log_audit(old.workspace_id, 'orders', old.order_id, 'freight_charge_removed',
        jsonb_build_object('method', old.method, 'amount', old.amount), null);
    end if;
  end if;
  return null;
end $$;
create trigger order_freight_charges_audit after insert or update or delete on public.order_freight_charges
  for each row execute function private.audit_freight_charges();

-- Row level security: same pattern as every other business table.
alter table public.order_freight_charges enable row level security;
grant select, insert, update, delete on public.order_freight_charges to authenticated;
grant all on public.order_freight_charges to service_role;
create policy order_freight_charges_select on public.order_freight_charges for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy order_freight_charges_insert on public.order_freight_charges for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()) and created_by = (select auth.uid()));
create policy order_freight_charges_update on public.order_freight_charges for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy order_freight_charges_delete on public.order_freight_charges for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- ---------------------------------------------------------------- cycle time
alter table public.orders add column delivered_on date;

-- Set by the system when status becomes Delivered (date in the workspace time zone); cleared when it leaves Delivered.
-- Named so it fires after orders_assign_number and before orders_guard / orders_touch.
create function private.orders_delivered_on() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text;
begin
  if new.status = 'delivered' then
    if tg_op = 'INSERT' or old.status is distinct from 'delivered' then
      select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
      new.delivered_on := (now() at time zone coalesce(tz, 'UTC'))::date;
    else
      new.delivered_on := old.delivered_on;      -- clients cannot edit it
    end if;
  else
    new.delivered_on := null;
  end if;
  return new;
end $$;
create trigger orders_delivered_on before insert or update on public.orders
  for each row execute function private.orders_delivered_on();

-- Days from order date to delivery; NULL until the order is delivered.
alter table public.orders add column cycle_time_days integer generated always as (delivered_on - order_date) stored;


-- ===== 20261208000100_use_for_margin.sql =====
-- "Use for margin" flag on supplier prices (requirements decision 17).
-- The flag records which supplier price a product's margin should use when no qualifying order exists.
-- Once a non-canceled order exists, margin uses that order's snapshot unit cost, a rule applied when reading
-- (the app or a later view), so the stored flag is not rewritten by order activity.

alter table public.supplier_products
  add column use_for_margin boolean not null default false;

-- Never flagged once archived. At most one active flagged price per product.
alter table public.supplier_products
  add constraint supplier_products_margin_flag_active check (not (use_for_margin and archived_at is not null));

create unique index supplier_products_one_margin_flag_idx
  on public.supplier_products (workspace_id, product_id)
  where use_for_margin and archived_at is null;

-- Keeps the flag consistent without client cooperation:
--  * a product's first active price is flagged by default
--  * flagging a price clears the flag on the product's other prices (one atomic swap)
--  * archiving a price clears its flag
-- Security definer so the swap can touch sibling rows; it only ever touches the same workspace and product.
create function private.supplier_products_margin_flag() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.archived_at is not null then
    new.use_for_margin := false;
    return new;
  end if;
  if tg_op = 'INSERT' and not new.use_for_margin then
    if not exists (select 1 from public.supplier_products sp
                   where sp.workspace_id = new.workspace_id and sp.product_id = new.product_id and sp.archived_at is null) then
      new.use_for_margin := true;
    end if;
  end if;
  if new.use_for_margin then
    update public.supplier_products sp set use_for_margin = false
     where sp.workspace_id = new.workspace_id and sp.product_id = new.product_id
       and sp.id is distinct from new.id and sp.use_for_margin;
  end if;
  return new;
end $$;

create trigger supplier_products_margin_flag
  before insert or update on public.supplier_products
  for each row execute function private.supplier_products_margin_flag();

-- Audit flag changes next to cost updates.
create or replace function private.audit_supplier_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.current_unit_cost is distinct from old.current_unit_cost then
    perform private.log_audit(new.workspace_id, 'supplier_products', new.id, 'supplier_cost_update',
      jsonb_build_object('supplier_id', old.supplier_id, 'product_id', old.product_id, 'current_unit_cost', old.current_unit_cost),
      jsonb_build_object('current_unit_cost', new.current_unit_cost));
  end if;
  if new.use_for_margin is distinct from old.use_for_margin then
    perform private.log_audit(new.workspace_id, 'supplier_products', new.id, 'margin_flag_change',
      jsonb_build_object('supplier_id', old.supplier_id, 'product_id', old.product_id, 'use_for_margin', old.use_for_margin),
      jsonb_build_object('use_for_margin', new.use_for_margin));
  end if;
  return null;
end $$;


-- ===== 20261209000100_production_days.sql =====
-- Production days and the Finances forecast (requirements decisions 22-27).
-- production_days: required whole business days from the order date to the estimated ready date.
-- production_ends_on: derived estimated ready date; any unpaid product balance is projected due that day.

-- Business-day arithmetic. Weekends are skipped; holidays are not modeled. Day 1 is the first business day
-- after the start date. Pure date math, so it is safe to expose and to use in a generated column.
create function public.add_business_days(p_start date, p_days integer) returns date
language plpgsql immutable set search_path = '' as $$
declare r date := p_start; i integer := 0;
begin
  if p_start is null or p_days is null then return null; end if;
  if p_days < 0 then raise exception 'p_days must not be negative' using errcode = '22023'; end if;
  while i < p_days loop
    r := r + 1;
    if extract(isodow from r) < 6 then i := i + 1; end if;
  end loop;
  return r;
end $$;
revoke all on function public.add_business_days(date, integer) from public;
grant execute on function public.add_business_days(date, integer) to authenticated, service_role;

-- Existing orders have no recorded value. They are backfilled with 30 so the column can be required; review them.
alter table public.orders add column production_days integer;
update public.orders set production_days = 30 where production_days is null;
alter table public.orders alter column production_days set not null;
alter table public.orders add constraint orders_production_days_range check (production_days between 1 and 365);

alter table public.orders add column production_ends_on date
  generated always as (public.add_business_days(order_date, production_days)) stored;

create index orders_production_ends_idx on public.orders (workspace_id, production_ends_on)
  where status in ('pending', 'in_production', 'shipped', 'delivered');

-- Audit production-day changes (they move the projected due date).
create function private.audit_production_days() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.production_days is distinct from old.production_days then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'production_days_change',
      jsonb_build_object('production_days', old.production_days), jsonb_build_object('production_days', new.production_days));
  end if;
  return null;
end $$;
create trigger orders_audit_production_days after update of production_days on public.orders
  for each row execute function private.audit_production_days();

-- Projection of unpaid product balances, one row per order. RLS applies through security_invoker.
-- balance_due = product subtotal minus active deposit and balance payments (freight and shipping payments excluded).
-- Canceled orders and fully paid orders are omitted.
create view public.projected_payments with (security_invoker = true) as
select o.workspace_id, o.id as order_id, o.order_number, o.supplier_id, o.status, o.order_date, o.production_days,
       o.production_ends_on as due_on, t.product_subtotal,
       t.product_paid, greatest(t.product_subtotal - t.product_paid, 0)::numeric(14,2) as balance_due
from public.orders o
cross join lateral (
  select coalesce((select sum(round(l.quantity * l.unit_cost, 2)) from public.order_lines l where l.order_id = o.id and l.workspace_id = o.workspace_id), 0)::numeric(14,2) as product_subtotal,
         coalesce((select sum(p.amount) from public.payments p
                   where p.order_id = o.id and p.workspace_id = o.workspace_id and p.voided_at is null and p.type <> 'shipping'), 0)::numeric(14,2) as product_paid
) t
where o.status <> 'canceled' and t.product_subtotal - t.product_paid > 0;
grant select on public.projected_payments to authenticated;


-- ===== 20261210000100_tracking_url.sql =====
-- Carrier tracking link per order. Web links only, so the Track button can never open a script or file URL.
alter table public.orders add column tracking_url text;
alter table public.orders add constraint orders_tracking_url_web check (
  tracking_url is null or (length(tracking_url) <= 2048 and tracking_url ~* '^https?://[^[:space:]]+$')
);

-- Audit changes (set, replaced, removed).
create function private.audit_tracking_url() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.tracking_url is distinct from old.tracking_url then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'tracking_url_change',
      jsonb_build_object('tracking_url', old.tracking_url), jsonb_build_object('tracking_url', new.tracking_url));
  end if;
  return null;
end $$;
create trigger orders_audit_tracking_url after update of tracking_url on public.orders
  for each row execute function private.audit_tracking_url();


-- ===== 20261211000100_inventory.sql =====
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


-- ===== 20261211000200_create_workspace.sql =====
-- Self-service workspace creation for a signed-in user (used by the app's first-run screen).
-- Workspace rows still cannot be inserted directly by clients; this function is the one sanctioned path.
-- It makes the caller the Owner and seeds the default brands and systems.

create function public.create_workspace(p_name text, p_currency text default 'USD', p_timezone text default 'UTC')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if v_name = '' or char_length(v_name) > 80 then
    raise exception 'workspace name must be 1 to 80 characters' using errcode = 'check_violation';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'currency must be a 3-letter code such as USD' using errcode = 'check_violation';
  end if;
  if p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone) then
    raise exception 'unknown time zone' using errcode = 'check_violation';
  end if;
  -- Guard against runaway creation: at most 5 workspaces created by one person.
  if (select count(*) from public.workspaces w where w.created_by = auth.uid()) >= 5 then
    raise exception 'workspace limit reached' using errcode = 'check_violation';
  end if;
  return private.provision_workspace(auth.uid(), v_name, p_currency, p_timezone);
end $$;

revoke all on function public.create_workspace(text, text, text) from public, anon;
grant execute on function public.create_workspace(text, text, text) to authenticated, service_role;


-- ===== 20261211000300_create_order.sql =====
-- Create a purchase order together with its lines and freight charges in one step.
-- The database requires every order to have at least one line (checked when the transaction commits), so the
-- app cannot save an order and its lines in separate requests. This function runs as the caller (SECURITY
-- INVOKER), so row level security and every existing rule still apply; it only bundles the writes.
--   p_lines   = [{"product_id": "<uuid>", "quantity": 300, "unit_cost": 8.4}, ...]
--   p_freight = [{"method": "express" | "ocean_freight" | null, "amount": 120.00}, ...]   (optional)
-- Sending the same p_idempotency_key again returns the order created the first time (safe double-submit).

create function public.create_order(
  p_supplier_id uuid, p_order_date date, p_production_days integer, p_lines jsonb,
  p_freight jsonb default '[]'::jsonb, p_supplier_invoice_number text default null, p_idempotency_key text default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_ws uuid; v_order uuid; v_item jsonb; v_prod uuid; v_qty integer; v_cost numeric; v_amt numeric; v_method text;
  v_seen uuid[] := '{}'; v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  -- Row level security limits this to suppliers in the caller's workspaces.
  select s.workspace_id into v_ws from public.suppliers s where s.id = p_supplier_id and s.archived_at is null;
  if not found then
    raise exception 'supplier not found' using errcode = 'P0002';
  end if;
  if v_key is not null then
    select o.id into v_order from public.orders o where o.workspace_id = v_ws and o.idempotency_key = v_key;
    if found then return v_order; end if;
  end if;
  if p_order_date is null then
    raise exception 'order date is required' using errcode = 'check_violation';
  end if;
  if p_production_days is null or p_production_days not between 1 and 365 then
    raise exception 'production days must be from 1 to 365' using errcode = 'check_violation';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'add at least one product to the order' using errcode = 'check_violation';
  end if;
  if p_freight is not null and jsonb_typeof(p_freight) <> 'array' then
    raise exception 'freight must be a list' using errcode = 'check_violation';
  end if;

  insert into public.orders (workspace_id, order_date, supplier_id, production_days, supplier_invoice_number, idempotency_key)
    values (v_ws, p_order_date, p_supplier_id, p_production_days, nullif(btrim(coalesce(p_supplier_invoice_number, '')), ''), v_key)
    returning id into v_order;

  for v_item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,7}$'
       or coalesce(v_item->>'unit_cost', '') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' then
      raise exception 'each line needs a product, a whole-number quantity and a unit cost (up to 4 decimals)' using errcode = 'check_violation';
    end if;
    v_prod := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    v_cost := (v_item->>'unit_cost')::numeric;
    if v_qty < 1 then
      raise exception 'quantity must be at least 1' using errcode = 'check_violation';
    end if;
    if v_prod = any (v_seen) then
      raise exception 'a product can appear only once per order' using errcode = 'check_violation';
    end if;
    v_seen := v_seen || v_prod;
    insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (v_ws, v_order, v_prod, v_qty, v_cost);
  end loop;

  for v_item in select value from jsonb_array_elements(coalesce(p_freight, '[]'::jsonb)) loop
    v_method := v_item->>'method';
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'amount', '') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
       or (v_method is not null and v_method not in ('express', 'ocean_freight')) then
      raise exception 'each freight charge needs an amount (up to 2 decimals) and an optional method of express or ocean_freight' using errcode = 'check_violation';
    end if;
    v_amt := (v_item->>'amount')::numeric;
    insert into public.order_freight_charges (workspace_id, order_id, method, amount)
      values (v_ws, v_order, v_method::public.freight_method, v_amt);
  end loop;
  return v_order;
end $$;

revoke all on function public.create_order(uuid, date, integer, jsonb, jsonb, text, text) from public, anon;
grant execute on function public.create_order(uuid, date, integer, jsonb, jsonb, text, text) to authenticated, service_role;


-- ===== 20261211000400_margin_flagged_at.sql =====
-- When a person explicitly ticks "Use for margin" on a supplier price, remember when.
-- Margin normally follows the latest non-canceled order's cost (decision 17). A tick made after that order,
-- on a different supplier's price, is the person's own choice and applies until the next order is placed.
-- Default flags (first price on a product) do not set this, so they never override an order.
alter table public.supplier_products
  add column margin_flagged_at timestamptz;

create function private.supplier_products_margin_flagged_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.use_for_margin and not old.use_for_margin then
    new.margin_flagged_at := now();
  elsif not new.use_for_margin then
    new.margin_flagged_at := null;
  end if;
  return new;
end $$;

create trigger supplier_products_margin_flagged_at
  before update on public.supplier_products
  for each row execute function private.supplier_products_margin_flagged_at();

-- ===== 20261212000100_storage_upload.sql =====
-- Storage part 1 (decision 67): signed-in members may upload into their own workspace's folder of the private
-- 'workspace-files' bucket, straight from the browser, without any service-role key anywhere.
--
-- Object names are '<workspace_id>/<file_id>/<name>'. The first folder must be a workspace the person belongs to.
-- An uploaded object stays invisible (see the read policy) until a public.files row registers it, and the files
-- insert policy (workspace member, uploaded_by = the caller) plus the parent foreign keys decide that.
-- Bucket limits (25 MB, allowed types) are enforced by Storage itself. Updating or deleting objects stays closed.

create policy "members upload into their workspace folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'workspace-files'
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid in (select private.member_workspace_ids())
      else false
    end
  );

-- ===== 20261212000200_order_documents.sql =====
-- Storage part 2 (decision 68): order documents get a type label, and a document can be removed from an order.
--
-- document_type: only for order documents; null means "unlabelled" (older rows).
-- removed_at: a soft remove. The stored file is kept (nothing is ever deleted by a client); the app simply stops listing it.
-- Members may set removed_at (and nothing else) on files in their own workspace.

alter table public.files
  add column document_type text,
  add column removed_at timestamptz;

alter table public.files
  add constraint files_document_type_valid check (
    document_type is null
    or (purpose = 'order_document' and document_type in ('invoice', 'packing_list', 'bill_of_lading', 'receipt', 'other')));

grant update (removed_at) on public.files to authenticated;
create policy files_remove on public.files for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- ===== 20261212000300_carton_photo_capture.sql =====
-- Storage part 3 (decision 69): carton photos, from the desktop or from a phone that scans a QR code.
--
-- A phone does not sign in. The desktop makes a CAPTURE LINK for one product line of one receipt; the QR code carries
-- the link's id (a random uuid, the secret). A link is valid for two hours, can be ended early, and lets whoever holds it
-- do exactly two things and nothing else: upload photos into that line's folder, and register them as that line's photos.
-- It cannot read anything except the product name, receipt number and photo count shown on the phone's page.
-- Anonymous people have no table access at all; everything goes through the functions below.

-- ------------------------------------------------------------------ capture links (no client access)
create table public.capture_links (
  id              uuid primary key default gen_random_uuid(),      -- the secret carried by the QR code
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  receipt_id      uuid not null,
  receipt_line_id uuid not null,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '2 hours',
  revoked_at      timestamptz,
  foreign key (workspace_id, receipt_id)      references public.inventory_receipts (workspace_id, id),
  foreign key (workspace_id, receipt_line_id) references public.inventory_receipt_lines (workspace_id, id)
);
create index capture_links_line_idx on public.capture_links (workspace_id, receipt_line_id);
alter table public.capture_links enable row level security;          -- no policies: functions only
grant all on public.capture_links to service_role;
revoke all on public.capture_links from anon, authenticated;

-- ------------------------------------------------------------------ the one rule that decides whether a path may be written
-- Photo paths are '<workspace>/receipts/<receipt>/<link or nothing>/<photo>.<ext>'.
-- For an anonymous upload the path must be '<workspace>/receipts/<receipt>/<link>/<uuid>.<ext>' and the link must be live.
create function private.capture_check(p_name text, p_max_objects integer) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[]; v_link uuid;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  v_parts := string_to_array(coalesce(p_name, ''), '/');
  if array_length(v_parts, 1) is distinct from 5
     or v_parts[2] <> 'receipts'
     or v_parts[1] !~ v_uuid or v_parts[3] !~ v_uuid or v_parts[4] !~ v_uuid
     or v_parts[5] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic)$' then
    return null;
  end if;
  v_link := v_parts[4]::uuid;
  if not exists (
    select 1 from public.capture_links c
     where c.id = v_link and c.workspace_id = v_parts[1]::uuid and c.receipt_id = v_parts[3]::uuid
       and c.revoked_at is null and c.expires_at > now()) then
    return null;
  end if;
  -- A stolen link cannot be used to fill the storage: at most p_max_objects files per link.
  if (select count(*) from storage.objects o
       where o.bucket_id = 'workspace-files'
         and o.name like v_parts[1] || '/receipts/' || v_parts[3] || '/' || v_parts[4] || '/%') >= p_max_objects then
    return null;
  end if;
  return v_link;
end $$;

create function public.capture_path_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.capture_check(p_name, 60) is not null;
$$;

-- Anonymous upload policy: only into a live capture link's folder, only in the private bucket.
create policy "capture links upload carton photos" on storage.objects
  for insert to anon
  with check (bucket_id = 'workspace-files' and public.capture_path_ok(name));

-- ------------------------------------------------------------------ desktop: start and end a capture link
create function public.create_capture_link(p_line_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_receipt uuid; v_id uuid; v_exp timestamptz;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id, l.receipt_id into v_ws, v_receipt from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  -- One live link per line: a new QR code replaces the old one.
  update public.capture_links set revoked_at = now()
   where receipt_line_id = p_line_id and revoked_at is null;
  insert into public.capture_links (workspace_id, receipt_id, receipt_line_id)
    values (v_ws, v_receipt, p_line_id) returning id, expires_at into v_id, v_exp;
  return jsonb_build_object('link', v_id, 'expires_at', v_exp);
end $$;

create function public.end_capture_links(p_line_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id into v_ws from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  update public.capture_links set revoked_at = now() where receipt_line_id = p_line_id and revoked_at is null;
end $$;

-- ------------------------------------------------------------------ desktop: register a photo the member uploaded
create function public.add_receipt_photo(p_line_id uuid, p_path text, p_content_type text, p_size bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_receipt uuid; v_parts text[];
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id, l.receipt_id into v_ws, v_receipt from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  v_parts := string_to_array(coalesce(p_path, ''), '/');
  if array_length(v_parts, 1) is distinct from 4 or v_parts[1] <> v_ws::text or v_parts[2] <> 'receipts' or v_parts[3] <> v_receipt::text
     or v_parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic)$' then
    raise exception 'that photo path is not allowed' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'workspace-files' and o.name = p_path) then
    raise exception 'the photo was not uploaded' using errcode = 'check_violation';
  end if;
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes, created_by)
    values (v_ws, p_line_id, p_path, p_content_type, p_size, auth.uid());
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = p_line_id);
end $$;

-- ------------------------------------------------------------------ phone: what the page shows, and registering a photo
create function public.capture_info(p_link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'workspace_id', c.workspace_id, 'receipt_id', c.receipt_id,
           'product_name', p.name, 'sku', p.sku, 'receipt_number', r.receipt_number, 'cartons', l.cartons,
           'photos', (select count(*)::integer from public.inventory_receipt_photos ph where ph.workspace_id = l.workspace_id and ph.receipt_line_id = l.id),
           'expires_at', c.expires_at)
    from public.capture_links c
    join public.inventory_receipt_lines l on l.workspace_id = c.workspace_id and l.id = c.receipt_line_id
    join public.inventory_receipts r on r.workspace_id = c.workspace_id and r.id = c.receipt_id
    join public.products p on p.workspace_id = l.workspace_id and p.id = l.product_id
   where c.id = p_link and c.revoked_at is null and c.expires_at > now();
$$;

create function public.capture_add_photo(p_link uuid, p_path text, p_content_type text, p_size bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_line uuid;
begin
  -- 61: the file being registered is already counted among the link's objects.
  if p_link is null or private.capture_check(p_path, 61) is distinct from p_link then
    raise exception 'this capture link is not valid any more' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'workspace-files' and o.name = p_path) then
    raise exception 'the photo was not uploaded' using errcode = 'check_violation';
  end if;
  select c.workspace_id, c.receipt_line_id into v_ws, v_line from public.capture_links c where c.id = p_link;
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes, created_by)
    values (v_ws, v_line, p_path, p_content_type, p_size, null);
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line);
end $$;

-- ------------------------------------------------------------------ who may call what
revoke all on function private.capture_check(text, integer) from public, anon, authenticated;
revoke all on function public.capture_path_ok(text), public.capture_info(uuid),
                       public.capture_add_photo(uuid, text, text, bigint),
                       public.create_capture_link(uuid), public.end_capture_links(uuid),
                       public.add_receipt_photo(uuid, text, text, bigint) from public, anon;
grant execute on function public.capture_path_ok(text), public.capture_info(uuid),
                          public.capture_add_photo(uuid, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.create_capture_link(uuid), public.end_capture_links(uuid),
                          public.add_receipt_photo(uuid, text, text, bigint) to authenticated, service_role;

-- ===== 20261212000400_remove_receipt_photo.sql =====
-- Storage part 6 (decision 73): a carton photo can be removed from a receipt.
--
-- A soft remove, like order documents: removed_at is set, the stored file is kept, and every count (the photo limit,
-- "photos missing", the phone page) ignores removed photos. Done through one member-only function that also writes an
-- audit record; clients still have no write access to the photo table.

alter table public.inventory_receipt_photos add column removed_at timestamptz;

-- The per-line limit of 40 counts only photos that are still on the receipt.
create or replace function private.receipt_photo_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.inventory_receipt_photos p
       where p.workspace_id = new.workspace_id and p.receipt_line_id = new.receipt_line_id and p.removed_at is null) >= 40 then
    raise exception 'at most 40 photos per product on a receipt' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- "Photos missing" counts only photos that are still on the receipt.
create or replace view public.inventory_receipt_summaries with (security_invoker = true) as
select r.workspace_id, r.id as receipt_id, r.receipt_number, r.order_id, r.received_by, r.created_at,
       t.product_count, t.total_cartons, t.photos_missing
from public.inventory_receipts r
cross join lateral (
  select count(*)::integer as product_count,
         coalesce(sum(l.cartons), 0)::integer as total_cartons,
         coalesce(sum(greatest(l.cartons - ph.n, 0)), 0)::integer as photos_missing
    from public.inventory_receipt_lines l
    cross join lateral (select count(*)::integer as n from public.inventory_receipt_photos p
                         where p.workspace_id = l.workspace_id and p.receipt_line_id = l.id and p.removed_at is null) ph
   where l.workspace_id = r.workspace_id and l.receipt_id = r.id) t;

create or replace function public.capture_info(p_link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'workspace_id', c.workspace_id, 'receipt_id', c.receipt_id,
           'product_name', p.name, 'sku', p.sku, 'receipt_number', r.receipt_number, 'cartons', l.cartons,
           'photos', (select count(*)::integer from public.inventory_receipt_photos ph where ph.workspace_id = l.workspace_id and ph.receipt_line_id = l.id and ph.removed_at is null),
           'expires_at', c.expires_at)
    from public.capture_links c
    join public.inventory_receipt_lines l on l.workspace_id = c.workspace_id and l.id = c.receipt_line_id
    join public.inventory_receipts r on r.workspace_id = c.workspace_id and r.id = c.receipt_id
    join public.products p on p.workspace_id = l.workspace_id and p.id = l.product_id
   where c.id = p_link and c.revoked_at is null and c.expires_at > now();
$$;

create or replace function public.capture_add_photo(p_link uuid, p_path text, p_content_type text, p_size bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_line uuid;
begin
  -- 61: the file being registered is already counted among the link's objects.
  if p_link is null or private.capture_check(p_path, 61) is distinct from p_link then
    raise exception 'this capture link is not valid any more' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'workspace-files' and o.name = p_path) then
    raise exception 'the photo was not uploaded' using errcode = 'check_violation';
  end if;
  select c.workspace_id, c.receipt_line_id into v_ws, v_line from public.capture_links c where c.id = p_link;
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes, created_by)
    values (v_ws, v_line, p_path, p_content_type, p_size, null);
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line and p.removed_at is null);
end $$;

create or replace function public.add_receipt_photo(p_line_id uuid, p_path text, p_content_type text, p_size bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_receipt uuid; v_parts text[];
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id, l.receipt_id into v_ws, v_receipt from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  v_parts := string_to_array(coalesce(p_path, ''), '/');
  if array_length(v_parts, 1) is distinct from 4 or v_parts[1] <> v_ws::text or v_parts[2] <> 'receipts' or v_parts[3] <> v_receipt::text
     or v_parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic)$' then
    raise exception 'that photo path is not allowed' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'workspace-files' and o.name = p_path) then
    raise exception 'the photo was not uploaded' using errcode = 'check_violation';
  end if;
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes, created_by)
    values (v_ws, p_line_id, p_path, p_content_type, p_size, auth.uid());
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = p_line_id and p.removed_at is null);
end $$;

-- Remove one photo from a receipt (members only). Returns how many photos the line has left.
create function public.remove_receipt_photo(p_photo_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_line uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select p.workspace_id, p.receipt_line_id into v_ws, v_line
    from public.inventory_receipt_photos p where p.id = p_photo_id and p.removed_at is null for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  update public.inventory_receipt_photos set removed_at = now() where id = p_photo_id;
  perform private.log_audit(v_ws, 'inventory_receipt_photos', p_photo_id, 'receipt_photo_removed', jsonb_build_object('receipt_line_id', v_line), null);
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line and p.removed_at is null);
end $$;

revoke all on function public.remove_receipt_photo(uuid) from public, anon;
grant execute on function public.remove_receipt_photo(uuid) to authenticated, service_role;

-- ===== 20261213000100_workspace_members.sql =====
-- Workspace page (decision 74): see the team, invite people by email, change roles, remove people.
--
-- The app never reads auth.users directly (clients cannot). Three things need the database to do it for them:
--   * showing members' email addresses (workspace_roster, members of that workspace only),
--   * inviting by email (invite_member, owners only), and
--   * joining when the invited person signs up or signs in (claim_my_invites, for their own confirmed email only).
-- Changing a role and removing a member stay plain table writes under the existing owner-only policies, and the
-- existing trigger still guarantees a workspace keeps at least one owner.

create table public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email        text not null check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and length(email) <= 254),
  role         public.workspace_role not null default 'member',
  invited_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '14 days',
  unique (workspace_id, id),
  unique (workspace_id, email)
);
alter table public.workspace_invites enable row level security;
grant select on public.workspace_invites to authenticated;
grant all on public.workspace_invites to service_role;
create policy workspace_invites_select on public.workspace_invites for select to authenticated
  using (workspace_id in (select private.owner_workspace_ids()));      -- only owners see pending invites; writes go through functions

-- ------------------------------------------------------------------ the team, with email addresses
create function public.workspace_roster(p_workspace_id uuid)
returns table (user_id uuid, email text, role public.workspace_role, joined_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.member_workspace_ids()) then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.created_at
      from public.workspace_members m
      join auth.users u on u.id = m.user_id
     where m.workspace_id = p_workspace_id
     order by (m.role = 'owner') desc, u.email;
end $$;

-- ------------------------------------------------------------------ invite
create function public.invite_member(p_workspace_id uuid, p_email text, p_role public.workspace_role default 'member')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can invite people' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(v_email) > 254 then
    raise exception 'enter a valid email address' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id
              where m.workspace_id = p_workspace_id and lower(u.email) = v_email) then
    raise exception 'that person is already a member' using errcode = 'unique_violation';
  end if;
  if (select count(*) from public.workspace_invites i where i.workspace_id = p_workspace_id and i.email <> v_email) >= 25 then
    raise exception 'too many pending invites; cancel some first' using errcode = 'check_violation';
  end if;
  insert into public.workspace_invites (workspace_id, email, role) values (p_workspace_id, v_email, p_role)
    on conflict (workspace_id, email) do update set role = excluded.role, invited_by = auth.uid(), created_at = now(), expires_at = now() + interval '14 days'
    returning id into v_id;
  perform private.log_audit(p_workspace_id, 'workspace_invites', v_id, 'member_invited', null, jsonb_build_object('email', v_email, 'role', p_role));
  return v_id;
end $$;

create function public.cancel_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_email text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select i.workspace_id, i.email into v_ws, v_email from public.workspace_invites i where i.id = p_invite_id;
  if not found or v_ws not in (select private.owner_workspace_ids()) then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  delete from public.workspace_invites where id = p_invite_id;
  perform private.log_audit(v_ws, 'workspace_invites', p_invite_id, 'invite_canceled', jsonb_build_object('email', v_email), null);
end $$;

-- ------------------------------------------------------------------ join when invited
-- Called after sign-in (and when a signed-in person has no workspace yet). Only a CONFIRMED email address counts,
-- so nobody can join by signing up with an address they do not own. Returns how many workspaces were joined.
create function public.claim_my_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_email text; r record; v_n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then
    return 0;
  end if;
  for r in delete from public.workspace_invites i where i.email = v_email returning i.* loop
    if r.expires_at > now() then
      insert into public.workspace_members (workspace_id, user_id, role) values (r.workspace_id, auth.uid(), r.role)
        on conflict (workspace_id, user_id) do nothing;
      perform private.log_audit(r.workspace_id, 'workspace_members', auth.uid(), 'member_joined', null, jsonb_build_object('role', r.role));
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------------ who may call what
revoke all on function public.workspace_roster(uuid), public.invite_member(uuid, text, public.workspace_role),
                       public.cancel_invite(uuid), public.claim_my_invites() from public, anon;
grant execute on function public.workspace_roster(uuid), public.invite_member(uuid, text, public.workspace_role),
                          public.cancel_invite(uuid), public.claim_my_invites() to authenticated, service_role;

-- ===== 20261213000200_categories_subcategories.sql =====
-- Rename brands -> categories and systems -> subcategories (decision 77).
-- Everything is renamed in place: rows, ids, foreign keys, policies and grants all stay as they are.
-- Row-level security policies are attached to the table itself, so they keep working after the rename.

alter table public.brands  rename to categories;
alter table public.systems rename to subcategories;

alter table public.subcategories rename column brand_id to category_id;
alter table public.products rename column brand_id  to category_id;
alter table public.products rename column system_id to subcategory_id;

-- Constraint and index names, so error messages and tools read sensibly.
alter table public.categories    rename constraint brands_pkey to categories_pkey;
alter table public.categories    rename constraint brands_name_check to categories_name_check;
alter table public.categories    rename constraint brands_workspace_id_id_key to categories_workspace_id_id_key;
alter table public.categories    rename constraint brands_workspace_id_fkey to categories_workspace_id_fkey;
alter table public.subcategories rename constraint systems_pkey to subcategories_pkey;
alter table public.subcategories rename constraint systems_name_check to subcategories_name_check;
alter table public.subcategories rename constraint systems_workspace_id_id_key to subcategories_workspace_id_id_key;
alter table public.subcategories rename constraint systems_workspace_id_brand_id_id_key to subcategories_workspace_id_category_id_id_key;
alter table public.subcategories rename constraint systems_workspace_id_fkey to subcategories_workspace_id_fkey;
alter table public.subcategories rename constraint systems_workspace_id_brand_id_fkey to subcategories_workspace_id_category_id_fkey;
alter table public.products rename constraint products_brand_fk to products_category_fk;
alter table public.products rename constraint products_system_fk to products_subcategory_fk;
alter table public.products rename constraint products_system_requires_brand to products_subcategory_requires_category;

alter index public.brands_workspace_name_uidx rename to categories_workspace_name_uidx;
alter index public.systems_brand_name_uidx    rename to subcategories_category_name_uidx;
alter index public.products_workspace_brand_idx  rename to products_workspace_category_idx;
alter index public.products_workspace_system_idx rename to products_workspace_subcategory_idx;

alter policy brands_select  on public.categories rename to categories_select;
alter policy brands_insert  on public.categories rename to categories_insert;
alter policy brands_update  on public.categories rename to categories_update;
alter policy brands_delete  on public.categories rename to categories_delete;
alter policy systems_select on public.subcategories rename to subcategories_select;
alter policy systems_insert on public.subcategories rename to subcategories_insert;
alter policy systems_update on public.subcategories rename to subcategories_update;
alter policy systems_delete on public.subcategories rename to subcategories_delete;

-- The starter values still use the example names from the pilot (Nintendo, Sega, Sony ...). They are only
-- examples that every workspace can edit; this function now writes them into the renamed tables.
create or replace function private.seed_default_lookups(p_workspace uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with c as (
    insert into public.categories (workspace_id, name)
    values (p_workspace, 'Nintendo'), (p_workspace, 'Sega'), (p_workspace, 'Sony')
    returning id, name
  )
  insert into public.subcategories (workspace_id, category_id, name)
  select p_workspace, c.id, s.sub_name
    from c
    join (values
      ('Nintendo', 'NES'), ('Nintendo', 'Super Nintendo'), ('Nintendo', 'Nintendo 64'),
      ('Nintendo', 'GameCube'), ('Nintendo', 'Game Boy'),
      ('Sega', 'Master System'), ('Sega', 'Genesis / Mega Drive'), ('Sega', 'Saturn'), ('Sega', 'Dreamcast'),
      ('Sony', 'PlayStation'), ('Sony', 'PlayStation 2'), ('Sony', 'PSP')
    ) as s(cat_name, sub_name) on s.cat_name = c.name;
end $$;

-- ===== 20261213000300_import_undo.sql =====
-- Undo a product import (decision 79).
-- A product that has an image cannot be deleted by the app directly: its image row (files) points at the product,
-- and the app may never delete file rows. This function lets a member remove products that an import just created,
-- together with their product-image rows. The image files themselves stay in storage (stored files are never deleted
-- by the app). A product that is referenced by anything else (supplier prices, order lines, inventory, attachments)
-- is NOT deleted and is returned so the app can tell the person.

create function public.undo_import_products(p_workspace uuid, p_ids uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_kept uuid[] := '{}';
begin
  if p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 500 then
    raise exception 'Too many products in one request.' using errcode = '22023';
  end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    begin
      delete from public.files where workspace_id = p_workspace and product_id = v_id and purpose = 'product_image';
      delete from public.products where workspace_id = p_workspace and id = v_id;
    exception when foreign_key_violation then
      v_kept := v_kept || v_id;   -- the sub-transaction rolls back, so the image rows come back too
    end;
  end loop;
  return v_kept;
end $$;

revoke all on function public.undo_import_products(uuid, uuid[]) from public, anon;
grant execute on function public.undo_import_products(uuid, uuid[]) to authenticated, service_role;

-- ===== 20261213000400_create_order_status.sql =====
-- create_order learns the order's starting status (decision 83).
-- The new-order screen lets a person pick the status when they enter an order (for example an order that is already
-- in production, or an old one entered afterwards), as the prototype does. Without a status the order starts In production, as
-- the table's default does, so every existing call keeps working. Everything else is unchanged from migration 20261211000300.

drop function public.create_order(uuid, date, integer, jsonb, jsonb, text, text);

create function public.create_order(
  p_supplier_id uuid, p_order_date date, p_production_days integer, p_lines jsonb,
  p_freight jsonb default '[]'::jsonb, p_supplier_invoice_number text default null, p_idempotency_key text default null,
  p_status public.order_status default null
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_ws uuid; v_order uuid; v_item jsonb; v_prod uuid; v_qty integer; v_cost numeric; v_amt numeric; v_method text;
  v_seen uuid[] := '{}'; v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  -- Row level security limits this to suppliers in the caller's workspaces.
  select s.workspace_id into v_ws from public.suppliers s where s.id = p_supplier_id and s.archived_at is null;
  if not found then
    raise exception 'supplier not found' using errcode = 'P0002';
  end if;
  if v_key is not null then
    select o.id into v_order from public.orders o where o.workspace_id = v_ws and o.idempotency_key = v_key;
    if found then return v_order; end if;
  end if;
  if p_order_date is null then
    raise exception 'order date is required' using errcode = 'check_violation';
  end if;
  if p_production_days is null or p_production_days not between 1 and 365 then
    raise exception 'production days must be from 1 to 365' using errcode = 'check_violation';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'add at least one product to the order' using errcode = 'check_violation';
  end if;
  if p_freight is not null and jsonb_typeof(p_freight) <> 'array' then
    raise exception 'freight must be a list' using errcode = 'check_violation';
  end if;

  insert into public.orders (workspace_id, order_date, supplier_id, production_days, supplier_invoice_number, idempotency_key, status)
    values (v_ws, p_order_date, p_supplier_id, p_production_days, nullif(btrim(coalesce(p_supplier_invoice_number, '')), ''), v_key, coalesce(p_status, 'in_production'))
    returning id into v_order;

  for v_item in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'product_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(v_item->>'quantity', '') !~ '^[0-9]{1,7}$'
       or coalesce(v_item->>'unit_cost', '') !~ '^[0-9]{1,9}(\.[0-9]{1,4})?$' then
      raise exception 'each line needs a product, a whole-number quantity and a unit cost (up to 4 decimals)' using errcode = 'check_violation';
    end if;
    v_prod := (v_item->>'product_id')::uuid;
    v_qty := (v_item->>'quantity')::integer;
    v_cost := (v_item->>'unit_cost')::numeric;
    if v_qty < 1 then
      raise exception 'quantity must be at least 1' using errcode = 'check_violation';
    end if;
    if v_prod = any (v_seen) then
      raise exception 'a product can appear only once per order' using errcode = 'check_violation';
    end if;
    v_seen := v_seen || v_prod;
    insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (v_ws, v_order, v_prod, v_qty, v_cost);
  end loop;

  for v_item in select value from jsonb_array_elements(coalesce(p_freight, '[]'::jsonb)) loop
    v_method := v_item->>'method';
    if jsonb_typeof(v_item) <> 'object'
       or coalesce(v_item->>'amount', '') !~ '^[0-9]{1,9}(\.[0-9]{1,2})?$'
       or (v_method is not null and v_method not in ('express', 'ocean_freight')) then
      raise exception 'each freight charge needs an amount (up to 2 decimals) and an optional method of express or ocean_freight' using errcode = 'check_violation';
    end if;
    v_amt := (v_item->>'amount')::numeric;
    insert into public.order_freight_charges (workspace_id, order_id, method, amount)
      values (v_ws, v_order, v_method::public.freight_method, v_amt);
  end loop;
  return v_order;
end $$;

revoke all on function public.create_order(uuid, date, integer, jsonb, jsonb, text, text, public.order_status) from public, anon;
grant execute on function public.create_order(uuid, date, integer, jsonb, jsonb, text, text, public.order_status) to authenticated, service_role;

-- ===== 20261213000500_category_order.sql =====
-- Sort order for categories and subcategories (decision 93, backlog item 15).
-- Until now both were listed alphabetically. Each now has a position the person can change by dragging.
-- Existing rows keep their current (alphabetical) order; new rows go to the end of their list.

alter table public.categories    add column sort_order integer not null default 0;
alter table public.subcategories add column sort_order integer not null default 0;

-- Number the existing rows in the order people see today: categories by name within a workspace,
-- subcategories by name within their category.
update public.categories c set sort_order = n.pos
  from (select id, row_number() over (partition by workspace_id order by lower(name), id) as pos from public.categories) n
 where n.id = c.id;
update public.subcategories s set sort_order = n.pos
  from (select id, row_number() over (partition by category_id order by lower(name), id) as pos from public.subcategories) n
 where n.id = s.id;

-- A new row that does not say where it goes is placed after the others.
create function private.set_category_sort_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sort_order = 0 then
    new.sort_order := coalesce((select max(sort_order) from public.categories where workspace_id = new.workspace_id), 0) + 1;
  end if;
  return new;
end $$;

create function private.set_subcategory_sort_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sort_order = 0 then
    new.sort_order := coalesce((select max(sort_order) from public.subcategories where category_id = new.category_id), 0) + 1;
  end if;
  return new;
end $$;

create trigger categories_sort_order    before insert on public.categories    for each row execute function private.set_category_sort_order();
create trigger subcategories_sort_order before insert on public.subcategories for each row execute function private.set_subcategory_sort_order();

-- Saves a new order for every category of a workspace. The list must contain each of the workspace's categories
-- exactly once, so a list that went stale (someone added or removed one meanwhile) is refused, not half applied.
create function public.reorder_categories(p_workspace uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 1000
     or (select count(distinct x) from unnest(coalesce(p_ids, '{}')) x) <> coalesce(array_length(p_ids, 1), 0)
     or coalesce(array_length(p_ids, 1), 0) <> (select count(*) from public.categories where workspace_id = p_workspace)
     or exists (select 1 from unnest(coalesce(p_ids, '{}')) x where x not in (select id from public.categories where workspace_id = p_workspace)) then
    raise exception 'The list of categories changed. Refresh the page and try again.' using errcode = '22023';
  end if;
  update public.categories c set sort_order = t.pos
    from unnest(p_ids) with ordinality as t(id, pos)
   where c.id = t.id and c.workspace_id = p_workspace;
end $$;

-- The same for the subcategories of one category.
create function public.reorder_subcategories(p_workspace uuid, p_category uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 1000
     or (select count(distinct x) from unnest(coalesce(p_ids, '{}')) x) <> coalesce(array_length(p_ids, 1), 0)
     or coalesce(array_length(p_ids, 1), 0) <> (select count(*) from public.subcategories where workspace_id = p_workspace and category_id = p_category)
     or exists (select 1 from unnest(coalesce(p_ids, '{}')) x where x not in (select id from public.subcategories where workspace_id = p_workspace and category_id = p_category)) then
    raise exception 'The list of subcategories changed. Refresh the page and try again.' using errcode = '22023';
  end if;
  update public.subcategories s set sort_order = t.pos
    from unnest(p_ids) with ordinality as t(id, pos)
   where s.id = t.id and s.workspace_id = p_workspace and s.category_id = p_category;
end $$;

revoke all on function public.reorder_categories(uuid, uuid[]) from public, anon;
revoke all on function public.reorder_subcategories(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.reorder_categories(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.reorder_subcategories(uuid, uuid, uuid[]) to authenticated, service_role;

-- ===== 20261213000600_search_products.sql =====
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

-- ===== 20261213000700_fuzzy_search.sql =====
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

-- ===== 20261213000800_supplier_spend.sql =====
-- Total spend per supplier (backlog 44, decision 120): the money actually paid to each supplier, for the supplier cards and profile.
-- It is the sum of every recorded payment on the supplier's orders (deposits, balances and shipping), with voided payments left out,
-- the same way the Finances page counts money paid out. Runs with the caller's own permissions, so a person only ever sees their
-- own workspace. Suppliers with no payments are simply absent from the result (the screen shows zero).

create or replace function public.supplier_spend(p_workspace uuid, p_supplier_ids uuid[])
returns table (supplier_id uuid, spend numeric, payment_count bigint)
language sql stable security invoker set search_path = ''
as $$
  select o.supplier_id, sum(p.amount)::numeric as spend, count(*) as payment_count
    from public.payments p
    join public.orders o on o.workspace_id = p.workspace_id and o.id = p.order_id
   where p.workspace_id = p_workspace
     and p.voided_at is null
     and o.supplier_id = any (coalesce(p_supplier_ids, '{}'::uuid[]))
   group by o.supplier_id
$$;

revoke all on function public.supplier_spend(uuid, uuid[]) from public, anon;
grant execute on function public.supplier_spend(uuid, uuid[]) to authenticated, service_role;

-- ===== 20261214000100_set_cartons_on_hand.sql =====
-- Set cartons on hand directly (requirements decision 134): a person types the real count for a product (opening stock when a
-- business first starts, or a correction after a recount). Stored as one more event in the carton log, never as an edit, so the
-- history stays complete and the total is still "events added up".
--   adjust_up   = the count was raised to match reality (cartons = how many were added)
--   adjust_down = the count was lowered to match reality (cartons = how many were removed)
-- Reorder flag: after a break or a count change, 1 carton or fewer left flags the product; receiving cartons clears it.

alter type public.inventory_event_type add value if not exists 'adjust_up';
alter type public.inventory_event_type add value if not exists 'adjust_down';

-- The new values are compared as text below so this file also works inside one transaction (a new enum value cannot be
-- used by name until the transaction that added it has finished).
create or replace view public.inventory_levels with (security_invoker = true) as
select p.workspace_id, p.id as product_id,
       coalesce(s.on_hand, 0)::integer as cartons_on_hand,
       coalesce(l.last_type is not null and l.last_type::text <> 'receive' and coalesce(s.on_hand, 0) <= 1, false) as needs_reorder,
       case when l.last_type is null then 'none'
            when coalesce(s.on_hand, 0) <= 0 then 'out'
            when l.last_type::text <> 'receive' and s.on_hand <= 1 then 'reorder'
            else 'ok' end as stock_status
from public.products p
left join lateral (
  select sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end) as on_hand
    from public.inventory_events e
   where e.workspace_id = p.workspace_id and e.product_id = p.id and e.voided_at is null) s on true
left join lateral (
  select e.event_type as last_type
    from public.inventory_events e
   where e.workspace_id = p.workspace_id and e.product_id = p.id and e.voided_at is null
   order by e.seq desc limit 1) l on true;

-- break_carton and undo_carton_break add events up the same way, so they must understand the new types.
create or replace function public.break_carton(p_product_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_on_hand integer; v_event uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select p.workspace_id into v_ws from public.products p where p.id = p_product_id for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select coalesce(sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end), 0) into v_on_hand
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

create or replace function public.undo_carton_break(p_event_id uuid) returns jsonb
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
  select coalesce(sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end), 0) into v_on_hand
    from public.inventory_events e where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null;
  select e.event_type into v_last_type from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null order by e.seq desc limit 1;
  perform private.log_audit(v_ws, 'products', v_prod, 'carton_break_undo',
    jsonb_build_object('cartons_on_hand', v_on_hand - 1), jsonb_build_object('cartons_on_hand', v_on_hand));
  return jsonb_build_object('cartons_on_hand', v_on_hand,
                            'needs_reorder', coalesce(v_last_type::text <> 'receive' and v_on_hand <= 1, false));
end $$;

-- set_cartons_on_hand: makes the count for one product exactly p_cartons (0 to 9999) by logging the difference.
-- Returns {changed, previous, cartons_on_hand, needs_reorder}. Entering the number it already has changes nothing.
create function public.set_cartons_on_hand(p_product_id uuid, p_cartons integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid; v_prev integer; v_delta integer; v_left integer; v_type public.inventory_event_type;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_cartons is null or p_cartons not between 0 and 9999 then
    raise exception 'cartons on hand must be a whole number from 0 to 9999' using errcode = 'check_violation';
  end if;
  -- Locking the product row serialises this with breaks and other counts, so the number it reads cannot go stale.
  select p.workspace_id into v_ws from public.products p where p.id = p_product_id for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select coalesce(sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end), 0) into v_prev
    from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = p_product_id and e.voided_at is null;
  v_delta := p_cartons - v_prev;
  if v_delta = 0 then
    return jsonb_build_object('changed', false, 'previous', v_prev, 'cartons_on_hand', v_prev,
                              'needs_reorder', exists (select 1 from public.inventory_levels l where l.product_id = p_product_id and l.needs_reorder));
  end if;
  v_type := case when v_delta > 0 then 'adjust_up' else 'adjust_down' end;
  v_left := abs(v_delta);
  while v_left > 0 loop   -- one event holds at most 9999 cartons; a very large correction is logged in pieces
    insert into public.inventory_events (workspace_id, product_id, event_type, cartons)
      values (v_ws, p_product_id, v_type, least(v_left, 9999));
    v_left := v_left - least(v_left, 9999);
  end loop;
  perform private.log_audit(v_ws, 'products', p_product_id, 'carton_count_set',
    jsonb_build_object('cartons_on_hand', v_prev), jsonb_build_object('cartons_on_hand', p_cartons));
  return jsonb_build_object('changed', true, 'previous', v_prev, 'cartons_on_hand', p_cartons, 'needs_reorder', p_cartons <= 1);
end $$;

revoke all on function public.set_cartons_on_hand(uuid, integer) from public, anon;
grant execute on function public.set_cartons_on_hand(uuid, integer) to authenticated, service_role;

-- ===== 20261214000200_list_sorting.sql =====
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

-- ===== 20261214000300_audit_order_date.sql =====
-- Backlog 50 (decision 143): changing an order's date is recorded in the order's History, like production days and freight.
-- The order date moves the estimated ready date and the projected due date, so someone reading the History should see when and what it was before.
-- Only an actual change is recorded: saving the same date again, or changing another field, adds nothing.

create function private.audit_order_date() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.order_date is distinct from old.order_date then
    perform private.log_audit(new.workspace_id, 'orders', new.id, 'order_date_change',
      jsonb_build_object('order_date', old.order_date), jsonb_build_object('order_date', new.order_date));
  end if;
  return null;
end $$;

create trigger orders_audit_order_date after update of order_date on public.orders
  for each row execute function private.audit_order_date();

-- ===== 20261215000100_doc_delete_supplier_days.sql =====
-- Backlog 54 and 55 (decisions 144 and 145).
--
-- 54: removing a document from an order now really deletes it. Until now a removal only set files.removed_at and the stored
-- file stayed in Storage. Members may now delete an ORDER DOCUMENT of their own workspace: first the stored object, then its
-- files row (the app does them in that order, so a failed delete never leaves a row pointing at nothing). Nothing else can be
-- deleted by a client: product pictures, supplier photos, product attachments and receipt photos stay closed.
--
-- 55: a supplier can carry default production days. A new order for that supplier starts with the number filled in.

grant delete on public.files to authenticated;
create policy files_delete_order_documents on public.files for delete to authenticated
  using (purpose = 'order_document' and workspace_id in (select private.member_workspace_ids()));

create policy "members delete their order documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'workspace-files'
    and exists (
      select 1 from public.files f
       where f.storage_path = name
         and f.purpose = 'order_document'
         and f.workspace_id in (select private.member_workspace_ids())
    )
  );

alter table public.suppliers add column default_production_days integer;
alter table public.suppliers add constraint suppliers_default_production_days_range
  check (default_production_days is null or default_production_days between 1 and 365);

-- ===== 20261216000100_shopify_connections.sql =====
-- Backlog 64, part A (decision 148): a workspace can be connected to one Shopify store.
--
-- The store's access token is stored ENCRYPTED. The app encrypts it with a key that lives only in the server's environment
-- (never in the database, the repo or the browser), so even someone who could read this table could not use the token.
-- On top of that, clients cannot read the token column at all: they can read who is connected (store, scopes, when) and
-- nothing else, and only Owners can connect, read the (encrypted) token for the server to use, or disconnect, through
-- functions that check ownership. The token is never written to the History.

create table public.shopify_connections (
  workspace_id            uuid primary key references public.workspaces (id),
  shop_domain             text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  access_token_encrypted  text not null check (btrim(access_token_encrypted) <> ''),
  scopes                  text not null default '',
  connected_by            uuid,
  connected_at            timestamptz not null default now()
);
alter table public.shopify_connections enable row level security;

-- Members can see that a store is connected, never the token.
grant select (workspace_id, shop_domain, scopes, connected_by, connected_at) on public.shopify_connections to authenticated;
create policy shopify_connections_select on public.shopify_connections for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

create function public.shopify_save_connection(p_workspace_id uuid, p_shop text, p_token text, p_scopes text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prev text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can connect Shopify' using errcode = '42501';
  end if;
  select shop_domain into v_prev from public.shopify_connections where workspace_id = p_workspace_id;
  insert into public.shopify_connections (workspace_id, shop_domain, access_token_encrypted, scopes, connected_by, connected_at)
    values (p_workspace_id, p_shop, p_token, coalesce(p_scopes, ''), auth.uid(), now())
  on conflict (workspace_id) do update
    set shop_domain = excluded.shop_domain, access_token_encrypted = excluded.access_token_encrypted,
        scopes = excluded.scopes, connected_by = excluded.connected_by, connected_at = excluded.connected_at;
  perform private.log_audit(p_workspace_id, 'shopify_connections', p_workspace_id, 'shopify_connect',
    case when v_prev is null then null else jsonb_build_object('shop_domain', v_prev) end,
    jsonb_build_object('shop_domain', p_shop, 'scopes', coalesce(p_scopes, '')));
end $$;

-- The encrypted token, for the server to decrypt and use. Owners only.
create function public.shopify_connection_secret(p_workspace_id uuid) returns text
language plpgsql security definer stable set search_path = '' as $$
declare v_token text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can use the Shopify connection' using errcode = '42501';
  end if;
  select access_token_encrypted into v_token from public.shopify_connections where workspace_id = p_workspace_id;
  return v_token;
end $$;

create function public.shopify_disconnect(p_workspace_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prev text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can disconnect Shopify' using errcode = '42501';
  end if;
  delete from public.shopify_connections where workspace_id = p_workspace_id returning shop_domain into v_prev;
  if v_prev is not null then
    perform private.log_audit(p_workspace_id, 'shopify_connections', p_workspace_id, 'shopify_disconnect',
      jsonb_build_object('shop_domain', v_prev), null);
  end if;
end $$;

revoke all on function public.shopify_save_connection(uuid, text, text, text) from public, anon;
revoke all on function public.shopify_connection_secret(uuid) from public, anon;
revoke all on function public.shopify_disconnect(uuid) from public, anon;
grant execute on function public.shopify_save_connection(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.shopify_connection_secret(uuid) to authenticated, service_role;
grant execute on function public.shopify_disconnect(uuid) to authenticated, service_role;

-- ===== 20261216000200_shopify_token_refresh.sql =====
-- Backlog 64 (decision 149): Shopify now only accepts EXPIRING access tokens for its Admin API (an hour long, renewed with a
-- refresh token). The app stores both, encrypted, and renews the access token itself. Renewing replaces the stored value, and
-- Shopify retires the old refresh token when a new one is issued, so the replacement only goes through if nobody else has
-- renewed in the meantime: the caller says which stored value it started from (p_expected). False means "someone else got
-- there first; read the stored value again and use that". Quiet on purpose: no History entry for each renewal.

create function public.shopify_update_token(p_workspace_id uuid, p_expected text, p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can use the Shopify connection' using errcode = '42501';
  end if;
  update public.shopify_connections set access_token_encrypted = p_token
   where workspace_id = p_workspace_id and access_token_encrypted = p_expected;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;

revoke all on function public.shopify_update_token(uuid, text, text) from public, anon;
grant execute on function public.shopify_update_token(uuid, text, text) to authenticated, service_role;

-- ===== 20261216000300_shopify_links_ignored.sql =====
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

-- ===== 20261216000400_products_archive_delete.sql =====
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

-- ===== 20261217000100_product_categories.sql =====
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

-- ===== 20261220000100_last_activity.sql =====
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

-- ===== 20261220000200_tasks.sql =====
-- Home page to-do list (requirements decision 175, requested Dec 20 2026).
-- A task has a title, an optional projected due date and one of three statuses: open, on hold, completed.
-- Tasks belong to a workspace and are shared by its members (any member can add, change, complete and delete them).
-- The table is written directly under row-level security, like the Shopify ignore list.

create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  title         text not null check (btrim(title) <> '' and char_length(title) <= 300),
  due_on        date,
  status        text not null default 'open' check (status in ('open', 'on_hold', 'completed')),
  completed_at  timestamptz,
  created_by    uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  row_version   bigint not null default 1,
  unique (workspace_id, id)
);
create index tasks_workspace_status_idx on public.tasks (workspace_id, status, due_on);

create trigger tasks_touch before update on public.tasks for each row execute function private.touch_business_row();

-- completed_at follows the status: stamped when a task becomes completed, cleared when it moves back.
create function private.tasks_completed_at() returns trigger language plpgsql as $$
begin
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status is distinct from 'completed' then new.completed_at := now(); else new.completed_at := old.completed_at; end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;
create trigger tasks_completed_at before insert or update on public.tasks for each row execute function private.tasks_completed_at();

alter table public.tasks enable row level security;
grant select, insert, update, delete on public.tasks to authenticated;
create policy tasks_select on public.tasks for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy tasks_insert on public.tasks for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy tasks_update on public.tasks for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
create policy tasks_delete on public.tasks for delete to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

-- ===== 20261220000300_cycle_start.sql =====
-- Cycle time does not run while an order is Pending (requirements decision 177, requested Dec 20 2026; backlog 52b).
-- An order's cycle time now starts on the day it first leaves Pending (or on its order date when it was never Pending).
-- orders.cycle_started_on holds that day; it is NULL while an order has never left Pending. The system sets it; clients cannot.
--   * created not Pending: starts on the order date (and follows the order date if that is edited, as before)
--   * created Pending: no start; set to today (workspace time zone) when the status first becomes anything but Pending
--   * moved back to Pending later: the clock is hidden while Pending and carries on from the same start afterwards
-- The delivered cycle time (cycle_time_days) and the Orders list (orders_list.cycle_days) now count from that day, and show
-- nothing while the order is Pending.

alter table public.orders add column cycle_started_on date;

-- Existing orders: everything that is not Pending started on its order date, exactly as cycle time was counted until now.
alter table public.orders disable trigger user;
update public.orders set cycle_started_on = order_date where status <> 'pending';
alter table public.orders enable trigger user;

create function private.orders_cycle_start() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text;
begin
  if tg_op = 'INSERT' then
    new.cycle_started_on := case when new.status = 'pending' then null else new.order_date end;
    return new;
  end if;
  new.cycle_started_on := old.cycle_started_on;            -- clients cannot edit it
  if new.order_date is distinct from old.order_date and old.cycle_started_on is not distinct from old.order_date then
    new.cycle_started_on := new.order_date;                -- a start that was the order date follows it
  end if;
  if old.status = 'pending' and new.status <> 'pending' and new.cycle_started_on is null then
    select w.timezone into tz from public.workspaces w where w.id = new.workspace_id;
    new.cycle_started_on := (now() at time zone coalesce(tz, 'UTC'))::date;
  end if;
  return new;
end $$;
create trigger orders_cycle_start before insert or update on public.orders
  for each row execute function private.orders_cycle_start();

-- Delivered cycle time counts from the start day.
alter table public.orders drop column cycle_time_days;
alter table public.orders add column cycle_time_days integer generated always as (delivered_on - cycle_started_on) stored;

-- The Orders list: no cycle time while Pending, otherwise from the start day. The start day is added at the end.
create or replace view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.delivered_on is not null then o.delivered_on - coalesce(o.cycle_started_on, o.order_date)
            when o.status in ('canceled', 'pending') then null
            else greatest(current_date - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status = 'canceled' then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
       o.cycle_started_on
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

-- ===== 20261220000400_pending_completion.sql =====
-- No estimated completion date while an order is Pending, and production days count from the day it leaves Pending
-- (requirements decision 178, requested Dec 20 2026).
--   * orders.production_ends_on is now add_business_days(cycle_started_on, production_days). cycle_started_on is the day the
--     order first left Pending (or its order date when it never was Pending; decision 177), so it is empty while an order
--     is Pending and every order that is not Pending keeps exactly the date it has today.
--   * projected_payments leaves Pending orders out: nothing is projected until the supplier confirms and production starts.
--   * orders_list shows no completion date for Pending orders (the Orders list sorts by it).
-- A generated column cannot change its expression, so the two views that read it are dropped and rebuilt, with their grants.

drop view public.projected_payments;
drop view public.orders_list;
alter table public.orders drop column production_ends_on;
alter table public.orders add column production_ends_on date
  generated always as (public.add_business_days(cycle_started_on, production_days)) stored;
create index orders_production_ends_idx on public.orders (workspace_id, production_ends_on)
  where status in ('pending', 'in_production', 'shipped', 'delivered');

create view public.orders_list with (security_invoker = true) as
select o.id, o.workspace_id, o.order_number, o.order_date, o.status, o.supplier_id, o.tracking_url, o.production_ends_on, o.delivered_on,
       s.name::text as supplier_name,
       ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end) / 100.0)::numeric(14, 2) as grand_total,
       case when o.status = 'canceled' then null
            else ((t.sub + case when t.freight_n > 0 then t.freight when t.ship > 0 then t.ship else 0 end - t.paid) / 100.0)::numeric(14, 2) end as balance,
       case when o.delivered_on is not null then o.delivered_on - coalesce(o.cycle_started_on, o.order_date)
            when o.status in ('canceled', 'pending') then null
            else greatest(current_date - coalesce(o.cycle_started_on, o.order_date), 0) end as cycle_days,
       case when o.status in ('canceled', 'pending') then null else coalesce(o.delivered_on, o.production_ends_on) end as completion_on,
       o.cycle_started_on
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

create view public.projected_payments with (security_invoker = true) as
select o.workspace_id, o.id as order_id, o.order_number, o.supplier_id, o.status, o.order_date, o.production_days,
       o.production_ends_on as due_on, t.product_subtotal,
       t.product_paid, greatest(t.product_subtotal - t.product_paid, 0)::numeric(14,2) as balance_due
from public.orders o
cross join lateral (
  select coalesce((select sum(round(l.quantity * l.unit_cost, 2)) from public.order_lines l where l.order_id = o.id and l.workspace_id = o.workspace_id), 0)::numeric(14,2) as product_subtotal,
         coalesce((select sum(p.amount) from public.payments p
                   where p.order_id = o.id and p.workspace_id = o.workspace_id and p.voided_at is null and p.type <> 'shipping'), 0)::numeric(14,2) as product_paid
) t
where o.status not in ('canceled', 'pending') and t.product_subtotal - t.product_paid > 0;

grant select on public.orders_list, public.projected_payments to authenticated, service_role;

-- ===== 20261220000500_daily_summaries.sql =====
-- AI Daily summary on Home (requirements decision 181, requested Dec 20 2026).
-- One row per workspace per day holds the summary the AI wrote, so Home opens instantly and the AI is called at most once a day
-- (plus the Refresh button). insights is a JSON list written and checked by the server; the table is written under row-level
-- security by the signed-in member, like tasks.

create table public.daily_summaries (
  id            uuid not null default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  summary_date  date not null,
  insights      jsonb not null check (jsonb_typeof(insights) = 'array' and jsonb_array_length(insights) <= 10),
  model         text not null check (char_length(model) <= 100),
  generated_at  timestamptz not null default now(),
  generated_by  uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (workspace_id, summary_date),
  unique (workspace_id, id)
);

alter table public.daily_summaries enable row level security;
grant select, insert, update on public.daily_summaries to authenticated;
create policy daily_summaries_select on public.daily_summaries for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy daily_summaries_insert on public.daily_summaries for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy daily_summaries_update on public.daily_summaries for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));

-- ===== 20261220000600_task_order.sql =====
-- To-do tasks can be put in any order (requirements decision 187, requested Dec 20 2026).
-- sort_order holds the order of Open and On hold tasks (smaller shows first). New tasks go to the bottom. Existing tasks keep the
-- order they were shown in until now (soonest due first, undated last, then oldest first). reorder_tasks() re-deals the same set of
-- order numbers among the tasks it is given, so a task moved on screen lands exactly where it was dropped and every task
-- that was not moved keeps its place relative to the tasks of other statuses. Row-level security still applies (security invoker).

alter table public.tasks add column sort_order integer not null default 0;

alter table public.tasks disable trigger user;
update public.tasks t set sort_order = r.rn
from (select id, row_number() over (partition by workspace_id order by due_on nulls last, created_at, id)::integer as rn from public.tasks) r
where t.id = r.id;
alter table public.tasks enable trigger user;

create function private.tasks_sort_order() returns trigger language plpgsql set search_path = '' as $$
begin
  new.sort_order := coalesce((select max(t.sort_order) from public.tasks t where t.workspace_id = new.workspace_id), 0) + 1;
  return new;
end $$;
create trigger tasks_sort_order before insert on public.tasks for each row execute function private.tasks_sort_order();

create function public.reorder_tasks(p_ids uuid[]) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_ids is null or cardinality(p_ids) = 0 then return; end if;
  if cardinality(p_ids) > 500 then raise exception 'too many tasks' using errcode = '22023'; end if;
  if (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids) then raise exception 'duplicate task ids' using errcode = '22023'; end if;
  with wanted as (select x.id, x.ord from unnest(p_ids) with ordinality as x(id, ord)),
       slots as (select t.sort_order, row_number() over (order by t.sort_order, t.id) as rn from public.tasks t where t.id = any (p_ids))
  update public.tasks t set sort_order = s.sort_order
  from wanted w join slots s on s.rn = w.ord
  where t.id = w.id and t.sort_order is distinct from s.sort_order;
end $$;
revoke all on function public.reorder_tasks(uuid[]) from public;
grant execute on function public.reorder_tasks(uuid[]) to authenticated;

commit;
