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
