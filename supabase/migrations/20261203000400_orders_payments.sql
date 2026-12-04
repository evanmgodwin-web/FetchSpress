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
