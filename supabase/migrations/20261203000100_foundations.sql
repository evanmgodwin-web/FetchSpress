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
