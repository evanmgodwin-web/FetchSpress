-- Milestone 1 acceptance checks. Run against a database built by `supabase db reset` (migrations + seed.sql):
--   scripts/run-db-tests.sh
-- Everything runs in one transaction that is rolled back at the end. Any failure raises an exception and
-- aborts the script (ON_ERROR_STOP). Each passing check prints a line starting with "ok -".

\set ON_ERROR_STOP on
begin;

-- ------------------------------------------------------------------ tiny assertion toolkit
create schema tap;

create function tap.ok(p_ok boolean, p_desc text) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAIL: %', p_desc; end if;
  raise notice 'ok - %', p_desc;
end $$;

create function tap.count_is(p_sql text, p_expected bigint, p_desc text) returns void language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  if n is distinct from p_expected then
    raise exception 'FAIL: % (expected % rows, got %)', p_desc, p_expected, n;
  end if;
  raise notice 'ok - %', p_desc;
end $$;

create function tap.affects(p_sql text, p_expected bigint, p_desc text) returns void language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  if n <> p_expected then
    raise exception 'FAIL: % (expected % rows affected, got %)', p_desc, p_expected, n;
  end if;
  raise notice 'ok - %', p_desc;
end $$;

create function tap.throws(p_sql text, p_state text, p_desc text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if sqlstate = p_state then
      raise notice 'ok - %', p_desc;
      return;
    end if;
    raise exception 'FAIL: % (expected sqlstate %, got % : %)', p_desc, p_state, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL: % (expected sqlstate %, but no error was raised)', p_desc, p_state;
end $$;

create function tap.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create function tap.login_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'anon', true);
end $$;

create function tap.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

grant usage on schema tap to authenticated, anon;
grant execute on all functions in schema tap to authenticated, anon;

-- ------------------------------------------------------------------ fixtures (looked up as the table owner)
select set_config('tap.ws_a', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
select set_config('tap.ws_b', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', false);
select set_config('tap.a_supplier',  (select id::text from public.suppliers where workspace_id = current_setting('tap.ws_a')::uuid and name like 'Shenzhen%'), false);
select set_config('tap.a_supplier2', (select id::text from public.suppliers where workspace_id = current_setting('tap.ws_a')::uuid and name like 'Dongguan%'), false);
select set_config('tap.a_p_gen',  (select id::text from public.products where workspace_id = current_setting('tap.ws_a')::uuid and sku = 'BL-GEN-6B-BK'), false);
select set_config('tap.a_p_hdmi', (select id::text from public.products where workspace_id = current_setting('tap.ws_a')::uuid and sku = 'BL-HDMI-180'), false);
select set_config('tap.a_order',  (select id::text from public.orders where workspace_id = current_setting('tap.ws_a')::uuid), false);
select set_config('tap.a_pay',    (select id::text from public.payments where workspace_id = current_setting('tap.ws_a')::uuid), false);
select set_config('tap.a_sp_gen', (select id::text from public.supplier_products where workspace_id = current_setting('tap.ws_a')::uuid and product_id = current_setting('tap.a_p_gen')::uuid and supplier_id = current_setting('tap.a_supplier')::uuid), false);
select set_config('tap.a_sega',   (select id::text from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Sega'), false);
select set_config('tap.a_nes',    (select id::text from public.subcategories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'NES'), false);
select set_config('tap.b_p',      (select id::text from public.products where workspace_id = current_setting('tap.ws_b')::uuid), false);
select set_config('tap.b_supplier', (select id::text from public.suppliers where workspace_id = current_setting('tap.ws_b')::uuid), false);

\echo '== structure'
select tap.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  'row level security is enabled on every public table');
select tap.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relname not in ('workspaces', 'platform_admins', 'feature_flags') -- the last two belong to the app (decision 292)
     and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped)),
  'every public table except workspaces and the app''s own carries workspace_id');
select tap.ok(not exists (select 1 from information_schema.role_table_grants where grantee = 'anon' and table_schema = 'public'),
  'anon holds no privileges on public tables');
select tap.ok((select not public from storage.buckets where id = 'workspace-files'), 'workspace-files bucket exists and is private');
select tap.ok((select count(*) from public.workspaces) = 2 and (select count(*) from public.orders where order_number = 'PO-00001') = 2,
  'seed: two workspaces, each with its own PO-00001');
select tap.ok((select count(*) from public.categories where workspace_id = current_setting('tap.ws_a')::uuid) = 3
          and (select count(*) from public.subcategories where workspace_id = current_setting('tap.ws_a')::uuid) = 12,
  'seed: Nintendo, Sega, Sony and their example subcategories exist as editable rows');

-- extra rows used by the isolation checks: a file + storage object in workspace A, plus an orphan object
insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, order_id, uploaded_by)
values (current_setting('tap.ws_a')::uuid, 'order_document',
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-0000-4000-8000-000000000001/invoice.pdf',
        'invoice.pdf', 'application/pdf', 1234, current_setting('tap.a_order')::uuid, '11111111-1111-4111-8111-111111111111');
insert into storage.objects (bucket_id, name) values
  ('workspace-files', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-0000-4000-8000-000000000001/invoice.pdf'),
  ('workspace-files', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/orphan-without-files-row.pdf');
insert into public.order_freight_charges (workspace_id, order_id, method, amount)
values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 'express', 40);

-- ------------------------------------------------------------------ 1. cross-workspace isolation (user of workspace B)
\echo '== isolation: signed in as owner of Acme Test Co (workspace B), attacking BitLounger (workspace A)'
select tap.login('33333333-3333-4333-8333-333333333333');

do $$
declare t text; n bigint;
begin
  foreach t in array array['suppliers','categories','subcategories','products','supplier_products','orders','order_lines',
                           'payments','files','audit_events','workspace_members','order_freight_charges'] loop
    execute format('select count(*) from public.%I where workspace_id = %L', t, current_setting('tap.ws_a')) into n;
    if n <> 0 then raise exception 'FAIL: B can read % rows of workspace A in %', n, t; end if;
  end loop;
  raise notice 'ok - B reads zero rows of workspace A in every business table';
end $$;

select tap.count_is($q$select 1 from public.workspaces where id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot see workspace A itself');
select tap.count_is($q$select 1 from public.workspaces$q$, 1, 'B sees exactly its own workspace');
select tap.count_is($q$select 1 from public.orders where id = current_setting('tap.a_order')::uuid$q$, 0, 'B cannot read A''s order even by exact id');
select tap.count_is($q$select 1 from public.suppliers where id = current_setting('tap.a_supplier')::uuid$q$, 0, 'B cannot read A''s supplier even by exact id');
select tap.throws($q$select 1 from public.order_counters$q$, '42501', 'order_counters is not accessible to clients');

select tap.affects($q$update public.suppliers set name = 'pwned' where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot update A suppliers');
select tap.affects($q$update public.orders set status = 'canceled' where id = current_setting('tap.a_order')::uuid$q$, 0, 'B cannot update A''s order');
select tap.affects($q$update public.payments set void_reason = 'pwned' where id = current_setting('tap.a_pay')::uuid$q$, 0, 'B cannot void A''s payment');
select tap.affects($q$update public.supplier_products set current_unit_cost = 0 where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot change A''s supplier prices');
select tap.affects($q$delete from public.products where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot delete A products');
select tap.affects($q$delete from public.order_lines where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot delete A order lines');
select tap.affects($q$update public.order_freight_charges set amount = 0 where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot change A''s freight charges');
select tap.affects($q$delete from public.order_freight_charges where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot delete A''s freight charges');
select tap.throws($q$insert into public.order_freight_charges (workspace_id, order_id, method, amount, created_by) values (current_setting('tap.ws_b')::uuid, current_setting('tap.a_order')::uuid, 'express', 1, '33333333-3333-4333-8333-333333333333')$q$, '23503', 'B''s freight charge cannot reference A''s order (composite FK)');
select tap.throws($q$insert into public.order_freight_charges (workspace_id, order_id, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 1)$q$, '42501', 'B cannot add a freight charge to workspace A (RLS)');
select tap.affects($q$update public.workspaces set name = 'pwned' where id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot rename workspace A');
select tap.affects($q$update public.workspace_members set role = 'owner' where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot change A memberships');
select tap.affects($q$delete from public.workspace_members where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot remove A members');

select tap.throws($q$insert into public.suppliers (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'x')$q$, '42501', 'B cannot insert a supplier into workspace A (RLS)');
select tap.throws($q$insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'x', 'x')$q$, '42501', 'B cannot insert a product into workspace A (RLS)');
select tap.throws($q$insert into public.workspace_members (workspace_id, user_id, role) values (current_setting('tap.ws_a')::uuid, '33333333-3333-4333-8333-333333333333', 'owner')$q$, '42501', 'B cannot add itself to workspace A');
select tap.throws($q$insert into public.workspaces (name) values ('self-service workspace')$q$, '42501', 'clients cannot create workspaces directly');

select tap.throws($q$insert into public.orders (workspace_id, order_date, supplier_id, production_days) values (current_setting('tap.ws_b')::uuid, current_date, current_setting('tap.a_supplier')::uuid, 10)$q$, '23503', 'B''s order cannot reference A''s supplier (composite FK)');
select tap.throws($q$insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (current_setting('tap.ws_b')::uuid, current_setting('tap.a_p_gen')::uuid, current_setting('tap.b_supplier')::uuid, 1)$q$, '23503', 'B''s supplier price cannot reference A''s product');
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (current_setting('tap.ws_b')::uuid, current_setting('tap.a_order')::uuid, 'deposit', 1, current_date)$q$, '23503', 'B''s payment cannot reference A''s order');
select tap.throws($q$insert into public.products (workspace_id, name, sku, category_id) values (current_setting('tap.ws_b')::uuid, 'x', 'x-brand', current_setting('tap.a_sega')::uuid)$q$, '23503', 'B''s product cannot use A''s brand');
select tap.throws($q$insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, order_id) values (current_setting('tap.ws_b')::uuid, 'order_document', current_setting('tap.ws_b') || '/f/a.pdf', 'a.pdf', 'application/pdf', 10, current_setting('tap.a_order')::uuid)$q$, '23503', 'B cannot attach a file to A''s order');
select tap.throws($q$insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, product_id) values (current_setting('tap.ws_b')::uuid, 'product_attachment', current_setting('tap.ws_a') || '/hijack.pdf', 'a.pdf', 'application/pdf', 10, current_setting('tap.b_p')::uuid)$q$, '23514', 'B cannot register a file row pointing into A''s storage folder');

-- files: the bytes
select tap.count_is($q$select 1 from storage.objects where bucket_id = 'workspace-files'$q$, 0, 'B cannot list any workspace-files object (even by exact path)');
select tap.count_is($q$select 1 from storage.objects where name like 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/%'$q$, 0, 'B cannot see A''s storage paths');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/direct.pdf')$q$, '42501', 'clients cannot write storage objects into another workspace''s folder');
-- Real Supabase refuses any direct delete on storage tables (even a delete that matches no rows); plain Postgres
-- would simply delete 0 rows under RLS. Either outcome means "nothing was deleted", which is what matters.
do $$
declare n integer := 0;
begin
  begin
    delete from storage.objects where bucket_id = 'workspace-files';
    get diagnostics n = row_count;
  exception when others then
    n := 0;
  end;
  if n <> 0 then raise exception 'B deleted % storage objects', n; end if;
end $$;
select tap.ok(true, 'B cannot delete A''s storage objects');
select tap.affects($q$update storage.objects set name = name || 'x' where bucket_id = 'workspace-files'$q$, 0, 'B cannot rename A''s storage objects');
select tap.logout();

\echo '== isolation: members of workspace A can reach their own data (and only that)'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.count_is($q$select 1 from public.suppliers$q$, 2, 'A member sees A''s two suppliers and nothing from B');
select tap.count_is($q$select 1 from public.workspaces$q$, 1, 'A member sees exactly one workspace');
select tap.count_is($q$select 1 from storage.objects where bucket_id = 'workspace-files'$q$, 1, 'A member can read the file that has a files row, and not the orphan object');
select tap.count_is($q$select 1 from public.suppliers where workspace_id = current_setting('tap.ws_b')::uuid$q$, 0, 'A member sees no B suppliers');
select tap.logout();

\echo '== anonymous access'
select tap.login_anon();
select tap.throws($q$select count(*) from public.suppliers$q$, '42501', 'anon cannot select from business tables');
select tap.throws($q$select count(*) from public.workspaces$q$, '42501', 'anon cannot select from workspaces');
select tap.count_is($q$select 1 from storage.objects where bucket_id = 'workspace-files'$q$, 0, 'anon cannot see private storage objects');
select tap.logout();

-- ------------------------------------------------------------------ 2. roles inside one workspace
\echo '== roles: Member vs Owner'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.suppliers (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'Member-created supplier')$q$, 1, 'a Member can manage the catalogue (create supplier)');
select tap.affects($q$update public.orders set status = 'shipped' where id = current_setting('tap.a_order')::uuid$q$, 1, 'a Member can manage orders (status change)');
select tap.throws($q$insert into public.workspace_members (workspace_id, user_id, role) values (current_setting('tap.ws_a')::uuid, '33333333-3333-4333-8333-333333333333', 'member')$q$, '42501', 'a Member cannot add members');
select tap.affects($q$update public.workspaces set name = 'renamed by member' where id = current_setting('tap.ws_a')::uuid$q$, 0, 'a Member cannot change workspace settings');
select tap.affects($q$update public.workspace_members set role = 'owner' where user_id = '22222222-2222-4222-8222-222222222222'$q$, 0, 'a Member cannot promote themselves');
select tap.logout();

select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$update public.workspaces set name = 'BitLounger' where id = current_setting('tap.ws_a')::uuid$q$, 1, 'an Owner can change workspace settings');
select tap.throws($q$update public.workspaces set currency = 'EUR' where id = current_setting('tap.ws_a')::uuid$q$, '42501', 'clients have no privilege to change workspace currency');
select tap.count_is($q$select 1 from public.workspace_members$q$, 2, 'an Owner sees the roster');
select tap.throws($q$update public.workspace_members set role = 'member' where user_id = '11111111-1111-4111-8111-111111111111'$q$, '23514', 'the only Owner cannot be demoted');
select tap.throws($q$delete from public.workspace_members where user_id = '11111111-1111-4111-8111-111111111111'$q$, '23514', 'the only Owner cannot be removed');
select tap.affects($q$update public.workspace_members set role = 'owner' where user_id = '22222222-2222-4222-8222-222222222222'$q$, 1, 'an Owner can promote a Member');
select tap.affects($q$update public.workspace_members set role = 'member' where user_id = '22222222-2222-4222-8222-222222222222'$q$, 1, 'an Owner can demote another Owner');
select tap.throws($q$insert into public.audit_events (workspace_id, table_name, record_id, action) values (current_setting('tap.ws_a')::uuid, 'x', gen_random_uuid(), 'forged')$q$, '42501', 'clients cannot forge audit events');
select tap.logout();

-- ------------------------------------------------------------------ 3. schema constraints (as the table owner)
\echo '== catalogue constraints'
select tap.throws($q$insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'dup', 'bl-gen-6b-bk')$q$, '23505', 'SKU uniqueness is case-insensitive within a workspace');
select tap.count_is($q$select 1 from public.products where lower(sku) = 'bl-gen-6b-bk'$q$, 2, 'the same SKU may exist in two different workspaces');
select tap.throws($q$insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'x', ' padded ')$q$, '23514', 'SKU must not carry leading/trailing spaces');
select tap.throws($q$insert into public.products (workspace_id, name, sku, gtin) values (current_setting('tap.ws_a')::uuid, 'x', 'g1', '812345000017')$q$, '23514', 'GTIN with a wrong check digit is rejected');
select tap.throws($q$insert into public.products (workspace_id, name, sku, gtin) values (current_setting('tap.ws_a')::uuid, 'x', 'g2', '12345')$q$, '23514', 'GTIN with an invalid length is rejected');
select tap.throws($q$insert into public.products (workspace_id, name, sku, gtin) values (current_setting('tap.ws_a')::uuid, 'x', 'g3', '81234500001A')$q$, '23514', 'GTIN with non-digits is rejected');
select tap.ok((select gtin from public.products where workspace_id = current_setting('tap.ws_a')::uuid and sku = 'BL-PS2-MC8') = '0036000291452', 'GTIN round-trips as text with its leading zero');
select tap.ok((select gtin from public.products where workspace_id = current_setting('tap.ws_a')::uuid and sku = 'BL-SNES-USB') = '001234567895', 'GTIN-12 with leading zeros round-trips');
select tap.ok((select dimension_unit = 'cm' and length_value = 15 and length_mm = 150 and width_mm = 100 and height_mm = 50
                 from public.products where workspace_id = current_setting('tap.ws_a')::uuid and sku = 'BL-GEN-6B-BK'),
  'dimensions keep the entry unit (cm) and normalise to mm');
select tap.throws($q$insert into public.products (workspace_id, name, sku, length_value) values (current_setting('tap.ws_a')::uuid, 'x', 'd1', 10)$q$, '23514', 'dimensions require all three values');
select tap.throws($q$insert into public.products (workspace_id, name, sku, length_value, width_value, height_value) values (current_setting('tap.ws_a')::uuid, 'x', 'd2', 10, 0, 5)$q$, '23514', 'dimensions must be positive');
select tap.throws($q$insert into public.products (workspace_id, name, sku, length_value, width_value, height_value, dimension_unit) values (current_setting('tap.ws_a')::uuid, 'x', 'd3', 1, 1, 1, 'ft')$q$, '23514', 'only mm/cm/in are accepted');
select tap.affects($q$insert into public.products (workspace_id, name, sku, length_value, width_value, height_value, dimension_unit) values (current_setting('tap.ws_a')::uuid, 'inch product', 'd-in', 10, 5, 2, 'in')$q$, 1, 'inch dimensions accepted');
select tap.ok((select length_mm = 254 and width_mm = 127 and height_mm = 50.8 from public.products where sku = 'd-in'), 'inches normalise exactly (25.4 mm)');
select tap.throws($q$insert into public.products (workspace_id, name, sku, category_id, subcategory_id) values (current_setting('tap.ws_a')::uuid, 'x', 'bs1', current_setting('tap.a_sega')::uuid, current_setting('tap.a_nes')::uuid)$q$, '23503', 'a subcategory must belong to the selected category');
select tap.throws($q$insert into public.products (workspace_id, name, sku, subcategory_id) values (current_setting('tap.ws_a')::uuid, 'x', 'bs2', current_setting('tap.a_nes')::uuid)$q$, '23514', 'a subcategory requires a category');
select tap.throws($q$insert into public.categories (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'NINTENDO')$q$, '23505', 'category names are unique per workspace, case-insensitively');
select tap.throws($q$insert into public.subcategories (workspace_id, category_id, name) select workspace_id, category_id, 'nes' from public.subcategories where id = current_setting('tap.a_nes')::uuid$q$, '23505', 'subcategory names are unique within a brand');
select tap.throws($q$insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_p_hdmi')::uuid, current_setting('tap.a_supplier')::uuid, -1)$q$, '23514', 'supplier cost cannot be negative');
select tap.throws($q$insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_p_hdmi')::uuid, current_setting('tap.a_supplier')::uuid, 1.00001)$q$, '23514', 'unit costs allow at most four decimals (no silent rounding)');
select tap.throws($q$insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_p_gen')::uuid, current_setting('tap.a_supplier')::uuid, 9)$q$, '23505', 'a product/supplier pair is unique');
select tap.ok((select count(distinct current_unit_cost) = 2 from public.supplier_products where product_id = current_setting('tap.a_p_gen')::uuid), 'one SKU carries two different supplier prices');
select tap.ok((select count(*) = 0 from public.suppliers where phone is not null and phone !~ '^[+0-9 ]+$'), 'phone numbers are stored as text (leading zeros and + survive)');
select tap.ok((select phone = '0769 8800 1122' from public.suppliers where id = current_setting('tap.a_supplier2')::uuid), 'supplier phone keeps its leading zero');

\echo '== concurrency token and workspace pinning'
select tap.affects($q$update public.suppliers set name = name || '!', row_version = 999 where id = current_setting('tap.a_supplier')::uuid$q$, 1, 'supplier updated');
select tap.ok((select row_version = 2 from public.suppliers where id = current_setting('tap.a_supplier')::uuid), 'row_version is server-controlled (old + 1), clients cannot set it');
select tap.throws($q$update public.suppliers set workspace_id = current_setting('tap.ws_b')::uuid where id = current_setting('tap.a_supplier')::uuid$q$, '23514', 'a record cannot be moved to another workspace');

\echo '== orders and lines'
do $$
declare ws uuid := current_setting('tap.ws_a')::uuid; o uuid; n text; st public.order_status;
begin
  insert into public.orders (workspace_id, order_date, supplier_id, production_days)
  values (ws, date '2026-12-01', current_setting('tap.a_supplier')::uuid, 10) returning id, order_number, status into o, n, st;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost)
  values (ws, o, current_setting('tap.a_p_gen')::uuid, 10, 1.5);
  if n <> 'PO-00002' then raise exception 'FAIL: expected PO-00002, got %', n; end if;
  if st <> 'in_production' then raise exception 'FAIL: default status should be in_production, got %', st; end if;
  perform set_config('tap.new_order', o::text, false);
  raise notice 'ok - new order gets the next server-generated number and defaults to In Production';
end $$;
select tap.ok((select product_name_snapshot = 'Wireless 6-Button Controller (Genesis / Mega Drive)' and sku_snapshot = 'BL-GEN-6B-BK'
                 from public.order_lines where order_id = current_setting('tap.new_order')::uuid), 'order line snapshots product name and SKU from the catalogue');
select tap.affects($q$update public.products set name = 'Renamed', sku = 'RENAMED-1' where id = current_setting('tap.a_p_gen')::uuid$q$, 1, 'catalogue product renamed');
select tap.ok((select sku_snapshot = 'BL-GEN-6B-BK' from public.order_lines where order_id = current_setting('tap.new_order')::uuid), 'historic line snapshots survive catalogue edits');
select tap.ok((select unit_cost = 1.5 from public.order_lines where order_id = current_setting('tap.new_order')::uuid), 'line unit cost is a snapshot, independent of supplier_products');
select tap.throws($q$insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, current_setting('tap.a_p_gen')::uuid, 1, 1)$q$, '23505', 'duplicate product on one order is rejected');
select tap.throws($q$insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, current_setting('tap.a_p_hdmi')::uuid, 0, 1)$q$, '23514', 'line quantity must be positive');
select tap.throws($q$insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, current_setting('tap.a_p_hdmi')::uuid, 1, -0.5)$q$, '23514', 'line unit cost cannot be negative');
select tap.throws($q$insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, current_setting('tap.b_p')::uuid, 1, 1)$q$, '23503', 'a line cannot use a product from another workspace');
select tap.throws($q$update public.orders set order_number = 'PO-99999' where id = current_setting('tap.new_order')::uuid$q$, '23514', 'order number is immutable');
select tap.throws($q$update public.orders set supplier_id = current_setting('tap.a_supplier2')::uuid where id = current_setting('tap.new_order')::uuid$q$, '23514', 'order supplier is fixed after creation');
select tap.throws($q$insert into public.orders (workspace_id, order_date, supplier_id, production_days, idempotency_key) values (current_setting('tap.ws_a')::uuid, current_date, current_setting('tap.a_supplier')::uuid, 10, 'k1'), (current_setting('tap.ws_a')::uuid, current_date, current_setting('tap.a_supplier')::uuid, 10, 'k1')$q$, '23505', 'order idempotency key cannot create a duplicate');
do $$
begin
  begin
    insert into public.orders (workspace_id, order_date, supplier_id, production_days)
    values (current_setting('tap.ws_a')::uuid, current_date, current_setting('tap.a_supplier')::uuid, 10);
    set constraints all immediate;
    raise exception 'FAIL: an order without lines was accepted';
  exception when check_violation then
    raise notice 'ok - an order must have at least one line';
  end;
end $$;

\echo '== payments, locking, voiding, audit'
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'shipping', 120, current_date)$q$, '23514', 'a Shipping payment requires a freight method');
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'deposit', 120, current_date, 'express')$q$, '23514', 'only Shipping payments carry a freight method');
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'deposit', 0, current_date)$q$, '23514', 'payment amount must be positive');
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'deposit', 10.005, current_date)$q$, '23514', 'payment amounts allow two decimals only (no silent rounding)');
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'deposit', 10)$q$, '23502', 'payment date is required');
select tap.affects($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method, idempotency_key) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'shipping', 120, current_date, 'ocean_freight', 'pay-1')$q$, 1, 'a Shipping payment with Ocean Freight is accepted');
select tap.throws($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method, idempotency_key) values (current_setting('tap.ws_a')::uuid, current_setting('tap.new_order')::uuid, 'shipping', 120, current_date, 'ocean_freight', 'pay-1')$q$, '23505', 'retrying a payment with the same idempotency key creates no duplicate');
select tap.throws($q$delete from public.payments$q$, '23001', 'payments cannot be deleted');
select tap.throws($q$update public.payments set amount = 1 where id = current_setting('tap.a_pay')::uuid$q$, '23514', 'payment amounts are immutable (void and re-enter)');
select tap.throws($q$update public.payments set voided_at = now() where id = current_setting('tap.a_pay')::uuid$q$, '23514', 'a void requires a reason');

select tap.throws($q$insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, current_setting('tap.a_p_hdmi')::uuid, 1, 1)$q$, '23514', 'lines cannot be added after the first active payment');
select tap.throws($q$update public.order_lines set quantity = 1 where order_id = current_setting('tap.a_order')::uuid$q$, '23514', 'lines cannot be edited after the first active payment');
select tap.throws($q$delete from public.order_lines where order_id = current_setting('tap.a_order')::uuid$q$, '23514', 'lines cannot be deleted after the first active payment');
select tap.affects($q$update public.orders set status = 'canceled' where id = current_setting('tap.a_order')::uuid$q$, 1, 'status can still change after a payment (cancel)');
select tap.ok((select count(*) = 1 from public.payments where order_id = current_setting('tap.a_order')::uuid), 'canceling preserves the order''s payment history');

select set_config('app.actor_id', '11111111-1111-4111-8111-111111111111', true);
select tap.affects($q$update public.payments set void_reason = 'Entered against the wrong order' where id = current_setting('tap.a_pay')::uuid$q$, 1, 'a payment can be voided with a reason');
select tap.ok((select voided_at is not null and voided_by = '11111111-1111-4111-8111-111111111111' from public.payments where id = current_setting('tap.a_pay')::uuid), 'void time and actor are stamped by the server');
select tap.ok((select count(*) = 1 and bool_and((previous_values->>'amount')::numeric = 2104.5 and actor_id = '11111111-1111-4111-8111-111111111111'
                                                 and new_values->>'void_reason' = 'Entered against the wrong order')
                 from public.audit_events where record_id = current_setting('tap.a_pay')::uuid and action = 'payment_void'), 'void wrote an audit event with previous values and actor');
select tap.throws($q$update public.payments set void_reason = 'again' where id = current_setting('tap.a_pay')::uuid$q$, '23514', 'a voided payment cannot be changed again');
select tap.affects($q$update public.order_lines set quantity = 501 where order_id = current_setting('tap.a_order')::uuid and product_id = current_setting('tap.a_p_gen')::uuid$q$, 1, 'after the only payment is voided the lines unlock');
select tap.ok((select count(*) = 1 and bool_and((previous_values->>'quantity')::int = 500 and (new_values->>'quantity')::int = 501)
                 from public.audit_events where table_name = 'order_lines' and action = 'order_line_changed'), 'quantity change on an existing order is audited');
select tap.ok((select count(*) = 0 from public.audit_events where record_id = current_setting('tap.new_order')::uuid or table_name = 'order_lines' and action = 'order_line_added'), 'lines written in the order-creating transaction are not audited');

select tap.affects($q$update public.supplier_products set current_unit_cost = 8.1 where id = current_setting('tap.a_sp_gen')::uuid$q$, 1, 'supplier cost updated');
select tap.ok((select count(*) = 1 and bool_and((previous_values->>'current_unit_cost')::numeric = 8.4 and (new_values->>'current_unit_cost')::numeric = 8.1)
                 from public.audit_events where record_id = current_setting('tap.a_sp_gen')::uuid and action = 'supplier_cost_update'), 'supplier cost update is audited');
\echo '== freight charges and cycle time'
select tap.affects($q$insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 'ocean_freight', 80)$q$, 1, 'a second freight charge (Ocean Freight) can be added to the same order');
select tap.ok((select count(*) = 2 and sum(amount) = 120 and count(distinct method) = 2 from public.order_freight_charges where order_id = current_setting('tap.a_order')::uuid), 'an order carries several freight charges, one per method, and they sum to the shipping charge');
select tap.affects($q$update public.order_freight_charges set amount = 45 where order_id = current_setting('tap.a_order')::uuid and method = 'express'$q$, 1, 'a freight charge can be adjusted');
select tap.throws($q$insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 'express', -1)$q$, '23514', 'a freight charge cannot be negative');
select tap.throws($q$insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 'express', 10.005)$q$, '23514', 'freight charges allow two decimals only (no silent rounding)');
select tap.throws($q$insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 'sea', 1)$q$, '22P02', 'only Express or Ocean Freight are accepted as methods');
select tap.affects($q$insert into public.order_freight_charges (workspace_id, order_id, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.a_order')::uuid, 0)$q$, 1, 'an explicit zero freight charge with no method is accepted');
select tap.affects($q$delete from public.order_freight_charges where order_id = current_setting('tap.a_order')::uuid and amount = 0$q$, 1, 'a freight charge can be removed');
select tap.ok((select count(*) = 3 from public.audit_events where record_id = current_setting('tap.a_order')::uuid and action = 'freight_charge_added'), 'every added freight charge is audited');
select tap.ok((select count(*) = 1 and bool_and((previous_values->>'amount')::numeric = 40 and (new_values->>'amount')::numeric = 45) from public.audit_events where record_id = current_setting('tap.a_order')::uuid and action = 'freight_adjustment'), 'a freight adjustment is audited with previous and new values');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.a_order')::uuid and action = 'freight_charge_removed'), 'a removed freight charge is audited');
select tap.throws($q$insert into public.order_freight_charges (workspace_id, order_id, amount) values (current_setting('tap.ws_b')::uuid, current_setting('tap.a_order')::uuid, 5)$q$, '23503', 'a freight charge cannot point at another workspace''s order');
select tap.ok(not exists (select 1 from information_schema.columns where table_name = 'orders' and column_name in ('quoted_shipping_charge', 'freight_method')), 'the single-charge columns on orders are gone');

select tap.ok((select delivered_on is null and cycle_time_days is null from public.orders where id = current_setting('tap.a_order')::uuid), 'cycle time is blank before delivery');
select tap.affects($q$update public.orders set status = 'delivered' where id = current_setting('tap.a_order')::uuid$q$, 1, 'order marked Delivered');
select tap.ok((select delivered_on = (now() at time zone 'America/Chicago')::date and cycle_time_days = delivered_on - order_date and order_date = date '2026-11-12' from public.orders where id = current_setting('tap.a_order')::uuid), 'delivery date is set in the workspace time zone and cycle time is delivery date minus order date');
select tap.throws($q$update public.orders set delivered_on = date '2020-01-01' where id = current_setting('tap.a_order')::uuid$q$, '23514', 'the delivery date cannot be before the order date');
select tap.throws($q$update public.orders set delivered_on = (now() at time zone 'America/Chicago')::date + 1 where id = current_setting('tap.a_order')::uuid$q$, '23514', 'the delivery date cannot be in the future');
select tap.affects($q$update public.orders set delivered_on = date '2026-11-20' where id = current_setting('tap.a_order')::uuid$q$, 1, 'the delivery date is corrected');
select tap.ok((select delivered_on = date '2026-11-20' and cycle_time_days = 8 from public.orders where id = current_setting('tap.a_order')::uuid), 'the corrected date is kept and cycle time follows it');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.a_order')::uuid and action = 'delivery_date_change'), 'the correction is audited');
select tap.affects($q$update public.orders set status = 'shipped' where id = current_setting('tap.a_order')::uuid$q$, 1, 'order moved out of Delivered');
select tap.ok((select delivered_on is null and cycle_time_days is null from public.orders where id = current_setting('tap.a_order')::uuid), 'leaving Delivered clears the delivery date and cycle time');
select tap.affects($q$update public.orders set status = 'delivered', order_date = (now() at time zone 'America/Chicago')::date where id = current_setting('tap.a_order')::uuid$q$, 1, 'order delivered on its order date');
select tap.ok((select cycle_time_days = 0 from public.orders where id = current_setting('tap.a_order')::uuid), 'same-day delivery has a cycle time of 0 days');
\echo '== order notes (decision 288)'
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$update public.orders set notes = 'Call before shipping' where id = current_setting('tap.a_order')::uuid$q$, 1, 'the owner adds a note to an order');
select tap.affects($q$update public.orders set notes_important = true where id = current_setting('tap.a_order')::uuid$q$, 1, 'the owner flags the note as important');
select tap.ok((select bool_and(not notes_important) from public.suppliers) and (select bool_and(not notes_important) from public.products), 'supplier and product notes start unflagged');
select tap.throws($q$update public.orders set notes = repeat('x', 5001) where id = current_setting('tap.a_order')::uuid$q$, '23514', 'order notes are limited to 5,000 characters');
select tap.logout();
\echo '== cycle time from payments (decision 280)'
select tap.login('11111111-1111-4111-8111-111111111111');
select set_config('tap.hist', public.create_order((select supplier_id from public.orders where id = current_setting('tap.a_order')::uuid), date '2026-11-29', 10,
  jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.a_p_gen'), 'quantity', 1, 'unit_cost', '8.00')), '[]'::jsonb, null, null, 'pending')::text, false);
select tap.affects($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (current_setting('tap.ws_a')::uuid, current_setting('tap.hist')::uuid, 'deposit', 4, date '2026-11-29')$q$, 1, 'a backdated deposit');
select tap.ok((select cycle_started_on is null and production_done_on is null from public.orders where id = current_setting('tap.hist')::uuid), 'a Pending order still has no cycle');
select tap.affects($q$update public.orders set status = 'shipped' where id = current_setting('tap.hist')::uuid$q$, 1, 'the historic order is marked shipped');
select tap.ok((select cycle_started_on = date '2026-11-29' from public.orders where id = current_setting('tap.hist')::uuid), 'production starts on the first payment, not the day it was typed in');
select tap.affects($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method) values (current_setting('tap.ws_a')::uuid, current_setting('tap.hist')::uuid, 'shipping', 5, date '2026-12-13', 'express')$q$, 1, 'shipping paid');
select tap.ok((select production_done_on is null from public.orders where id = current_setting('tap.hist')::uuid) is false, 'marked Shipped, it already has a ready date');
select tap.ok((select production_done_on <> date '2026-12-13' from public.orders where id = current_setting('tap.hist')::uuid), 'a shipping payment alone does not set the ready date (decision 319)');
select tap.affects($q$update public.orders set ready_set_on = date '2026-12-13' where id = current_setting('tap.hist')::uuid$q$, 1, 'the person says when it was ready');
select tap.ok((select production_done_on = date '2026-12-13' and cycle_time_days is null from public.orders where id = current_setting('tap.hist')::uuid), 'the ready date ends production, not the cycle');
select tap.ok((select cycle_days = current_date - date '2026-11-29' from public.orders_list where id = current_setting('tap.hist')::uuid), 'the Orders list keeps counting until delivery');
select tap.affects($q$update public.orders set started_set_on = date '2026-11-30', ready_set_on = date '2026-12-10', arrival_set_on = date '2027-01-05' where id = current_setting('tap.hist')::uuid$q$, 1, 'the dates are corrected by hand');
select tap.ok((select cycle_started_on = date '2026-11-30' and production_done_on = date '2026-12-10' from public.orders where id = current_setting('tap.hist')::uuid), 'entered dates win over the payments');
select tap.ok((select arrival_set_on = date '2027-01-05' from public.orders_list where id = current_setting('tap.hist')::uuid), 'the Orders list carries the arrival date');
select tap.ok((select count(*) = 2 from public.audit_events where record_id = current_setting('tap.hist')::uuid and action = 'cycle_dates_change'), 'the date corrections are audited');
select tap.affects($q$update public.orders set started_set_on = null, ready_set_on = null, arrival_set_on = null where id = current_setting('tap.hist')::uuid$q$, 1, 'the entered dates are cleared');
select tap.ok((select cycle_started_on = date '2026-11-29' and production_done_on = shipped_marked_on from public.orders where id = current_setting('tap.hist')::uuid), 'the worked-out dates return');
select tap.affects($q$update public.payments set void_reason = 'typo' where order_id = current_setting('tap.hist')::uuid and type = 'shipping'$q$, 1, 'the shipping payment is voided');
select tap.ok((select production_done_on = (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date and cycle_time_days is null from public.orders where id = current_setting('tap.hist')::uuid), 'with no date entered, the day it was marked Shipped is the ready date');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.hist')::uuid$q$, 1, 'the order goes back to production');
select tap.ok((select production_done_on is null and shipped_marked_on is null from public.orders where id = current_setting('tap.hist')::uuid), 'which reopens production');
select tap.affects($q$update public.orders set arrival_set_on = date '2027-01-05' where id = current_setting('tap.hist')::uuid$q$, 1, 'an arrival date is typed');
select tap.ok((select arrival_typed_on = (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date from public.orders where id = current_setting('tap.hist')::uuid), 'the day it was typed is kept');
select tap.affects($q$update public.orders set arrival_set_on = null, status = 'shipped' where id = current_setting('tap.hist')::uuid$q$, 1, 'and it ships again');
select tap.affects($q$update public.orders set arrival_set_on = date '2027-01-09' where id = current_setting('tap.hist')::uuid$q$, 1, 'with a typed arrival');
select tap.affects($q$update public.orders set status = 'delivered' where id = current_setting('tap.hist')::uuid$q$, 1, 'it is delivered');
select tap.ok((select delivered_estimate_on = date '2027-01-09' from public.orders where id = current_setting('tap.hist')::uuid), 'the estimate it was judged against is saved');
select tap.affects($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method) values (current_setting('tap.ws_a')::uuid, current_setting('tap.hist')::uuid, 'shipping', 5, (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date + 1, 'express')$q$, 1, 'shipping is recorded with a later date');
select tap.ok((select production_done_on is null from public.orders where id = current_setting('tap.hist')::uuid) is false and (select production_done_on <= delivered_on from public.orders where id = current_setting('tap.hist')::uuid), 'the ready date does not pass the delivery');
select tap.affects($q$update public.orders set status = 'pending' where id = current_setting('tap.hist')::uuid$q$, 1, 'it is moved back to Pending');
select tap.ok((select delivered_estimate_on is null from public.orders where id = current_setting('tap.hist')::uuid), 'the saved estimate is dropped');
select tap.affects($q$update public.orders set status = 'shipped', arrival_set_on = null where id = current_setting('tap.hist')::uuid$q$, 1, 'and ships once more');
-- ---- Pending starts over (decision 306) ----
select tap.affects($q$update public.orders set status = 'pending' where id = current_setting('tap.hist')::uuid$q$, 1, 'a shipped order goes back to the draft state');
select tap.ok((select cycle_started_on is null and production_done_on is null and ready_set_on is null and arrival_set_on is null and restarted_at is not null from public.orders where id = current_setting('tap.hist')::uuid), 'its production dates are cleared');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.hist')::uuid$q$, 1, 'and goes into production again');
select tap.ok((select cycle_started_on = (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date and production_done_on is null from public.orders where id = current_setting('tap.hist')::uuid), 'it starts that day, and the earlier payments do not move it');

-- ---- ready is answered, not assumed (decisions 319-320) ----
select tap.affects($q$update public.orders set status = 'shipped', ready_set_on = date '2026-12-01' where id = current_setting('tap.hist')::uuid$q$, 1, 'shipped with a ready date');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.hist')::uuid$q$, 1, 'back to production');
select tap.ok((select ready_set_on is null and production_done_on is null from public.orders where id = current_setting('tap.hist')::uuid), 'going back to production clears the ready date');
select set_config('tap.late', public.create_order((select supplier_id from public.orders where id = current_setting('tap.a_order')::uuid), date '2026-11-02', 10,
  jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.a_p_gen'), 'quantity', 1, 'unit_cost', '8.00')), '[]'::jsonb, null, null, 'in_production')::text, false);
select tap.affects($q$update public.orders set status = 'delivered' where id = current_setting('tap.late')::uuid$q$, 1, 'delivered straight from production');
select tap.affects($q$update public.orders set delivered_on = date '2026-11-20' where id = current_setting('tap.late')::uuid$q$, 1, 'on an earlier day');
select tap.affects($q$insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (current_setting('tap.ws_a')::uuid, current_setting('tap.late')::uuid, 'deposit', 8, date '2026-11-30')$q$, 1, 'the deposit is paid after delivery');
select tap.ok((select cycle_started_on = date '2026-11-02' and cycle_time_days = 18 from public.orders where id = current_setting('tap.late')::uuid), 'a deposit paid after the fact does not start production');

-- ---- reopen and reship (decisions 322-323) ----
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.late')::uuid$q$, 1, 'back to production');
select tap.affects($q$update public.orders set ready_set_on = date '2026-11-10' where id = current_setting('tap.late')::uuid$q$, 1, 'a ready date');
select tap.affects($q$update public.orders set status = 'canceled' where id = current_setting('tap.late')::uuid$q$, 1, 'canceled');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.late')::uuid$q$, 1, 'reopened');
select tap.ok((select ready_set_on is null and production_done_on is null from public.orders where id = current_setting('tap.late')::uuid), 'reopening into production clears the ready date');
select tap.affects($q$update public.orders set status = 'delivered' where id = current_setting('tap.late')::uuid$q$, 1, 'delivered without ever shipping');
select tap.affects($q$update public.orders set status = 'shipped' where id = current_setting('tap.late')::uuid$q$, 1, 'back to Shipped');
select tap.ok((select shipped_marked_on = (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date and production_done_on = shipped_marked_on from public.orders where id = current_setting('tap.late')::uuid), 'it has a ready date');
select tap.affects($q$update public.orders set status = 'delivered' where id = current_setting('tap.late')::uuid$q$, 1, 'delivered again');
select tap.affects($q$update public.orders set delivered_on = date '2026-11-20' where id = current_setting('tap.late')::uuid$q$, 1, 'delivery corrected to before the deposit');
select tap.ok((select cycle_time_days = 18 and production_done_on = delivered_on from public.orders where id = current_setting('tap.late')::uuid), 'the deposit no longer starts production');

-- ---- a canceled draft never started (decision 324) ----
select set_config('tap.draft', public.create_order((select supplier_id from public.orders where id = current_setting('tap.a_order')::uuid), date '2026-11-02', 10,
  jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.a_p_gen'), 'quantity', 1, 'unit_cost', '8.00')), '[]'::jsonb, null, null, 'pending')::text, false);
select tap.affects($q$update public.orders set status = 'canceled' where id = current_setting('tap.draft')::uuid$q$, 1, 'a draft is canceled');
select tap.ok((select cycle_started_on is null from public.orders where id = current_setting('tap.draft')::uuid), 'it has no production start');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.draft')::uuid$q$, 1, 'and is reopened');
select tap.ok((select cycle_started_on = (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date from public.orders where id = current_setting('tap.draft')::uuid), 'production starts the day it is reopened');

-- ---- ready again, and passed arrivals stay (decision 300) ----
select tap.affects($q$update public.orders set status = 'in_production', ready_set_on = null, ready_reset_at = clock_timestamp() where id = current_setting('tap.hist')::uuid$q$, 1, 'back to production, no longer ready');
select tap.ok((select production_done_on is null from public.orders where id = current_setting('tap.hist')::uuid), 'no payment makes it ready again');
select tap.affects($q$update public.orders set status = 'shipped' where id = current_setting('tap.hist')::uuid$q$, 1, 'shipped once more');
select tap.affects($q$update public.orders set ready_set_on = date '2026-12-01' where id = current_setting('tap.hist')::uuid$q$, 1, 'ready long enough ago for its arrival to have passed');
select tap.affects($q$update public.suppliers set use_actual_shipping = false, default_ship_days = 3 where id = (select supplier_id from public.orders where id = current_setting('tap.hist')::uuid)$q$, 1, 'the supplier gets a default');
select tap.affects($q$update public.suppliers set default_ship_days = 9 where id = (select supplier_id from public.orders where id = current_setting('tap.hist')::uuid)$q$, 1, 'and then changes it');
select tap.ok((select days = 3 and ship_on = date '2026-12-01' from public.order_ship_freezes where order_id = current_setting('tap.hist')::uuid), 'the passed estimate keeps the days it had');
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.affects($q$delete from public.order_ship_freezes where order_id = current_setting('tap.hist')::uuid$q$, 0, 'another workspace cannot release it');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$delete from public.order_ship_freezes where order_id = current_setting('tap.hist')::uuid$q$, 1, 'a member can release it, to follow the new figure');
select tap.logout();

select tap.throws($q$update public.audit_events set action = 'edited'$q$, '23001', 'audit events cannot be edited');
select tap.throws($q$delete from public.audit_events$q$, '23001', 'audit events cannot be deleted');

\echo '== audit visibility across workspaces'
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.audit_events where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'B cannot read A''s audit trail');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok((select count(*) > 0 from public.audit_events), 'A''s owner can read A''s audit trail');
select tap.logout();

\echo '== workspace settings'
select tap.throws($q$update public.workspaces set currency = 'EUR' where id = current_setting('tap.ws_a')::uuid$q$, '23514', 'workspace currency is locked in Phase 1 (trigger, even for the service role)');
select tap.throws($q$insert into public.workspaces (name, timezone) values ('Bad TZ', 'Mars/Phobos')$q$, '23514', 'invalid time zone is rejected');
select tap.throws($q$insert into public.workspaces (name, currency) values ('Bad currency', 'usd')$q$, '23514', 'currency must be an upper-case ISO-style code');

\echo '== use for margin flag'
select set_config('tap.a_sp_gen2', (select id::text from public.supplier_products where workspace_id = current_setting('tap.ws_a')::uuid and product_id = current_setting('tap.a_p_gen')::uuid and supplier_id = current_setting('tap.a_supplier2')::uuid), false);
select tap.ok((select count(*) = 1 from public.supplier_products where product_id = current_setting('tap.a_p_hdmi')::uuid and use_for_margin), 'a product with one supplier price is flagged by default');
select tap.ok((select count(*) = 1 and bool_and(id = current_setting('tap.a_sp_gen')::uuid) from public.supplier_products where product_id = current_setting('tap.a_p_gen')::uuid and use_for_margin), 'a product with two supplier prices has exactly one flag, on the first');
select tap.affects($q$update public.supplier_products set use_for_margin = true where id = current_setting('tap.a_sp_gen2')::uuid$q$, 1, 'flag the second supplier price');
select tap.ok((select count(*) = 1 and bool_and(id = current_setting('tap.a_sp_gen2')::uuid) from public.supplier_products where product_id = current_setting('tap.a_p_gen')::uuid and use_for_margin), 'flagging one price clears the other');
select tap.ok((select count(*) >= 2 from public.audit_events where action = 'margin_flag_change'), 'flag changes are audited');
select tap.affects($q$update public.supplier_products set archived_at = now() where id = current_setting('tap.a_sp_gen2')::uuid$q$, 1, 'archive the flagged price');
select tap.ok((select not use_for_margin from public.supplier_products where id = current_setting('tap.a_sp_gen2')::uuid), 'archiving a price clears its flag');
select tap.affects($q$update public.supplier_products set use_for_margin = true where id = current_setting('tap.a_sp_gen2')::uuid$q$, 1, 'try to flag an archived price');
select tap.ok((select not use_for_margin from public.supplier_products where id = current_setting('tap.a_sp_gen2')::uuid), 'an archived price stays unflagged');
select tap.affects($q$update public.supplier_products set use_for_margin = true where id = current_setting('tap.a_sp_gen')::uuid$q$, 1, 'flag the remaining active price');
select tap.ok((select margin_flagged_at is not null and margin_flagged_at > now() - interval '1 minute' from public.supplier_products where id = current_setting('tap.a_sp_gen')::uuid), 'an explicit tick records when it was made');
select tap.ok((select margin_flagged_at is null from public.supplier_products where product_id = current_setting('tap.a_p_hdmi')::uuid and use_for_margin), 'a default flag records no tick time');
select tap.affects($q$update public.supplier_products set use_for_margin = false where id = current_setting('tap.a_sp_gen')::uuid$q$, 1, 'clear a flagged price (first half of ticking it again)');
select tap.ok((select not use_for_margin and margin_flagged_at is null from public.supplier_products where id = current_setting('tap.a_sp_gen')::uuid), 'clearing the flag also clears its tick time');
select tap.affects($q$update public.supplier_products set use_for_margin = true where id = current_setting('tap.a_sp_gen')::uuid$q$, 1, 'tick it again (second half)');
select tap.ok((select use_for_margin and margin_flagged_at is not null from public.supplier_products where id = current_setting('tap.a_sp_gen')::uuid), 'ticking it again records a fresh tick time');
select tap.throws($q$insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost, use_for_margin) select workspace_id, product_id, supplier_id, 1, true from public.supplier_products where id = current_setting('tap.a_sp_gen')::uuid$q$, '23505', 'duplicate supplier price is still rejected');

\echo '== production days and projected payments'
select tap.ok(public.add_business_days(date '2026-11-12', 20) = date '2026-12-10', 'Thu Nov 12 + 20 business days = Thu Dec 10');
select tap.ok(public.add_business_days(date '2026-12-04', 1) = date '2026-12-07', 'Friday + 1 business day = Monday');
select tap.ok(public.add_business_days(date '2026-12-05', 1) = date '2026-12-07', 'Saturday + 1 business day = Monday');
select tap.ok(public.add_business_days(date '2026-12-07', 0) = date '2026-12-07', '0 business days = same day');
select tap.throws($q$select public.add_business_days(date '2026-12-07', -1)$q$, '22023', 'negative business days are rejected');
select tap.throws($q$insert into public.orders (workspace_id, order_date, supplier_id) values (current_setting('tap.ws_a')::uuid, current_date, current_setting('tap.a_supplier')::uuid)$q$, '23502', 'production days are required');
select tap.throws($q$insert into public.orders (workspace_id, order_date, supplier_id, production_days) values (current_setting('tap.ws_a')::uuid, current_date, current_setting('tap.a_supplier')::uuid, 0)$q$, '23514', 'production days must be at least 1');
select tap.throws($q$insert into public.orders (workspace_id, order_date, supplier_id, production_days) values (current_setting('tap.ws_a')::uuid, current_date, current_setting('tap.a_supplier')::uuid, 366)$q$, '23514', 'production days are capped at 365');
do $$
declare ws uuid := current_setting('tap.ws_a')::uuid; o uuid;
begin
  insert into public.orders (workspace_id, order_date, supplier_id, production_days)
  values (ws, date '2026-11-12', current_setting('tap.a_supplier')::uuid, 20) returning id into o;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost)
  values (ws, o, current_setting('tap.a_p_hdmi')::uuid, 100, 10.0000);                       -- subtotal 1,000.00
  insert into public.payments (workspace_id, order_id, type, amount, payment_date) values (ws, o, 'deposit', 250.00, date '2026-11-13');
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method) values (ws, o, 'shipping', 40.00, date '2026-11-14', 'express');
  update public.orders set ready_set_on = date '2026-11-14' where id = o;
  perform set_config('tap.proj_order', o::text, false);
end $$;
select tap.ok((select production_ends_on = date '2026-12-11' from public.orders where id = current_setting('tap.proj_order')::uuid), 'estimated ready date is counted in production days from the deposit (decision 287)');
select tap.ok((select balance_due = 750.00 and due_on = date '2026-11-14' and product_subtotal = 1000.00 and product_paid = 250.00 from public.projected_payments where order_id = current_setting('tap.proj_order')::uuid), 'projection: product subtotal minus deposit, shipping payment excluded, due on the day it was ready');
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$update public.orders set production_days = 25 where id = current_setting('tap.proj_order')::uuid$q$, 1, 'owner can change production days');
select tap.ok((select production_ends_on = public.add_business_days(date '2026-11-13', 25) from public.orders where id = current_setting('tap.proj_order')::uuid), 'estimated ready date follows the new production days');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.proj_order')::uuid and action = 'production_days_change'), 'production day change is audited');
select tap.ok((select due_on = date '2026-11-14' from public.projected_payments where order_id = current_setting('tap.proj_order')::uuid), 'a ready order stays due on its ready date');
select tap.affects($q$update public.orders set ready_set_on = null where id = current_setting('tap.proj_order')::uuid$q$, 1, 'the ready date is cleared');
select tap.ok((select due_on = greatest(public.add_business_days(date '2026-11-13', 25), (now() at time zone (select timezone from public.workspaces where id = current_setting('tap.ws_a')::uuid))::date) from public.projected_payments where order_id = current_setting('tap.proj_order')::uuid), 'not ready: due on the estimated ship date, or today once that has passed');
-- Order date changes are audited (backlog 50, decision 143). The date is put back afterwards so the checks below see what they expect.
select set_config('tap.proj_odate', (select order_date::text from public.orders where id = current_setting('tap.proj_order')::uuid), false);
select tap.affects($q$update public.orders set order_date = date '2026-11-02' where id = current_setting('tap.proj_order')::uuid$q$, 1, 'owner can change the order date');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.proj_order')::uuid and action = 'order_date_change'), 'order date change is audited');
select tap.ok((select previous_values->>'order_date' = current_setting('tap.proj_odate') and new_values->>'order_date' = '2026-11-02' from public.audit_events where record_id = current_setting('tap.proj_order')::uuid and action = 'order_date_change'), 'the order date audit entry holds the old and the new date');
select tap.affects($q$update public.orders set order_date = date '2026-11-02' where id = current_setting('tap.proj_order')::uuid$q$, 1, 'saving the same order date again is allowed');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.proj_order')::uuid and action = 'order_date_change'), 'saving the same order date again adds no history entry');
select tap.affects($q$update public.orders set order_date = current_setting('tap.proj_odate')::date where id = current_setting('tap.proj_order')::uuid$q$, 1, 'the order date can be put back');
select tap.ok((select count(*) = 2 from public.audit_events where record_id = current_setting('tap.proj_order')::uuid and action = 'order_date_change'), 'putting it back is audited too');
select tap.affects($q$update public.orders set tracking_url = 'https://www.carrier.example/track?id=123' where id = current_setting('tap.proj_order')::uuid$q$, 1, 'owner can set a tracking URL');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.proj_order')::uuid and action = 'tracking_url_change'), 'tracking URL change is audited');
select tap.throws($q$update public.orders set tracking_url = 'javascript:alert(1)' where id = current_setting('tap.proj_order')::uuid$q$, '23514', 'tracking URL must be an http or https link');
select tap.throws($q$update public.orders set tracking_url = 'https://a.example/has space' where id = current_setting('tap.proj_order')::uuid$q$, '23514', 'tracking URL cannot contain spaces');
select tap.affects($q$update public.orders set tracking_url = null where id = current_setting('tap.proj_order')::uuid$q$, 1, 'tracking URL can be removed');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.projected_payments where order_id = current_setting('tap.proj_order')::uuid$q$, 0, 'workspace B cannot see workspace A''s projected payments');
select tap.ok((select bool_and(workspace_id = current_setting('tap.ws_b')::uuid) from public.projected_payments), 'every projected payment visible to B belongs to B');
select tap.logout();
select tap.affects($q$update public.orders set status = 'canceled' where id = current_setting('tap.proj_order')::uuid$q$, 1, 'cancel the projection order');
select tap.count_is($q$select 1 from public.projected_payments where order_id = current_setting('tap.proj_order')::uuid$q$, 0, 'canceled orders drop out of the projection');

-- ------------------------------------------------------------------ inventory receiving (decisions 44-49)
select tap.logout();
do $$
declare
  ws constant uuid := current_setting('tap.ws_a')::uuid;
  wsb constant uuid := current_setting('tap.ws_b')::uuid;
  v_sup uuid := current_setting('tap.a_supplier')::uuid;
  p_gen uuid; p_snes uuid; p_ps2 uuid; p_b uuid; o1 uuid; o2 uuid; o3 uuid; o4 uuid; ob uuid;
begin
  p_gen := current_setting('tap.a_p_gen')::uuid;   -- renamed earlier in this file, so look it up by id
  select id into p_snes from public.products where workspace_id = ws and sku = 'BL-SNES-USB';
  select id into p_ps2  from public.products where workspace_id = ws and sku = 'BL-PS2-MC8';
  select id into p_b    from public.products where workspace_id = wsb and sku = 'BL-GEN-6B-BK';
  -- o1: delivered, gen + snes.  o2: still in production.  o3: delivered, gen only.  o4: delivered, snes (restock later)
  insert into public.orders (workspace_id, order_date, supplier_id, status, production_days) values (ws, date '2026-09-01', v_sup, 'delivered', 20) returning id into o1;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, o1, p_gen, 300, 8.4), (ws, o1, p_snes, 200, 5.25);
  insert into public.orders (workspace_id, order_date, supplier_id, status, production_days) values (ws, date '2026-09-02', v_sup, 'in_production', 20) returning id into o2;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, o2, p_gen, 100, 8.4);
  insert into public.orders (workspace_id, order_date, supplier_id, status, production_days) values (ws, date '2026-09-03', v_sup, 'delivered', 20) returning id into o3;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, o3, p_gen, 50, 8.4);
  insert into public.orders (workspace_id, order_date, supplier_id, status, production_days) values (ws, date '2026-09-04', v_sup, 'delivered', 20) returning id into o4;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, o4, p_snes, 80, 5.25);
  insert into public.orders (workspace_id, order_date, supplier_id, status, production_days)
    values (wsb, date '2026-09-01', (select id from public.suppliers where workspace_id = wsb limit 1), 'delivered', 20) returning id into ob;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (wsb, ob, p_b, 10, 10.0);
  perform set_config('tap.inv_gen', p_gen::text, false);   perform set_config('tap.inv_snes', p_snes::text, false);
  perform set_config('tap.inv_ps2', p_ps2::text, false);   perform set_config('tap.inv_pb', p_b::text, false);
  perform set_config('tap.inv_o1', o1::text, false);       perform set_config('tap.inv_o2', o2::text, false);
  perform set_config('tap.inv_o3', o3::text, false);       perform set_config('tap.inv_o4', o4::text, false);
  perform set_config('tap.inv_ob', ob::text, false);
end $$;

select tap.ok((select stock_status = 'none' and cartons_on_hand = 0 and not needs_reorder from public.inventory_levels where product_id = current_setting('tap.inv_gen')::uuid), 'a product that was never stocked shows status none');

-- A member receives the delivered order.
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o2')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 1)))$q$, '23514', 'an order that is not delivered cannot be received');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, '[]'::jsonb)$q$, '23514', 'a receipt needs at least one product');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, '{"a":1}'::jsonb)$q$, '23514', 'receipt lines must be an array');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 0)))$q$, '23514', 'zero cartons is rejected');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 10000)))$q$, '23514', 'more than 9999 cartons is rejected');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 1.5)))$q$, '23514', 'fractional cartons are rejected');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(jsonb_build_object('product_id', 'not-a-uuid', 'cartons', 1)))$q$, '23514', 'a malformed product id is rejected');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 1), jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 2)))$q$, '23514', 'a product can appear only once per receipt');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o3')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 1), jsonb_build_object('product_id', current_setting('tap.inv_ps2'), 'cartons', 1)))$q$, '23514', 'a product that is not on the order cannot be received');
select tap.count_is($q$select 1 from public.inventory_receipts where order_id = current_setting('tap.inv_o3')::uuid$q$, 0, 'a rejected receipt leaves nothing behind (all or nothing)');
select tap.count_is($q$select 1 from public.inventory_events$q$, 0, 'no inventory events exist after the rejected attempts');
select set_config('tap.rc1', public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(
  jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 3),
  jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'cartons', 2)))::text, false);
select tap.ok((select receipt_number = 'RCV-00001' and total_cartons = 5 and product_count = 2 and photos_missing = 5 from public.inventory_receipt_summaries where receipt_id = current_setting('tap.rc1')::uuid), 'receipt gets RCV-00001, 5 cartons over 2 products, 5 photos still missing');
select tap.ok((select cartons_on_hand = 3 and stock_status = 'ok' and not needs_reorder from public.inventory_levels where product_id = current_setting('tap.inv_gen')::uuid), 'receiving adds cartons on hand (3)');
select tap.ok((select cartons_on_hand = 2 and stock_status = 'ok' from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'receiving adds cartons on hand (2)');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.rc1')::uuid and action = 'inventory_receive'), 'the receipt is audited');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o1')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 1)))$q$, '23505', 'an order can only be received once');

-- Clients cannot write the tables directly.
select tap.throws($q$insert into public.inventory_events (workspace_id, product_id, event_type, cartons) values (current_setting('tap.ws_a')::uuid, current_setting('tap.inv_gen')::uuid, 'break', 1)$q$, '42501', 'clients cannot insert inventory events directly');
select tap.throws($q$update public.inventory_receipt_lines set cartons = 99$q$, '42501', 'clients cannot edit receipt lines');
select tap.throws($q$delete from public.inventory_receipts$q$, '42501', 'clients cannot delete receipts');

-- Break carton and the reorder signal.
select set_config('tap.ev_a', (public.break_carton(current_setting('tap.inv_snes')::uuid))->>'event_id', false);
select tap.ok((select cartons_on_hand = 1 and needs_reorder and stock_status = 'reorder' from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'a break that leaves 1 carton flags the product to reorder');
select tap.ok((select needs_reorder = false and cartons_on_hand = 3 from public.inventory_levels where product_id = current_setting('tap.inv_gen')::uuid), 'other products are unaffected');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.inv_snes')::uuid and action = 'carton_break'), 'the break is audited');
select tap.ok((public.undo_carton_break(current_setting('tap.ev_a')::uuid))->>'cartons_on_hand' = '2', 'undoing the break puts the carton back');
select tap.ok((select cartons_on_hand = 2 and not needs_reorder and stock_status = 'ok' from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'undo clears the reorder flag');
select tap.throws($q$select public.undo_carton_break(current_setting('tap.ev_a')::uuid)$q$, '23514', 'a break can only be undone once');
select set_config('tap.ev_b', (public.break_carton(current_setting('tap.inv_snes')::uuid))->>'event_id', false);
select set_config('tap.ev_c', (public.break_carton(current_setting('tap.inv_snes')::uuid))->>'event_id', false);
select tap.ok((select cartons_on_hand = 0 and needs_reorder and stock_status = 'out' from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'breaking the last carton shows out of stock and needs reorder');
select tap.throws($q$select public.break_carton(current_setting('tap.inv_snes')::uuid)$q$, '23514', 'cannot break a carton when none are on hand');
select tap.throws($q$select public.undo_carton_break(current_setting('tap.ev_b')::uuid)$q$, '23514', 'only the most recent break can be undone');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.throws($q$select public.undo_carton_break(current_setting('tap.ev_c')::uuid)$q$, '23514', 'you cannot undo a break made by someone else');
select tap.logout();

-- Restocking clears the flag.
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok(public.receive_inventory(current_setting('tap.inv_o4')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'cartons', 4))) is not null, 'a second delivered order can be received');
select tap.ok((select cartons_on_hand = 4 and not needs_reorder and stock_status = 'ok' from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'receiving more cartons clears the reorder flag');
select tap.logout();

-- Set cartons on hand (decision 134): a typed count is logged as an adjustment event.
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 10))->>'previous' = '4', 'setting the count reports the previous count');
select tap.ok((select cartons_on_hand = 10 and stock_status = 'ok' and not needs_reorder from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'setting 10 raises cartons on hand to 10');
select tap.ok((select count(*) = 1 and min(cartons) = 6 from public.inventory_events where product_id = current_setting('tap.inv_snes')::uuid and event_type::text = 'adjust_up'), 'raising the count logs one adjust_up event for the difference (6)');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 10))->>'changed' = 'false', 'entering the same number changes nothing');
select tap.count_is($q$select 1 from public.inventory_events where product_id = current_setting('tap.inv_snes')::uuid and event_type::text like 'adjust%'$q$, 1, 'the unchanged count added no event');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 1))->>'needs_reorder' = 'true', 'lowering the count to 1 reports reorder');
select tap.ok((select cartons_on_hand = 1 and needs_reorder and stock_status = 'reorder' from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'a count of 1 flags the product to reorder');
select tap.ok((select min(cartons) = 9 from public.inventory_events where product_id = current_setting('tap.inv_snes')::uuid and event_type::text = 'adjust_down'), 'lowering the count logs one adjust_down event for the difference (9)');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 0))->>'cartons_on_hand' = '0', 'a count can be set to zero');
select tap.ok((select stock_status = 'out' and needs_reorder from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'a count of 0 shows out of stock');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 3))->>'cartons_on_hand' = '3', 'the count can be raised again');
select tap.ok((select stock_status = 'ok' and not needs_reorder from public.inventory_levels where product_id = current_setting('tap.inv_snes')::uuid), 'a count of 3 clears the reorder flag');
select tap.ok((public.break_carton(current_setting('tap.inv_snes')::uuid))->>'cartons_on_hand' = '2', 'a break counts the adjusted cartons (3 - 1 = 2)');
select set_config('tap.ev_d', (public.break_carton(current_setting('tap.inv_snes')::uuid))->>'event_id', false);
select public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 7);
select tap.throws($q$select public.undo_carton_break(current_setting('tap.ev_d')::uuid)$q$, '23514', 'a break cannot be undone after a newer count change');
-- a product that was never stocked
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_ps2')::uuid, 0))->>'changed' = 'false', 'a count of 0 on a never-stocked product changes nothing');
select tap.ok((select stock_status = 'none' from public.inventory_levels where product_id = current_setting('tap.inv_ps2')::uuid), 'it still shows no stock recorded');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_ps2')::uuid, 5))->>'cartons_on_hand' = '5', 'opening stock can be entered for a never-stocked product');
select tap.ok((select cartons_on_hand = 5 and stock_status = 'ok' from public.inventory_levels where product_id = current_setting('tap.inv_ps2')::uuid), 'opening stock of 5 shows in stock');
select tap.throws($q$select public.set_cartons_on_hand(current_setting('tap.inv_ps2')::uuid, -1)$q$, '23514', 'a negative count is rejected');
select tap.throws($q$select public.set_cartons_on_hand(current_setting('tap.inv_ps2')::uuid, 10000)$q$, '23514', 'more than 9999 cartons is rejected');
select tap.throws($q$select public.set_cartons_on_hand(current_setting('tap.inv_ps2')::uuid, null)$q$, '23514', 'a missing count is rejected');
select tap.throws($q$select public.set_cartons_on_hand('00000000-0000-4000-8000-000000000000', 1)$q$, 'P0002', 'an unknown product is rejected');
select tap.ok((select count(*) = 5 from public.audit_events where record_id = current_setting('tap.inv_snes')::uuid and action = 'carton_count_set'), 'each count change is audited, a repeat is not (5 changes)');
select tap.ok(exists (select 1 from public.audit_events where record_id = current_setting('tap.inv_snes')::uuid and action = 'carton_count_set' and (previous_values->>'cartons_on_hand')::int = 4 and (new_values->>'cartons_on_hand')::int = 10), 'the audit entry keeps the old and new count');
select tap.logout();
-- a total above 9999 (several receipts) is brought down in more than one event
insert into public.inventory_events (workspace_id, product_id, event_type, cartons)
  select current_setting('tap.ws_a')::uuid, current_setting('tap.inv_gen')::uuid, 'adjust_up', 9999 from generate_series(1, 2);
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok((public.set_cartons_on_hand(current_setting('tap.inv_gen')::uuid, 0))->>'previous' = '20001', 'a very large count (20001) is read back correctly');
select tap.ok((select cartons_on_hand = 0 from public.inventory_levels where product_id = current_setting('tap.inv_gen')::uuid), 'and brought to zero in one go');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 1)$q$, 'P0002', 'a person outside the workspace cannot set the count');
select tap.logout();
select tap.throws($q$select public.set_cartons_on_hand(current_setting('tap.inv_snes')::uuid, 1)$q$, '42501', 'signed-out callers cannot set the count');

-- Photos (rows are written by the server) and their storage access.
do $$
declare ws constant uuid := current_setting('tap.ws_a')::uuid; v_line uuid; v_path text;
begin
  select l.id into v_line from public.inventory_receipt_lines l where l.receipt_id = current_setting('tap.rc1')::uuid and l.product_id = current_setting('tap.inv_gen')::uuid;
  perform set_config('tap.rl_gen', v_line::text, false);
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes)
    select ws, v_line, ws || '/receipts/' || current_setting('tap.rc1') || '/photo' || g || '.jpg', 'image/jpeg', 120000 from generate_series(1, 2) g;
  v_path := ws || '/receipts/' || current_setting('tap.rc1') || '/photo1.jpg';
  insert into storage.objects (bucket_id, name) values ('workspace-files', v_path);
  perform set_config('tap.photo_path', v_path, false);
end $$;
select tap.ok((select photos_missing = 3 from public.inventory_receipt_summaries where receipt_id = current_setting('tap.rc1')::uuid), 'photos missing = cartons minus photos per product (1 + 2 = 3)');
select tap.throws($q$insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes) values (current_setting('tap.ws_a')::uuid, current_setting('tap.rl_gen')::uuid, 'other-folder/x.jpg', 'image/jpeg', 10)$q$, '23514', 'a photo path must sit inside its workspace receipts folder');
select tap.throws($q$insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes) values (current_setting('tap.ws_a')::uuid, current_setting('tap.rl_gen')::uuid, current_setting('tap.ws_a') || '/receipts/x/a.gif', 'image/gif', 10)$q$, '23514', 'only photo content types are accepted');
select tap.throws($q$insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes)
  select current_setting('tap.ws_a')::uuid, current_setting('tap.rl_gen')::uuid, current_setting('tap.ws_a') || '/receipts/x/many' || g || '.jpg', 'image/jpeg', 10 from generate_series(1, 39) g$q$, '23514', 'at most 40 photos per product on a receipt');
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.count_is($q$select 1 from storage.objects where name = current_setting('tap.photo_path')$q$, 1, 'a member can read a photo of their own workspace');
select tap.count_is($q$select 1 from public.inventory_receipt_photos$q$, 2, 'a member sees the photo rows');
select tap.logout();

-- History cannot be rewritten, even by a privileged role.
select tap.throws($q$update public.inventory_events set cartons = 9 where event_type = 'receive'$q$, '23001', 'receive events cannot be edited');
select tap.throws($q$delete from public.inventory_events$q$, '23001', 'events cannot be deleted');
select tap.throws($q$update public.inventory_receipts set order_id = order_id$q$, '23001', 'receipts cannot be edited');
select tap.throws($q$delete from public.inventory_receipt_lines$q$, '23001', 'receipt lines cannot be deleted');

-- Tenant isolation.
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.inventory_receipts$q$, 0, 'workspace B sees none of A''s receipts');
select tap.count_is($q$select 1 from public.inventory_events$q$, 0, 'workspace B sees none of A''s carton events');
select tap.count_is($q$select 1 from public.inventory_receipt_photos$q$, 0, 'workspace B sees none of A''s photo rows');
select tap.count_is($q$select 1 from storage.objects where name = current_setting('tap.photo_path')$q$, 0, 'workspace B cannot read A''s photo bytes');
select tap.ok((select bool_and(workspace_id = current_setting('tap.ws_b')::uuid) from public.inventory_levels), 'every inventory level visible to B belongs to B');
select tap.throws($q$select public.receive_inventory(current_setting('tap.inv_o3')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_gen'), 'cartons', 1)))$q$, 'P0002', 'B cannot receive A''s order');
select tap.throws($q$select public.break_carton(current_setting('tap.inv_gen')::uuid)$q$, 'P0002', 'B cannot break A''s cartons');
select tap.throws($q$select public.undo_carton_break(current_setting('tap.ev_c')::uuid)$q$, 'P0002', 'B cannot undo A''s break');
select tap.ok(public.receive_inventory(current_setting('tap.inv_ob')::uuid, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_pb'), 'cartons', 2))) is not null, 'B can receive its own delivered order');
select tap.ok((select receipt_number = 'RCV-00001' from public.inventory_receipts), 'receipt numbers are counted per workspace');
select tap.logout();

select tap.login_anon();
select tap.throws($q$select public.break_carton(current_setting('tap.inv_gen')::uuid)$q$, '42501', 'anon cannot call break_carton');
select tap.throws($q$select count(*) from public.inventory_events$q$, '42501', 'anon cannot read inventory events');
select tap.logout();

-- ------------------------------------------------------------------ self-service workspace creation
insert into auth.users (id, aud, role, email, created_at, updated_at) values ('44444444-4444-4444-8444-444444444444', 'authenticated', 'authenticated', 'newbie@example.test', now(), now());
select tap.login('44444444-4444-4444-8444-444444444444');
select tap.throws($q$select public.create_workspace('   ')$q$, '23514', 'workspace name cannot be blank');
select tap.throws($q$select public.create_workspace('Shop', 'usd')$q$, '23514', 'currency must be a 3-letter upper-case code');
select tap.throws($q$select public.create_workspace('Shop', 'USD', 'Mars/Olympus')$q$, '23514', 'time zone must be a real one');
select set_config('tap.new_ws', public.create_workspace('  New Shop  ', 'CAD', 'America/Toronto')::text, false);
select tap.ok((select name = 'New Shop' and currency = 'CAD' and timezone = 'America/Toronto' from public.workspaces where id = current_setting('tap.new_ws')::uuid), 'create_workspace stores trimmed name, currency and time zone');
select tap.ok((select role = 'owner' from public.workspace_members where workspace_id = current_setting('tap.new_ws')::uuid and user_id = '44444444-4444-4444-8444-444444444444'), 'the creator becomes Owner');
select tap.ok((select count(*) = 3 from public.categories where workspace_id = current_setting('tap.new_ws')::uuid), 'default categories are seeded');
select tap.count_is($q$select 1 from public.workspaces$q$, 1, 'the new user sees only their own workspace');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.create_workspace('Anon Shop')$q$, '42501', 'anon cannot create a workspace');
select tap.logout();

-- ------------------------------------------------------------------ create_order
select tap.logout();
do $$
declare wsa constant uuid := current_setting('tap.ws_a')::uuid; wsb constant uuid := current_setting('tap.ws_b')::uuid; v_arch uuid;
begin
  insert into public.suppliers (workspace_id, name, archived_at) values (wsa, 'Archived Co', now()) returning id into v_arch;
  perform set_config('tap.sup_arch', v_arch::text, false);
  perform set_config('tap.sup_b', (select id::text from public.suppliers where workspace_id = wsb limit 1), false);
end $$;
select tap.login('22222222-2222-4222-8222-222222222222');
select set_config('tap.co1', public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30,
  jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 300, 'unit_cost', 8.4),
                    jsonb_build_object('product_id', current_setting('tap.inv_ps2'), 'quantity', 120, 'unit_cost', 5.25)),
  jsonb_build_array(jsonb_build_object('method', 'express', 'amount', 120.5)), ' INV-77 ', 'key-co-1')::text, false);
select tap.ok((select status = 'in_production' and order_number ~ '^PO-[0-9]{5}$' and supplier_invoice_number = 'INV-77' and production_days = 30 from public.orders where id = current_setting('tap.co1')::uuid), 'create_order saves the order, trimmed invoice number and a PO number');
select tap.ok((select count(*) = 2 and bool_and(product_name_snapshot is not null and sku_snapshot is not null) from public.order_lines where order_id = current_setting('tap.co1')::uuid), 'both lines are saved with product snapshots');
select tap.ok((select count(*) = 1 and sum(amount) = 120.5 and min(method::text) = 'express' from public.order_freight_charges where order_id = current_setting('tap.co1')::uuid), 'the freight charge is saved');
select tap.ok(public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1)), '[]'::jsonb, null, 'key-co-1') = current_setting('tap.co1')::uuid, 'the same idempotency key returns the same order');
select tap.count_is($q$select 1 from public.orders where idempotency_key = 'key-co-1'$q$, 1, 'a repeated submit does not create a second order');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, '[]'::jsonb)$q$, '23514', 'an order needs at least one line');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 0, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1)))$q$, '23514', 'production days must be 1 or more');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 0, 'unit_cost', 1)))$q$, '23514', 'quantity must be at least 1');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1.23456)))$q$, '23514', 'unit cost allows at most 4 decimals');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1), jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 2, 'unit_cost', 1)))$q$, '23514', 'a product can appear only once on an order');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1)), jsonb_build_array(jsonb_build_object('method', 'rocket', 'amount', 5)))$q$, '23514', 'freight method must be express or ocean freight');
select tap.throws($q$select public.create_order(current_setting('tap.sup_arch')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1)))$q$, 'P0002', 'an archived supplier cannot be used for a new order');
select tap.throws($q$select public.create_order(current_setting('tap.sup_b')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1)))$q$, 'P0002', 'another workspace''s supplier cannot be used');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_pb'), 'quantity', 1, 'unit_cost', 1)))$q$, '23503', 'another workspace''s product cannot be put on an order');
select tap.count_is($q$select 1 from public.orders where supplier_invoice_number is null and created_at > now() - interval '1 minute' and workspace_id = current_setting('tap.ws_a')::uuid and id <> current_setting('tap.co1')::uuid and production_days = 30 and order_date = date '2026-12-01'$q$, 0, 'failed attempts leave no half-created orders behind');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 1, 'unit_cost', 1)))$q$, 'P0002', 'B cannot create an order with A''s supplier');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-01', 30, '[]'::jsonb)$q$, '42501', 'anon cannot create orders');
select tap.logout();

\echo '== storage upload policy'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/' || gen_random_uuid() || '/photo.jpg')$q$, 1, 'a member can upload into their own workspace folder');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_b') || '/' || gen_random_uuid() || '/photo.jpg')$q$, '42501', 'a member cannot upload into another workspace''s folder');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', 'not-a-uuid/' || gen_random_uuid() || '/photo.jpg')$q$, '42501', 'a folder that is not a workspace id is refused');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('other-bucket', current_setting('tap.ws_a') || '/x/photo.jpg')$q$, '42501', 'the policy covers only the workspace-files bucket');
select tap.logout();
select tap.login_anon();
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/' || gen_random_uuid() || '/photo.jpg')$q$, '42501', 'anon cannot upload');
select tap.logout();

\echo '== order documents'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, order_id, document_type) values (current_setting('tap.ws_a')::uuid, 'order_document', current_setting('tap.ws_a') || '/doc00001-0000-4000-8000-000000000001/packing.pdf', 'packing.pdf', 'application/pdf', 500, current_setting('tap.a_order')::uuid, 'packing_list')$q$, 1, 'a member can attach a typed document to an order');
select tap.throws($q$insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, order_id, document_type) values (current_setting('tap.ws_a')::uuid, 'order_document', current_setting('tap.ws_a') || '/doc00001-0000-4000-8000-000000000002/x.pdf', 'x.pdf', 'application/pdf', 500, current_setting('tap.a_order')::uuid, 'selfie')$q$, '23514', 'an unknown document type is refused');
select tap.throws($q$insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, product_id, document_type) values (current_setting('tap.ws_a')::uuid, 'product_attachment', current_setting('tap.ws_a') || '/doc00001-0000-4000-8000-000000000003/x.pdf', 'x.pdf', 'application/pdf', 500, (select id from public.products where workspace_id = current_setting('tap.ws_a')::uuid limit 1), 'invoice')$q$, '23514', 'only order documents can carry a document type');
select tap.affects($q$update public.files set removed_at = now() where storage_path like '%/packing.pdf'$q$, 1, 'a member can remove a document from the list');
select tap.throws($q$update public.files set original_name = 'renamed.pdf' where storage_path like '%/packing.pdf'$q$, '42501', 'nothing but removed_at can be changed on a file');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.affects($q$update public.files set removed_at = null where storage_path like '%/packing.pdf'$q$, 0, 'another workspace cannot restore or change my document');
select tap.logout();
select tap.login_anon();
select tap.throws($q$update public.files set removed_at = now()$q$, '42501', 'anon cannot update files');
select tap.logout();

\echo '== carton photo capture'
select tap.login('22222222-2222-4222-8222-222222222222');
select set_config('tap.rl_snes', (select l.id::text from public.inventory_receipt_lines l where l.receipt_id = current_setting('tap.rc1')::uuid and l.product_id = current_setting('tap.inv_snes')::uuid), false);
select set_config('tap.cap', (public.create_capture_link(current_setting('tap.rl_snes')::uuid))->>'link', false);
select tap.ok(current_setting('tap.cap')::uuid is not null, 'a member can make a capture link for a receipt line');
select tap.throws($q$select public.create_capture_link(gen_random_uuid())$q$, 'P0002', 'a link for a line that does not exist is refused');
select tap.throws($q$select * from public.capture_links$q$, '42501', 'members cannot read the links table directly');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.create_capture_link(current_setting('tap.rl_snes')::uuid)$q$, 'P0002', 'another workspace cannot make a link for my line');
select tap.throws($q$select public.end_capture_links(current_setting('tap.rl_snes')::uuid)$q$, 'P0002', 'another workspace cannot end my links');
select tap.throws($q$select public.add_receipt_photo(current_setting('tap.rl_snes')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/aaaaaaaa-0000-4000-8000-000000000009.jpg', 'image/jpeg', 10)$q$, 'P0002', 'another workspace cannot add a photo to my line');
select tap.logout();
select tap.login_anon();
select tap.ok((public.capture_info(current_setting('tap.cap')::uuid)->>'cartons')::integer = 2 and public.capture_info(current_setting('tap.cap')::uuid) ? 'product_name', 'a live link shows the product and carton count');
select tap.ok(public.capture_info(gen_random_uuid()) is null, 'an unknown link shows nothing');
select tap.throws($q$select * from public.capture_links$q$, '42501', 'anon cannot read the links table');
select tap.throws($q$select * from public.inventory_receipt_photos$q$, '42501', 'anon cannot read photo rows');
select tap.affects($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000001.jpg')$q$, 1, 'a phone can upload a photo into a live link''s folder');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || gen_random_uuid() || '/aaaaaaaa-0000-4000-8000-000000000002.jpg')$q$, '42501', 'a made-up link id cannot upload');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/aaaaaaaa-0000-4000-8000-000000000002.jpg')$q$, '42501', 'a path without a link cannot be uploaded anonymously');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_b') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000002.jpg')$q$, '42501', 'a link cannot be used in another workspace''s folder');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/not-a-photo.exe')$q$, '42501', 'a link only accepts photo file names');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('other-bucket', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000002.jpg')$q$, '42501', 'a link only works in the workspace-files bucket');
select tap.ok(public.capture_add_photo(current_setting('tap.cap')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000001.jpg', 'image/jpeg', 5000) = 1, 'a phone can register an uploaded photo (first photo on the line)');
select tap.throws($q$select public.capture_add_photo(current_setting('tap.cap')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000002.jpg', 'image/jpeg', 5000)$q$, '23514', 'a photo that was never uploaded cannot be registered');
select tap.throws($q$select public.capture_add_photo(gen_random_uuid(), current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000001.jpg', 'image/jpeg', 5000)$q$, '42501', 'registering with a different link is refused');
select tap.ok((public.capture_info(current_setting('tap.cap')::uuid)->>'photos')::integer = 1, 'the phone page counts the photos');
-- Backlog 9 (decision 217): the phone can take back a photo it sent, and only its own.
insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000005.jpg');
select tap.ok(public.capture_add_photo(current_setting('tap.cap')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000005.jpg', 'image/jpeg', 4000) = 2, 'the phone sends a second photo');
select tap.throws($q$select public.capture_remove_photo(gen_random_uuid(), current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000005.jpg')$q$, '42501', 'an unknown link cannot remove a photo');
select tap.throws($q$select public.capture_remove_photo(current_setting('tap.cap')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000009.jpg')$q$, 'P0002', 'a photo that was never registered cannot be removed');
select tap.ok(public.capture_remove_photo(current_setting('tap.cap')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000005.jpg') = 1, 'the phone removes its own photo and sees the count drop');
select tap.throws($q$select public.capture_remove_photo(current_setting('tap.cap')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000005.jpg')$q$, 'P0002', 'a photo cannot be removed twice');
select tap.ok((public.capture_info(current_setting('tap.cap')::uuid)->>'photos')::integer = 1, 'the removed photo no longer counts');
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.count_is($q$select 1 from storage.objects where name = current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000001.jpg'$q$, 1, 'a member can read a photo that a phone took');
insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/aaaaaaaa-0000-4000-8000-000000000003.jpg');
select tap.ok(public.add_receipt_photo(current_setting('tap.rl_snes')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/aaaaaaaa-0000-4000-8000-000000000003.jpg', 'image/jpeg', 7000) = 2, 'a member can register a photo uploaded from the computer');
select tap.throws($q$select public.add_receipt_photo(current_setting('tap.rl_snes')::uuid, current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/aaaaaaaa-0000-4000-8000-000000000004.jpg', 'image/jpeg', 7000)$q$, '23514', 'a member cannot register a photo that was not uploaded');
select tap.throws($q$select public.add_receipt_photo(current_setting('tap.rl_snes')::uuid, current_setting('tap.ws_b') || '/receipts/x/aaaaaaaa-0000-4000-8000-000000000004.jpg', 'image/jpeg', 7000)$q$, '23514', 'a member cannot register a path outside the receipt''s folder');
select public.end_capture_links(current_setting('tap.rl_snes')::uuid);
select tap.logout();
select tap.login_anon();
select tap.ok(public.capture_info(current_setting('tap.cap')::uuid) is null, 'an ended link shows nothing');
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap') || '/aaaaaaaa-0000-4000-8000-000000000005.jpg')$q$, '42501', 'an ended link cannot upload');
select tap.logout();
-- Expiry, and the per-link cap on uploads.
select set_config('tap.cap2', (select (public.create_capture_link(current_setting('tap.rl_snes')::uuid))->>'link' from (select tap.login('22222222-2222-4222-8222-222222222222')) x), false);
select tap.logout();
select tap.ok((select count(*) = 2 from public.capture_links where receipt_line_id = current_setting('tap.rl_snes')::uuid) and (select count(*) = 1 from public.capture_links where receipt_line_id = current_setting('tap.rl_snes')::uuid and revoked_at is null), 'a new link replaces the old one (one live link per line)');
insert into storage.objects (bucket_id, name) select 'workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap2') || '/' || gen_random_uuid() || '.jpg' from generate_series(1, 60);
select tap.login_anon();
select tap.throws($q$insert into storage.objects (bucket_id, name) values ('workspace-files', current_setting('tap.ws_a') || '/receipts/' || current_setting('tap.rc1') || '/' || current_setting('tap.cap2') || '/' || gen_random_uuid() || '.jpg')$q$, '42501', 'a link stops accepting uploads after 60 files');
select tap.logout();
update public.capture_links set expires_at = now() - interval '1 minute' where id = current_setting('tap.cap2')::uuid;
select tap.login_anon();
select tap.ok(public.capture_info(current_setting('tap.cap2')::uuid) is null, 'an expired link shows nothing');
select tap.logout();

\echo '== product attachments'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.files (workspace_id, purpose, storage_path, original_name, content_type, size_bytes, product_id) values (current_setting('tap.ws_a')::uuid, 'product_attachment', current_setting('tap.ws_a') || '/att00001-0000-4000-8000-000000000001/spec.pdf', 'spec.pdf', 'application/pdf', 900, (select id from public.products where workspace_id = current_setting('tap.ws_a')::uuid limit 1))$q$, 1, 'a member can attach a file to a product');
select tap.affects($q$update public.files set removed_at = now() where storage_path like '%/spec.pdf'$q$, 1, 'a member can remove a product attachment from the list');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.affects($q$update public.files set removed_at = null where storage_path like '%/spec.pdf'$q$, 0, 'another workspace cannot touch my product attachment');
select tap.count_is($q$select 1 from public.files where storage_path like '%/spec.pdf'$q$, 0, 'another workspace cannot see my product attachment');
select tap.logout();

\echo '== supplier contact photos'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.files (id, workspace_id, purpose, storage_path, original_name, content_type, size_bytes, supplier_id) values ('5a5a5a5a-0000-4000-8000-000000000001', current_setting('tap.ws_a')::uuid, 'supplier_contact_photo', current_setting('tap.ws_a') || '/5a5a5a5a-0000-4000-8000-000000000001/card.jpg', 'card.jpg', 'image/jpeg', 900, current_setting('tap.a_supplier')::uuid)$q$, 1, 'a member can add a contact photo file for a supplier');
select tap.affects($q$update public.suppliers set contact_photo_file_id = '5a5a5a5a-0000-4000-8000-000000000001' where id = current_setting('tap.a_supplier')::uuid$q$, 1, 'a member can set the supplier contact photo');
select tap.affects($q$update public.suppliers set contact_photo_file_id = null where id = current_setting('tap.a_supplier')::uuid$q$, 1, 'a member can clear the supplier contact photo');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.affects($q$update public.suppliers set contact_photo_file_id = '5a5a5a5a-0000-4000-8000-000000000001' where id = current_setting('tap.a_supplier')::uuid$q$, 0, 'another workspace cannot set my supplier''s photo');
select tap.logout();

\echo '== remove a carton photo'
select tap.login('22222222-2222-4222-8222-222222222222');
select set_config('tap.miss_before', (select photos_missing::text from public.inventory_receipt_summaries where receipt_id = current_setting('tap.rc1')::uuid), false);
select set_config('tap.rm_photo', (select id::text from public.inventory_receipt_photos where receipt_line_id = current_setting('tap.rl_snes')::uuid order by created_at limit 1), false);
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.remove_receipt_photo(current_setting('tap.rm_photo')::uuid)$q$, 'P0002', 'another workspace cannot remove my carton photo');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.remove_receipt_photo(current_setting('tap.rm_photo')::uuid)$q$, '42501', 'anon cannot remove a carton photo');
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok(public.remove_receipt_photo(current_setting('tap.rm_photo')::uuid) = 1, 'a member can remove a carton photo (one photo left on that line)');
select tap.ok((select photos_missing = current_setting('tap.miss_before')::integer + 1 from public.inventory_receipt_summaries where receipt_id = current_setting('tap.rc1')::uuid), 'a removed photo counts as missing again');
select tap.throws($q$select public.remove_receipt_photo(current_setting('tap.rm_photo')::uuid)$q$, 'P0002', 'a photo that is already removed cannot be removed again');
select tap.ok((select count(*) = 1 from public.audit_events where record_id = current_setting('tap.rm_photo')::uuid and action = 'receipt_photo_removed'), 'removing a carton photo is audited');
select tap.logout();
select tap.ok((select count(*) = 1 from storage.objects where name = (select storage_path from public.inventory_receipt_photos where id = current_setting('tap.rm_photo')::uuid)), 'the stored file is kept');

\echo '== workspace members and invites'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok((select count(*) = 2 from public.workspace_roster(current_setting('tap.ws_a')::uuid)), 'a member sees the roster with email addresses');
select tap.ok((select bool_and(email is not null) from public.workspace_roster(current_setting('tap.ws_a')::uuid)), 'every roster row has an email');
select tap.throws($q$select public.invite_member(current_setting('tap.ws_a')::uuid, 'new.person@example.test')$q$, '42501', 'a Member cannot invite');
select tap.throws($q$select * from public.workspace_roster(current_setting('tap.ws_b')::uuid)$q$, 'P0002', 'a member cannot read another workspace''s roster');
select tap.count_is($q$select 1 from public.workspace_invites$q$, 0, 'a Member cannot see pending invites');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select set_config('tap.inv1', public.invite_member(current_setting('tap.ws_a')::uuid, '  New.Person@Example.test ')::text, false);
select tap.ok((select email = 'new.person@example.test' and role = 'member' from public.workspace_invites where id = current_setting('tap.inv1')::uuid), 'an Owner can invite; the email is stored lower case');
select tap.ok(public.invite_member(current_setting('tap.ws_a')::uuid, 'new.person@example.test', 'owner') = current_setting('tap.inv1')::uuid, 're-inviting the same email updates the invite instead of duplicating it');
select tap.ok((select role = 'owner' from public.workspace_invites where id = current_setting('tap.inv1')::uuid), 're-inviting can change the role');
select tap.throws($q$select public.invite_member(current_setting('tap.ws_a')::uuid, 'not-an-email')$q$, '23514', 'an invalid email is refused');
select tap.throws($q$select public.invite_member(current_setting('tap.ws_a')::uuid, (select email from public.workspace_roster(current_setting('tap.ws_a')::uuid) limit 1))$q$, '23505', 'inviting someone who is already a member is refused');
select tap.throws($q$select public.invite_member(current_setting('tap.ws_b')::uuid, 'x@example.test')$q$, '42501', 'an Owner of A cannot invite into B');
select tap.count_is($q$select 1 from public.workspace_invites$q$, 1, 'an Owner sees pending invites');
select tap.ok((select count(*) = 2 from public.audit_events where action = 'member_invited' and record_id = current_setting('tap.inv1')::uuid), 'inviting and re-inviting are each audited');
select public.invite_member(current_setting('tap.ws_a')::uuid, 'cancel.me@example.test');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.cancel_invite(current_setting('tap.inv1')::uuid)$q$, 'P0002', 'another workspace cannot cancel my invite');
select tap.count_is($q$select 1 from public.workspace_invites$q$, 0, 'another workspace cannot see my invites');
select tap.ok(public.claim_my_invites() = 0, 'a person with no invite joins nothing');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.claim_my_invites()$q$, '42501', 'anon cannot claim invites');
select tap.throws($q$select public.invite_member(current_setting('tap.ws_a')::uuid, 'a@example.test')$q$, '42501', 'anon cannot invite');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok((select count(*) = 1 from public.workspace_invites where email = 'cancel.me@example.test'), 'a second invite is pending');
select public.cancel_invite((select id from public.workspace_invites where email = 'cancel.me@example.test'));
select tap.count_is($q$select 1 from public.workspace_invites where email = 'cancel.me@example.test'$q$, 0, 'an Owner can cancel an invite');
select tap.logout();
-- The invited person signs up. Unconfirmed email: nothing happens. Confirmed: they join with the invited role.
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at) values ('55555555-5555-4555-8555-555555555555', 'authenticated', 'authenticated', 'New.Person@example.test', null, now(), now());
select tap.login('55555555-5555-4555-8555-555555555555');
select tap.ok(public.claim_my_invites() = 0, 'an unconfirmed email cannot claim an invite');
select tap.logout();
update auth.users set email_confirmed_at = now() where id = '55555555-5555-4555-8555-555555555555';
select tap.login('55555555-5555-4555-8555-555555555555');
select tap.ok(public.claim_my_invites() = 1, 'a confirmed email joins the invited workspace');
select tap.ok((select role = 'owner' from public.workspace_members where workspace_id = current_setting('tap.ws_a')::uuid and user_id = '55555555-5555-4555-8555-555555555555'), 'they joined with the invited role');
select tap.ok(public.claim_my_invites() = 0, 'claiming twice does nothing');
select tap.logout();
select tap.count_is($q$select 1 from public.workspace_invites where email = 'new.person@example.test'$q$, 0, 'a used invite is gone');
-- Expired invites do nothing.
insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at) values ('66666666-6666-4666-8666-666666666666', 'authenticated', 'authenticated', 'late@example.test', now(), now(), now());
insert into public.workspace_invites (workspace_id, email, expires_at) values (current_setting('tap.ws_a')::uuid, 'late@example.test', now() - interval '1 day');
select tap.login('66666666-6666-4666-8666-666666666666');
select tap.ok(public.claim_my_invites() = 0, 'an expired invite does not add anyone');
select tap.logout();
select tap.count_is($q$select 1 from public.workspace_members where user_id = '66666666-6666-4666-8666-666666666666'$q$, 0, 'and they are not a member');

\echo '== category and subcategory management'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.categories (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'Atari')$q$, 1, 'a member can add a category');
select tap.throws($q$insert into public.categories (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'ATARI')$q$, '23505', 'a duplicate category name is refused whatever the capital letters');
select tap.affects($q$update public.categories set name = 'Atari Corp' where name = 'Atari' and workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'a member can rename a category');
select tap.affects($q$insert into public.subcategories (workspace_id, category_id, name) select workspace_id, id, '2600' from public.categories where name = 'Atari Corp' and workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'a member can add a subcategory to a category');
select tap.throws($q$insert into public.subcategories (workspace_id, category_id, name) select workspace_id, id, '2600' from public.categories where name = 'Atari Corp' and workspace_id = current_setting('tap.ws_a')::uuid$q$, '23505', 'a brand cannot have two subcategories with the same name');
select tap.throws($q$delete from public.categories where name = 'Atari Corp' and workspace_id = current_setting('tap.ws_a')::uuid$q$, '23503', 'a category that has subcategories cannot be deleted');
select tap.affects($q$delete from public.subcategories where name = '2600' and workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'an unused subcategory can be deleted');
select tap.affects($q$delete from public.categories where name = 'Atari Corp' and workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'an unused category can be deleted');
select tap.throws($q$delete from public.categories where id = (select category_id from public.products where workspace_id = current_setting('tap.ws_a')::uuid and category_id is not null limit 1)$q$, '23503', 'a category that products use cannot be deleted');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.affects($q$update public.categories set name = 'Hijacked' where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'another workspace cannot rename my categories');
select tap.affects($q$delete from public.subcategories where workspace_id = current_setting('tap.ws_a')::uuid$q$, 0, 'another workspace cannot delete my subcategories');
select tap.logout();

\echo '== undo an import'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'Imported one', 'IMP-1')$q$, 1, 'import test: a product is created');
select set_config('tap.imp1', (select id::text from public.products where sku = 'IMP-1' and workspace_id = current_setting('tap.ws_a')::uuid), false);
select tap.affects($q$insert into public.files (id, workspace_id, purpose, storage_path, original_name, content_type, size_bytes, product_id) values ('aaaaaaaa-0000-4000-8000-0000000000e1', current_setting('tap.ws_a')::uuid, 'product_image', current_setting('tap.ws_a') || '/aaaaaaaa-0000-4000-8000-0000000000e1/pic.jpg', 'pic.jpg', 'image/jpeg', 1000, current_setting('tap.imp1')::uuid)$q$, 1, 'import test: the product gets an image row');
select tap.affects($q$update public.products set primary_image_file_id = 'aaaaaaaa-0000-4000-8000-0000000000e1' where id = current_setting('tap.imp1')::uuid$q$, 1, 'import test: the image is its main image');
select tap.throws($q$delete from public.products where id = current_setting('tap.imp1')::uuid$q$, '23503', 'a product with an image row cannot be deleted directly');
select tap.ok((select public.undo_import_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.imp1')::uuid]) = '{}'::uuid[]), 'undo deletes an imported product that has an image');
select tap.count_is($q$select 1 from public.products where id = current_setting('tap.imp1')::uuid$q$, 0, 'undo: the product is gone');
select tap.count_is($q$select 1 from public.files where id = 'aaaaaaaa-0000-4000-8000-0000000000e1'$q$, 0, 'undo: its image row is gone');
select set_config('tap.used_product', (select product_id::text from public.supplier_products where id = current_setting('tap.a_sp_gen')::uuid), false);
select tap.ok((select public.undo_import_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.used_product')::uuid]) = array[current_setting('tap.used_product')::uuid]), 'undo keeps a product that has supplier prices and reports it');
select tap.count_is($q$select 1 from public.products where id = current_setting('tap.used_product')::uuid$q$, 1, 'undo: the product in use is still there');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.undo_import_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.used_product')::uuid])$q$, '42501', 'a person outside the workspace cannot undo imports in it');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.undo_import_products(current_setting('tap.ws_a')::uuid, '{}')$q$, '42501', 'a signed-out visitor cannot call undo');
select tap.logout();

\echo '== adding a price with the margin tick (the product page flow)'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$insert into public.suppliers (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'Flow Supplier')$q$, 1, 'flow: a new supplier is created');
select tap.affects($q$insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) select current_setting('tap.ws_a')::uuid, current_setting('tap.a_p_hdmi')::uuid, id, 2.11 from public.suppliers where name = 'Flow Supplier' and workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'flow: the new price is added unflagged, as the app does');
select tap.ok((select count(*) = 1 and bool_and(use_for_margin) from public.supplier_products where product_id = current_setting('tap.a_p_hdmi')::uuid and use_for_margin and supplier_id <> (select id from public.suppliers where name = 'Flow Supplier' and workspace_id = current_setting('tap.ws_a')::uuid)), 'flow: the earlier price is still the flagged one');
select tap.affects($q$update public.supplier_products set use_for_margin = true where supplier_id = (select id from public.suppliers where name = 'Flow Supplier' and workspace_id = current_setting('tap.ws_a')::uuid) and product_id = current_setting('tap.a_p_hdmi')::uuid$q$, 1, 'flow: then it is flagged');
select tap.ok((select count(*) = 1 and bool_and(supplier_id = (select id from public.suppliers where name = 'Flow Supplier' and workspace_id = current_setting('tap.ws_a')::uuid) and margin_flagged_at is not null) from public.supplier_products where product_id = current_setting('tap.a_p_hdmi')::uuid and use_for_margin), 'flow: only the new price is flagged afterwards and its tick time is recorded');
select tap.logout();

\echo '== a person in two workspaces (workspace switcher)'
insert into public.workspace_members (workspace_id, user_id, role) values (current_setting('tap.ws_b')::uuid, '22222222-2222-4222-8222-222222222222', 'member');
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.count_is($q$select 1 from public.workspaces$q$, 2, 'a person in two workspaces sees both');
select tap.count_is($q$select 1 from public.workspace_members where user_id = '22222222-2222-4222-8222-222222222222'$q$, 2, 'and sees their own membership in each, with roles');
select tap.count_is($q$select 1 from public.products where workspace_id = current_setting('tap.ws_a')::uuid$q$, (select count(*) from public.products where workspace_id = current_setting('tap.ws_a')::uuid), 'data is still read per workspace');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.workspaces$q$, 1, 'the other person still sees only their own workspace');
select tap.logout();
delete from public.workspace_members where workspace_id = current_setting('tap.ws_b')::uuid and user_id = '22222222-2222-4222-8222-222222222222';

\echo '== create_order with a starting status'
select tap.login('22222222-2222-4222-8222-222222222222');
select set_config('tap.co_st', public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-02', 20,
  jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_snes'), 'quantity', 5, 'unit_cost', 1.5)),
  '[]'::jsonb, null, 'key-co-status', 'pending')::text, false);
select tap.ok((select status = 'pending' from public.orders where id = current_setting('tap.co_st')::uuid), 'create_order can start an order as Pending');
select set_config('tap.co_st2', public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-02', 20,
  jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_ps2'), 'quantity', 5, 'unit_cost', 1.5)),
  '[]'::jsonb, null, 'key-co-status2', 'delivered')::text, false);
select tap.ok((select status = 'delivered' and delivered_on is not null from public.orders where id = current_setting('tap.co_st2')::uuid), 'an order entered as Delivered gets its delivered date');
select tap.throws($q$select public.create_order(current_setting('tap.a_supplier')::uuid, date '2026-12-02', 20, jsonb_build_array(jsonb_build_object('product_id', current_setting('tap.inv_ps2'), 'quantity', 1, 'unit_cost', 1)), '[]'::jsonb, null, 'key-co-status3', 'nonsense')$q$, '22P02', 'an unknown status is refused');
select tap.logout();

\echo '== category and subcategory order'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok((select string_agg(name, ',' order by sort_order) = 'Nintendo,Sega,Sony' from public.categories where workspace_id = current_setting('tap.ws_a')::uuid), 'the starter categories keep their order');
select tap.affects($q$insert into public.categories (workspace_id, name) values (current_setting('tap.ws_a')::uuid, 'Zeta')$q$, 1, 'add a category to order');
select tap.ok((select name = 'Zeta' from public.categories where workspace_id = current_setting('tap.ws_a')::uuid order by sort_order desc limit 1), 'a new category goes to the end');
select tap.ok((select count(distinct sort_order) = count(*) and min(sort_order) >= 1 from public.categories where workspace_id = current_setting('tap.ws_a')::uuid), 'category positions are all different');
select public.reorder_categories(current_setting('tap.ws_a')::uuid, (select array_agg(id order by case name when 'Zeta' then 0 when 'Sony' then 1 when 'Sega' then 2 else 3 end) from public.categories where workspace_id = current_setting('tap.ws_a')::uuid));
select tap.ok((select string_agg(name, ',' order by sort_order) = 'Zeta,Sony,Sega,Nintendo' from public.categories where workspace_id = current_setting('tap.ws_a')::uuid), 'reordering categories saves the new order');
select tap.throws($q$select public.reorder_categories(current_setting('tap.ws_a')::uuid, (select array_agg(id) from (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid limit 2) x))$q$, '22023', 'a category list that is missing some is refused');
select tap.throws($q$select public.reorder_categories(current_setting('tap.ws_a')::uuid, (select array_agg(id) || (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid limit 1) from public.categories where workspace_id = current_setting('tap.ws_a')::uuid))$q$, '22023', 'a category list with a repeat is refused');
select tap.ok((select string_agg(name, ',' order by sort_order) = 'NES,Super Nintendo,Nintendo 64,GameCube,Game Boy' from public.subcategories where category_id = (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo')), 'starter subcategories keep their order');
select tap.affects($q$insert into public.subcategories (workspace_id, category_id, name) select workspace_id, id, 'Switch' from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo'$q$, 1, 'add a subcategory to order');
select tap.ok((select name = 'Switch' from public.subcategories where category_id = (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo') order by sort_order desc limit 1), 'a new subcategory goes to the end of its category');
select public.reorder_subcategories(current_setting('tap.ws_a')::uuid, (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo'),
  (select array_agg(id order by case name when 'Switch' then 0 else 1 end, sort_order) from public.subcategories where category_id = (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo')));
select tap.ok((select (array_agg(name order by sort_order))[1] = 'Switch' from public.subcategories where category_id = (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo')), 'reordering subcategories saves the new order');
select tap.throws($q$select public.reorder_subcategories(current_setting('tap.ws_a')::uuid, (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Sega'), (select array_agg(id) from public.subcategories where category_id = (select id from public.categories where workspace_id = current_setting('tap.ws_a')::uuid and name = 'Nintendo')))$q$, '22023', 'subcategories of another category cannot be mixed in');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.reorder_categories(current_setting('tap.ws_a')::uuid, (select array_agg(id) from public.categories where workspace_id = current_setting('tap.ws_a')::uuid))$q$, '42501', 'a person outside the workspace cannot reorder its categories');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.reorder_categories(current_setting('tap.ws_a')::uuid, '{}')$q$, '42501', 'a signed-out visitor cannot reorder');
select tap.logout();

\echo '== paged product search'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok((select count(*) = (select count(*) from public.products where workspace_id = current_setting('tap.ws_a')::uuid) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0)), 'an empty search lists every product');
select tap.ok((select bool_and(total = (select count(*) from public.products where workspace_id = current_setting('tap.ws_a')::uuid)) from public.search_products(current_setting('tap.ws_a')::uuid, '', 2, 0)), 'every row carries the full total, whatever the page size');
select tap.ok((select count(*) = 2 from public.search_products(current_setting('tap.ws_a')::uuid, '', 2, 0)), 'a page holds at most the page size');
select tap.ok((select (select array_agg(id) from public.search_products(current_setting('tap.ws_a')::uuid, '', 2, 0)) is distinct from (select array_agg(id) from public.search_products(current_setting('tap.ws_a')::uuid, '', 2, 2))), 'the next page is different rows');
select tap.ok((select array_agg(id order by lower(name), id) = (select array_agg(id) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0)) from public.products where workspace_id = current_setting('tap.ws_a')::uuid), 'products come back in name order');
select tap.ok((select count(*) > 0 from public.search_products(current_setting('tap.ws_a')::uuid, (select upper(name) from public.products where workspace_id = current_setting('tap.ws_a')::uuid order by id limit 1), 500, 0)), 'search ignores case');
select tap.ok((select count(*) = 0 from public.search_products(current_setting('tap.ws_a')::uuid, 'zzqxnotaproductzz', 500, 0)), 'a search with no match returns nothing');
select tap.ok((select count(*) = 0 from public.search_products(current_setting('tap.ws_a')::uuid, '%', 500, 0)), 'a percent sign is searched for literally, not as a wildcard');
select tap.ok((select count(*) = (select count(distinct sp.product_id) from public.supplier_products sp where sp.supplier_id = current_setting('tap.a_supplier')::uuid and sp.archived_at is null) from public.search_products(current_setting('tap.ws_a')::uuid, 'shenzhen', 500, 0)), 'searching a supplier name finds the products it has an active price for');
select tap.ok((select count(*) = (select count(*) from public.products p where p.workspace_id = current_setting('tap.ws_a')::uuid and p.category_id is not null and exists (select 1 from public.categories c where c.id = p.category_id and lower(c.name) like '%nintendo%')) from public.search_products(current_setting('tap.ws_a')::uuid, 'nintendo', 500, 0) r where exists (select 1 from public.categories c join public.products p on p.category_id = c.id where p.id = r.id and lower(c.name) like '%nintendo%')) , 'searching a category name finds its products');
select tap.ok((select count(*) <= 500 from public.search_products(current_setting('tap.ws_a')::uuid, '', 100000, 0)), 'the page size is capped');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.ok((select count(*) = 0 from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0)), 'a person outside the workspace gets no products from the search');
select tap.logout();

\echo '== fuzzy product search'
select tap.login('22222222-2222-4222-8222-222222222222');
-- three throwaway products to search for
insert into public.products (workspace_id, name, sku) values
  (current_setting('tap.ws_a')::uuid, 'Zorbix Game Boy Pocket Case', 'ZBX-GBP-001'),
  (current_setting('tap.ws_a')::uuid, 'Zorbix Gameboy Travel Case', 'ZBX-GBT-002'),
  (current_setting('tap.ws_a')::uuid, 'Zorbix Nintendo Switch Dock', 'ZBX-NSD-003');
select tap.ok((select count(*) = 2 from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix gameboy', 500, 0)), '"gameboy" finds both "Game Boy" and "Gameboy"');
select tap.ok((select count(*) = 2 from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix game boy', 500, 0)), '"game boy" finds both "Game Boy" and "Gameboy"');
select tap.ok((select count(*) = 3 from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix', 500, 0)), 'an exact word still finds all three');
select tap.ok((select count(*) = 1 from public.search_products(current_setting('tap.ws_a')::uuid, 'zbxgbp001', 500, 0)), 'punctuation in a SKU is ignored: "zbxgbp001" finds ZBX-GBP-001');
select tap.ok((select count(*) = 1 from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix nintedo', 500, 0)), 'a small typo ("nintedo") still finds "Nintendo"');
select tap.ok((select count(*) = 0 from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix xylophone', 500, 0)), 'a word that is nowhere close finds nothing');
select tap.ok((select name = 'Zorbix Game Boy Pocket Case' from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix game boy', 500, 0) limit 1), 'exact matches come before looser ones');
select tap.ok((select array_agg(name order by ord) = array['Zorbix Gameboy Travel Case','Zorbix Game Boy Pocket Case'] from (select name, row_number() over () as ord from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix gameboy', 500, 0)) t), 'a looser match ("Game Boy" for "gameboy") is listed after the exact one');
select tap.ok((select bool_and(total = 2) from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix gameboy', 1, 0)), 'the total counts fuzzy matches too');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.ok((select count(*) = 0 from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix gameboy', 500, 0)), 'a person outside the workspace finds nothing with a fuzzy search either');
select tap.logout();

\echo '== supplier spend'
select tap.login('22222222-2222-4222-8222-222222222222');
-- two active payments and one voided payment on a throwaway order of the first supplier
-- always the seeded first order (ids are random, so "order by id" sometimes picked an order that later checks depend on)
select set_config('tap.sp_order', (select id::text from public.orders where workspace_id = current_setting('tap.ws_a')::uuid order by order_number limit 1), true);
select set_config('tap.sp_supplier', (select supplier_id::text from public.orders where id = current_setting('tap.sp_order')::uuid), true);
select set_config('tap.sp_before', (select coalesce(sum(spend), 0)::text from public.supplier_spend(current_setting('tap.ws_a')::uuid, array[current_setting('tap.sp_supplier')::uuid])), true);
insert into public.payments (workspace_id, order_id, type, amount, payment_date) values
  (current_setting('tap.ws_a')::uuid, current_setting('tap.sp_order')::uuid, 'deposit', 100.25, current_date),
  (current_setting('tap.ws_a')::uuid, current_setting('tap.sp_order')::uuid, 'deposit', 40.00, current_date);
insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number) values
  (current_setting('tap.ws_a')::uuid, current_setting('tap.sp_order')::uuid, 'deposit', 999.00, current_date, 'SP-VOID');
update public.payments set void_reason = 'test' where confirmation_number = 'SP-VOID';
select tap.ok((select spend = current_setting('tap.sp_before')::numeric + 140.25 from public.supplier_spend(current_setting('tap.ws_a')::uuid, array[current_setting('tap.sp_supplier')::uuid])), 'spend adds active payments and leaves out voided ones');
select tap.ok((select coalesce(sum(spend), 0) = (select coalesce(sum(p.amount), 0) from public.payments p where p.workspace_id = current_setting('tap.ws_a')::uuid and p.voided_at is null) from public.supplier_spend(current_setting('tap.ws_a')::uuid, (select array_agg(id) from public.suppliers where workspace_id = current_setting('tap.ws_a')::uuid))), 'spend across all suppliers equals every active payment');
select tap.ok((select bool_and(f.spend = (select sum(p.amount) from public.payments p join public.orders o on o.workspace_id = p.workspace_id and o.id = p.order_id where p.workspace_id = current_setting('tap.ws_a')::uuid and p.voided_at is null and o.supplier_id = f.supplier_id)) from public.supplier_spend(current_setting('tap.ws_a')::uuid, (select array_agg(id) from public.suppliers where workspace_id = current_setting('tap.ws_a')::uuid)) f), 'each supplier gets only its own orders payments');
select tap.ok((select count(*) = 0 from public.supplier_spend(current_setting('tap.ws_a')::uuid, '{}'::uuid[])), 'no suppliers asked for gives no rows');
select tap.ok((select count(*) = 0 from public.supplier_spend(current_setting('tap.ws_a')::uuid, null)), 'a null list gives no rows');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.ok((select count(*) = 0 from public.supplier_spend(current_setting('tap.ws_a')::uuid, (select array_agg(id) from public.suppliers))), 'a person outside the workspace sees no spend');
select tap.logout();

\echo '== list sorting'
-- Money on orders_list matches the app rules (totals.ts): o1 = 300 x 8.40 + 200 x 5.25, entered freight 120.50, deposit 1000 + shipping 50 paid;
-- o2 = 100 x 8.40, no freight entered so the 30 shipping payment stands in for it, and a voided payment that must not count.
insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (current_setting('tap.ws_a')::uuid, current_setting('tap.inv_o1')::uuid, 'express', 120.50);
insert into public.payments (workspace_id, order_id, type, amount, payment_date, freight_method) values
  (current_setting('tap.ws_a')::uuid, current_setting('tap.inv_o1')::uuid, 'shipping', 50.00, current_date, 'express'),
  (current_setting('tap.ws_a')::uuid, current_setting('tap.inv_o2')::uuid, 'shipping', 30.00, current_date, 'express');
insert into public.payments (workspace_id, order_id, type, amount, payment_date) values
  (current_setting('tap.ws_a')::uuid, current_setting('tap.inv_o1')::uuid, 'deposit', 1000.00, current_date);
insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number) values
  (current_setting('tap.ws_a')::uuid, current_setting('tap.inv_o2')::uuid, 'deposit', 500.00, current_date, 'SORT-VOID');
update public.payments set void_reason = 'test' where confirmation_number = 'SORT-VOID';
-- a line that needs the per-line rounding: 3 x 0.3333 = 0.9999 -> 1.00
insert into public.orders (workspace_id, order_date, supplier_id, status, production_days)
  values (current_setting('tap.ws_a')::uuid, date '2026-09-10', current_setting('tap.a_supplier')::uuid, 'pending', 10) returning id \gset ro_
select set_config('tap.ro', :'ro_id', false);
insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost)
  values (current_setting('tap.ws_a')::uuid, current_setting('tap.ro')::uuid, current_setting('tap.inv_gen')::uuid, 3, 0.3333);
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.ok((select grand_total = 3690.50 and balance = 2640.50 from public.orders_list where id = current_setting('tap.inv_o1')::uuid), 'orders_list: entered freight is added, active payments are subtracted (3690.50 / 2640.50)');
select tap.ok((select grand_total = 870.00 and balance = 840.00 from public.orders_list where id = current_setting('tap.inv_o2')::uuid), 'orders_list: with no freight entered, shipping payments stand in for it, voided payments are left out (870.00 / 840.00)');
select tap.ok((select grand_total = 1.00 and balance = 1.00 from public.orders_list where id = current_setting('tap.ro')::uuid), 'orders_list: each line is rounded to the cent (3 x 0.3333 = 1.00)');
select tap.ok((select supplier_name = (select name from public.suppliers where id = current_setting('tap.a_supplier')::uuid) from public.orders_list where id = current_setting('tap.inv_o1')::uuid), 'orders_list carries the supplier name');
select tap.ok((select cycle_days = current_date - date '2026-09-02' and completion_on = production_ends_on from public.orders_list where id = current_setting('tap.inv_o2')::uuid), 'orders_list: a running order counts days from the order date and shows its estimated completion');
select tap.ok((select count(*) = (select count(*) from public.orders where workspace_id = current_setting('tap.ws_a')::uuid) from public.orders_list where workspace_id = current_setting('tap.ws_a')::uuid), 'orders_list has one row for every order');
select tap.ok((select balance is null and completion_on is null and cycle_days is null from (select (select o.id from public.orders o where o.id = current_setting('tap.proj_order')::uuid) as id) x join public.orders_list l on l.id = x.id), 'orders_list: a canceled order has no balance, completion date or cycle days');
select tap.ok((select spend = (select spend from public.supplier_spend(current_setting('tap.ws_a')::uuid, array[current_setting('tap.a_supplier')::uuid])) from public.suppliers_list where id = current_setting('tap.a_supplier')::uuid), 'suppliers_list spend equals supplier_spend');
select tap.ok((select order_count = (select count(*) from public.orders where supplier_id = current_setting('tap.a_supplier')::uuid) and product_count = (select count(*) from public.supplier_products where supplier_id = current_setting('tap.a_supplier')::uuid and archived_at is null) from public.suppliers_list where id = current_setting('tap.a_supplier')::uuid), 'suppliers_list counts orders and active products');
select tap.ok((select count(*) = (select count(*) from public.payments where workspace_id = current_setting('tap.ws_a')::uuid) from public.payments_list where workspace_id = current_setting('tap.ws_a')::uuid), 'payments_list has one row for every payment');
select tap.ok((select bool_and(order_number is not null and supplier_name is not null) from public.payments_list), 'payments_list carries order number and supplier name');
select tap.ok((select order_number = (select order_number from public.orders where id = current_setting('tap.inv_o1')::uuid) from public.inventory_receipt_summaries where receipt_id = current_setting('tap.rc1')::uuid), 'receipt summaries carry the order number');

-- search_products sorting
select tap.ok((select array_agg(lower(t.name) order by t.ord) = array_agg(lower(t.name) order by lower(t.name)) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'name', 'asc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'search_products sorts by name ascending');
select tap.ok((select array_agg(lower(t.name) order by t.ord) = array_agg(lower(t.name) order by lower(t.name) desc) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'name', 'desc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'search_products sorts by name descending');
select tap.ok((select array_agg(t.msrp order by t.ord) is not distinct from array_agg(t.msrp order by t.msrp nulls last) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'msrp', 'asc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'search_products sorts by MSRP ascending, products without one last');
select tap.ok((select array_agg(t.msrp order by t.ord) is not distinct from array_agg(t.msrp order by t.msrp desc nulls last) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'msrp', 'desc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'search_products sorts by MSRP descending, products without one last');
select tap.ok((select (array_agg(t.id order by t.ord))[1] = current_setting('tap.inv_snes')::uuid and (array_agg(t.id order by t.ord))[2] = current_setting('tap.inv_ps2')::uuid from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'cartons', 'desc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'search_products sorts by cartons on hand, most first (7 then 5)');
select tap.ok((select (array_agg(t.id order by t.ord))[cardinality(array_agg(t.id)) ] = current_setting('tap.inv_snes')::uuid from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'cartons', 'asc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'search_products sorts by cartons on hand, fewest first');
select tap.ok((select array_agg(k order by ord) is not distinct from array_agg(k order by k nulls last) from (
    select t.ord, (select concat_ws(' ', lower(c.name), (select lower(s.name) from public.subcategories s where s.id = t.subcategory_id)) from public.categories c where c.id = t.category_id) as k
      from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'category', 'asc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)) q), 'search_products sorts by category then subcategory, uncategorised last');
select tap.ok((select array_agg(k order by ord) is not distinct from array_agg(k order by k nulls last) from (
    select t.ord, (select lower(su.name) from public.supplier_products sp join public.suppliers su on su.id = sp.supplier_id where sp.product_id = t.id and sp.archived_at is null order by sp.created_at, sp.id limit 1) as k
      from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'supplier', 'asc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)) q), 'search_products sorts by the first supplier added, products without one last');
select tap.ok((select bool_and(total = (select count(*) from public.products where workspace_id = current_setting('tap.ws_a')::uuid)) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'cartons', 'desc')), 'a sort still reports the full total');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix gameboy', 50, 0, 'name', 'asc')) = (select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix gameboy', 50, 0)), 'sorting does not change which products a search finds');
select tap.ok((select array_agg(t.id order by t.ord) = (select array_agg(s.id order by s.ord) from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix', 500, 0) with ordinality as s(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)) from public.search_products(current_setting('tap.ws_a')::uuid, 'zorbix', 500, 0, 'bogus', 'asc') with ordinality as t(id, name, sku, gtin, msrp, category_id, subcategory_id, primary_image_file_id, total, ord)), 'an unknown sort column falls back to the normal order');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.ok((select count(*) = 0 from public.orders_list where workspace_id = current_setting('tap.ws_a')::uuid), 'a person outside the workspace sees none of its orders in orders_list');
select tap.ok((select count(*) = 0 from public.suppliers_list where workspace_id = current_setting('tap.ws_a')::uuid), 'nor its suppliers in suppliers_list');
select tap.ok((select count(*) = 0 from public.payments_list where workspace_id = current_setting('tap.ws_a')::uuid), 'nor its payments in payments_list');
select tap.ok((select count(*) = 0 from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'name', 'asc')), 'nor its products through a sorted search');
select tap.logout();

\echo '== deleting order documents (backlog 54) and supplier default production days (backlog 55)'
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.affects($q$delete from public.files where storage_path like '%/packing.pdf'$q$, 0, 'another workspace cannot delete my order document row');
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$delete from public.files where storage_path like '%/spec.pdf'$q$, 0, 'a product attachment row is not deletable by a client');
select tap.affects($q$delete from public.files where storage_path like '%/packing.pdf'$q$, 1, 'a member can delete their order document row');
select tap.throws($q$update public.suppliers set default_production_days = 0 where workspace_id = current_setting('tap.ws_a')::uuid$q$, '23514', 'default production days must be at least 1');
select tap.throws($q$update public.suppliers set default_production_days = 366 where workspace_id = current_setting('tap.ws_a')::uuid$q$, '23514', 'default production days cannot exceed 365');
select tap.logout();
select tap.login_anon();
select tap.throws($q$delete from public.files$q$, '42501', 'anon cannot delete files');
select tap.logout();

\echo '== Shopify connection (backlog 64, decision 148)'
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.throws($q$select public.shopify_save_connection(current_setting('tap.ws_a')::uuid, 'bitlounger.myshopify.com', 'v1.x.y.z', 'read_products')$q$, '42501', 'a Member cannot connect Shopify');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.shopify_save_connection(current_setting('tap.ws_a')::uuid, 'bitlounger.myshopify.com', 'v1.x.y.z', 'read_products')$q$, '42501', 'an Owner of another workspace cannot connect Shopify to mine');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.throws($q$select public.shopify_save_connection(current_setting('tap.ws_a')::uuid, 'not-a-shop.example.com', 'v1.x.y.z', 'read_products')$q$, '23514', 'only a myshopify.com address can be saved');
select tap.throws($q$select public.shopify_save_connection(current_setting('tap.ws_a')::uuid, 'bitlounger.myshopify.com', '  ', 'read_products')$q$, '23514', 'an empty token cannot be saved');
select public.shopify_save_connection(current_setting('tap.ws_a')::uuid, 'bitlounger.myshopify.com', 'v1.aaa.bbb.ccc', 'read_products');
select tap.count_is($q$select 1 from public.shopify_connections$q$, 1, 'an Owner can connect Shopify and see the connection');
select tap.ok(public.shopify_connection_secret(current_setting('tap.ws_a')::uuid) = 'v1.aaa.bbb.ccc', 'an Owner gets the encrypted token for the server to use');
select public.shopify_save_connection(current_setting('tap.ws_a')::uuid, 'second.myshopify.com', 'v1.ddd.eee.fff', 'read_products');
select tap.count_is($q$select 1 from public.shopify_connections$q$, 1, 'connecting again replaces the connection (one store per workspace)');
select tap.throws($q$select access_token_encrypted from public.shopify_connections$q$, '42501', 'even an Owner cannot read the token column directly');
select tap.throws($q$insert into public.shopify_connections (workspace_id, shop_domain, access_token_encrypted) values (gen_random_uuid(), 'x.myshopify.com', 'v1.a.b.c')$q$, '42501', 'a client cannot write the table directly');
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.count_is($q$select 1 from public.shopify_connections$q$, 1, 'a Member can see which store is connected');
select tap.throws($q$select access_token_encrypted from public.shopify_connections$q$, '42501', 'a Member cannot read the token column');
select tap.throws($q$select public.shopify_connection_secret(current_setting('tap.ws_a')::uuid)$q$, '42501', 'a Member cannot get the token');
select tap.throws($q$select public.shopify_disconnect(current_setting('tap.ws_a')::uuid)$q$, '42501', 'a Member cannot disconnect Shopify');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.shopify_connections$q$, 0, 'another workspace cannot see my Shopify connection');
select tap.logout();
select tap.login_anon();
select tap.throws($q$select public.shopify_connection_secret(current_setting('tap.ws_a')::uuid)$q$, '42501', 'anonymous visitors cannot get the token');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok(public.shopify_update_token(current_setting('tap.ws_a')::uuid, 'v1.ddd.eee.fff', 'v1.ggg.hhh.iii') = true, 'an Owner can renew the stored token when it is still the one they started from');
select tap.ok(public.shopify_update_token(current_setting('tap.ws_a')::uuid, 'v1.ddd.eee.fff', 'v1.jjj.kkk.lll') = false, 'a renewal from an out-of-date value is turned away (someone else renewed first)');
select tap.ok(public.shopify_connection_secret(current_setting('tap.ws_a')::uuid) = 'v1.ggg.hhh.iii', 'the stored token is the one that won');
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.throws($q$select public.shopify_update_token(current_setting('tap.ws_a')::uuid, 'v1.ggg.hhh.iii', 'v1.mmm.nnn.ooo')$q$, '42501', 'a Member cannot renew or replace the token');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok(exists (select 1 from public.audit_events where table_name = 'shopify_connections' and action = 'shopify_connect'), 'connecting Shopify is written to the History');
select tap.ok(not exists (select 1 from public.audit_events where table_name = 'shopify_connections' and (previous_values::text like '%v1.%' or new_values::text like '%v1.%')), 'the token never appears in the History');
select public.shopify_disconnect(current_setting('tap.ws_a')::uuid);
select tap.count_is($q$select 1 from public.shopify_connections$q$, 0, 'an Owner can disconnect Shopify');
select tap.ok(exists (select 1 from public.audit_events where table_name = 'shopify_connections' and action = 'shopify_disconnect'), 'disconnecting Shopify is written to the History');
select tap.logout();

-- Shopify links and ignored variants (decision 152)
select tap.login('22222222-2222-4222-8222-222222222222');
insert into public.products (workspace_id, name, sku, shopify_variant_id, shopify_product_id) values (current_setting('tap.ws_a')::uuid, 'Linked', 'link-1', 'gid://shopify/ProductVariant/1', 'gid://shopify/Product/1');
select tap.throws($q$insert into public.products (workspace_id, name, sku, shopify_variant_id) values (current_setting('tap.ws_a')::uuid, 'Copy', 'link-2', 'gid://shopify/ProductVariant/1')$q$, '23505', 'a Shopify variant can be linked to only one product in a workspace');
select tap.throws($q$insert into public.products (workspace_id, name, sku, shopify_variant_id) values (current_setting('tap.ws_a')::uuid, 'Blank', 'link-3', '  ')$q$, '23514', 'a blank Shopify variant id is refused');
insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'Not linked 1', 'nl-1'), (current_setting('tap.ws_a')::uuid, 'Not linked 2', 'nl-2');
select tap.ok(true, 'many products can have no Shopify link');
insert into public.shopify_ignored (workspace_id, shopify_variant_id, shopify_product_id, title, sku) values (current_setting('tap.ws_a')::uuid, 'gid://shopify/ProductVariant/9', 'gid://shopify/Product/9', 'Ignored thing', 'ig-1');
select tap.count_is($q$select 1 from public.shopify_ignored$q$, 1, 'a Member can ignore a Shopify variant and see it');
select tap.throws($q$insert into public.shopify_ignored (workspace_id, shopify_variant_id) values (current_setting('tap.ws_a')::uuid, 'gid://shopify/ProductVariant/9')$q$, '23505', 'ignoring the same variant twice is refused at the table (the app ignores the duplicate)');
select tap.throws($q$insert into public.shopify_ignored (workspace_id, shopify_variant_id) values (current_setting('tap.ws_a')::uuid, '')$q$, '23514', 'a blank ignored id is refused');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.shopify_ignored$q$, 0, 'another workspace cannot see the ignored list');
select tap.throws($q$insert into public.shopify_ignored (workspace_id, shopify_variant_id) values (current_setting('tap.ws_a')::uuid, 'gid://shopify/ProductVariant/77')$q$, '42501', 'another workspace cannot ignore into this one (RLS)');
delete from public.shopify_ignored;
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.count_is($q$select 1 from public.shopify_ignored$q$, 1, 'another workspace deleting rows did not touch this list');
delete from public.shopify_ignored where shopify_variant_id = 'gid://shopify/ProductVariant/9';
select tap.count_is($q$select 1 from public.shopify_ignored$q$, 0, 'a Member can restore an ignored variant');
select tap.logout();

-- Archive and delete products (decision 153)
select tap.login('22222222-2222-4222-8222-222222222222');
with ins as (insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'Archive me', 'arc-1') returning id) select set_config('tap.arc_p', id::text, false) from ins;
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'archive me', 50, 0)) = 1, 'an active product is found by the default search');
select tap.ok(public.set_products_archived(current_setting('tap.ws_a')::uuid, array[current_setting('tap.arc_p')::uuid], true) = 1, 'a Member can archive a product');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'archive me', 50, 0)) = 0, 'an archived product is hidden from the default search');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'archive me', 50, 0, null, 'asc', 'archived')) = 1, 'the archived view finds it');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'archive me', 50, 0, null, 'asc', 'all')) = 1, 'the all view finds it');
select tap.ok(public.set_products_archived(current_setting('tap.ws_a')::uuid, array[current_setting('tap.arc_p')::uuid], true) = 0, 'archiving an already archived product changes nothing');
select tap.ok(public.set_products_archived(current_setting('tap.ws_a')::uuid, array[current_setting('tap.arc_p')::uuid], false) = 1, 'a Member can restore a product');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'archive me', 50, 0)) = 1, 'a restored product is back in the default search');
select tap.throws($q$select public.set_products_archived(current_setting('tap.ws_a')::uuid, (select array_agg(gen_random_uuid()) from generate_series(1, 201)), true)$q$, '22023', 'more than 200 products in one archive request is refused');
-- a product nothing refers to is deleted, with its supplier price
insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (current_setting('tap.ws_a')::uuid, current_setting('tap.arc_p')::uuid, current_setting('tap.a_supplier')::uuid, 1.00);
select tap.ok(cardinality(public.delete_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.arc_p')::uuid])) = 0, 'a product nothing depends on is deleted (supplier price included)');
select tap.count_is($q$select 1 from public.products where sku = 'arc-1'$q$, 0, 'the deleted product is gone');
-- a product on an order is kept
select tap.ok(current_setting('tap.a_p_gen')::uuid = (select (public.delete_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.a_p_gen')::uuid]))[1]), 'a product used by an order is kept and reported');
select tap.count_is($q$select 1 from public.products where id = current_setting('tap.a_p_gen')::uuid$q$, 1, 'the kept product is still there');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.delete_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.a_p_gen')::uuid])$q$, '42501', 'another workspace cannot delete this one''s products');
select tap.throws($q$select public.set_products_archived(current_setting('tap.ws_a')::uuid, array[current_setting('tap.a_p_gen')::uuid], true)$q$, '42501', 'another workspace cannot archive this one''s products');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok(exists (select 1 from public.audit_events where table_name = 'products' and action = 'product_archive'), 'archiving is written to the History');
select tap.ok(exists (select 1 from public.audit_events where table_name = 'products' and action = 'product_unarchive'), 'restoring is written to the History');
select tap.ok(exists (select 1 from public.audit_events where table_name = 'products' and action = 'product_delete' and previous_values->>'sku' = 'arc-1'), 'deleting is written to the History with the SKU');
select tap.logout();

-- Products in several categories (decision 156)
select tap.login('22222222-2222-4222-8222-222222222222');
with c as (insert into public.categories (workspace_id, name, sort_order) values (current_setting('tap.ws_a')::uuid, 'MC System', -20) returning id) select set_config('tap.mc_sys', id::text, false) from c;
with c as (insert into public.categories (workspace_id, name, sort_order) values (current_setting('tap.ws_a')::uuid, 'MC Brand', -10) returning id) select set_config('tap.mc_brand', id::text, false) from c;
with c as (insert into public.categories (workspace_id, name, sort_order) values (current_setting('tap.ws_a')::uuid, 'MC Pre-Order', -5) returning id) select set_config('tap.mc_pre', id::text, false) from c;
with c as (insert into public.subcategories (workspace_id, category_id, name, sort_order) values (current_setting('tap.ws_a')::uuid, current_setting('tap.mc_sys')::uuid, 'MC NES', 1) returning id) select set_config('tap.mc_nes', id::text, false) from c;
with c as (insert into public.subcategories (workspace_id, category_id, name, sort_order) values (current_setting('tap.ws_a')::uuid, current_setting('tap.mc_sys')::uuid, 'MC SNES', 2) returning id) select set_config('tap.mc_snes', id::text, false) from c;
with c as (insert into public.subcategories (workspace_id, category_id, name, sort_order) values (current_setting('tap.ws_a')::uuid, current_setting('tap.mc_brand')::uuid, 'MC Nintendo', 1) returning id) select set_config('tap.mc_nin', id::text, false) from c;
with ins as (insert into public.products (workspace_id, name, sku) values (current_setting('tap.ws_a')::uuid, 'Multi cat', 'mc-1') returning id) select set_config('tap.mc_p', id::text, false) from ins;
select public.set_product_categories(current_setting('tap.ws_a')::uuid, current_setting('tap.mc_p')::uuid,
  jsonb_build_array(jsonb_build_object('c', current_setting('tap.mc_pre'), 's', null),
                    jsonb_build_object('c', current_setting('tap.mc_brand'), 's', current_setting('tap.mc_nin')),
                    jsonb_build_object('c', current_setting('tap.mc_sys'), 's', current_setting('tap.mc_nes')),
                    jsonb_build_object('c', current_setting('tap.mc_sys'), 's', current_setting('tap.mc_snes'))));
select tap.count_is($q$select 1 from public.product_categories where product_id = current_setting('tap.mc_p')::uuid$q$, 4, 'a product can sit in several categories and several subcategories of one category');
select tap.ok((select category_id from public.products where id = current_setting('tap.mc_p')::uuid) = current_setting('tap.mc_sys')::uuid
          and (select subcategory_id from public.products where id = current_setting('tap.mc_p')::uuid) = current_setting('tap.mc_nes')::uuid, 'the main category is the first membership in the arranged order');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'mc snes', 50, 0)) = 1, 'search finds a product by any of its subcategories');
select tap.ok((select count(*) from public.search_products(current_setting('tap.ws_a')::uuid, 'mc pre-order', 50, 0)) >= 1, 'search finds a product by a category-only membership');
-- replacing the list
select public.set_product_categories(current_setting('tap.ws_a')::uuid, current_setting('tap.mc_p')::uuid, jsonb_build_array(jsonb_build_object('c', current_setting('tap.mc_brand'), 's', null)));
select tap.count_is($q$select 1 from public.product_categories where product_id = current_setting('tap.mc_p')::uuid$q$, 1, 'saving a new list replaces the old memberships');
select tap.ok((select category_id from public.products where id = current_setting('tap.mc_p')::uuid) = current_setting('tap.mc_brand')::uuid and (select subcategory_id from public.products where id = current_setting('tap.mc_p')::uuid) is null, 'the main category follows the list');
select public.set_product_categories(current_setting('tap.ws_a')::uuid, current_setting('tap.mc_p')::uuid, '[]'::jsonb);
select tap.ok((select category_id is null and subcategory_id is null from public.products where id = current_setting('tap.mc_p')::uuid), 'an empty list clears the main category');
-- bad input
select tap.throws($q$select public.set_product_categories(current_setting('tap.ws_a')::uuid, current_setting('tap.mc_p')::uuid, jsonb_build_array(jsonb_build_object('c', current_setting('tap.mc_brand'), 's', current_setting('tap.mc_nes'))))$q$, '23503', 'a subcategory must belong to its category');
select tap.throws($q$select public.set_product_categories(current_setting('tap.ws_a')::uuid, current_setting('tap.mc_p')::uuid, '{}'::jsonb)$q$, '22023', 'the list must be a JSON array');
select tap.throws($q$select public.set_product_categories(current_setting('tap.ws_a')::uuid, gen_random_uuid(), '[]'::jsonb)$q$, 'P0002', 'an unknown product is refused');
-- setting the columns directly (the Shopify import) records the membership
update public.products set category_id = current_setting('tap.mc_sys')::uuid, subcategory_id = current_setting('tap.mc_snes')::uuid where id = current_setting('tap.mc_p')::uuid;
select tap.count_is($q$select 1 from public.product_categories where product_id = current_setting('tap.mc_p')::uuid and subcategory_id = current_setting('tap.mc_snes')::uuid$q$, 1, 'setting category_id and subcategory_id directly adds that membership');
update public.products set category_id = current_setting('tap.mc_sys')::uuid, subcategory_id = current_setting('tap.mc_snes')::uuid where id = current_setting('tap.mc_p')::uuid;
select tap.count_is($q$select 1 from public.product_categories where product_id = current_setting('tap.mc_p')::uuid$q$, 1, 'doing it again does not duplicate the membership');
-- the table is read-only for the app
select tap.throws($q$insert into public.product_categories (workspace_id, product_id, category_id) values (current_setting('tap.ws_a')::uuid, current_setting('tap.mc_p')::uuid, current_setting('tap.mc_pre')::uuid)$q$, '42501', 'the app cannot write memberships directly');
-- deleting a product takes its memberships with it
select tap.ok(cardinality(public.delete_products(current_setting('tap.ws_a')::uuid, array[current_setting('tap.mc_p')::uuid])) = 0, 'a product with categories can be deleted');
select tap.count_is($q$select 1 from public.product_categories where product_id = current_setting('tap.mc_p')::uuid$q$, 0, 'its memberships are gone with it');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.product_categories$q$, 0, 'another workspace cannot see memberships');
select tap.throws($q$select public.set_product_categories(current_setting('tap.ws_a')::uuid, current_setting('tap.a_p_gen')::uuid, '[]'::jsonb)$q$, '42501', 'another workspace cannot change this one''s product categories');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok(exists (select 1 from public.audit_events where table_name = 'products' and action = 'product_categories'), 'changing a product''s categories is written to the History');
select tap.logout();

-- ---------------------------------------------------------------- last activity (decision 166)
-- Dates are pinned directly (triggers off) because now() does not move inside one test transaction.
select tap.logout();
set session_replication_role = replica;
update public.products set updated_at = '2020-01-01' where workspace_id = current_setting('tap.ws_a')::uuid;
update public.supplier_products set updated_at = '2020-01-01' where workspace_id = current_setting('tap.ws_a')::uuid;
update public.orders set updated_at = '2020-01-01' where workspace_id = current_setting('tap.ws_a')::uuid;
update public.order_lines set updated_at = '2020-01-01' where workspace_id = current_setting('tap.ws_a')::uuid;
update public.inventory_events set created_at = '2020-01-01', voided_at = case when voided_at is null then null else '2020-01-01'::timestamptz end where workspace_id = current_setting('tap.ws_a')::uuid;
select set_config('tap.la_x', (select id::text from public.products where workspace_id = current_setting('tap.ws_a')::uuid order by id limit 1), false);
-- an order that does NOT also contain la_x (otherwise the order's date would become la_x's last activity), chosen in a fixed order
select set_config('tap.la_o', (select ol.product_id::text from public.order_lines ol where ol.workspace_id = current_setting('tap.ws_a')::uuid and ol.product_id <> current_setting('tap.la_x')::uuid and ol.order_id not in (select x.order_id from public.order_lines x where x.workspace_id = current_setting('tap.ws_a')::uuid and x.product_id = current_setting('tap.la_x')::uuid) order by ol.id limit 1), false);
select set_config('tap.la_o_order', (select ol.order_id::text from public.order_lines ol where ol.workspace_id = current_setting('tap.ws_a')::uuid and ol.product_id = current_setting('tap.la_o')::uuid and ol.order_id not in (select x.order_id from public.order_lines x where x.workspace_id = current_setting('tap.ws_a')::uuid and x.product_id = current_setting('tap.la_x')::uuid) order by ol.id limit 1), false);
select set_config('tap.la_i', (select id::text from public.products where workspace_id = current_setting('tap.ws_a')::uuid and id not in (current_setting('tap.la_x')::uuid, current_setting('tap.la_o')::uuid) order by id limit 1), false);
update public.products set updated_at = '2021-03-01' where id = current_setting('tap.la_x')::uuid;
update public.orders set updated_at = '2022-05-05' where id = current_setting('tap.la_o_order')::uuid;
insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (current_setting('tap.ws_a')::uuid, current_setting('tap.la_i')::uuid, 'adjust_up', 3, '2023-02-02');
set session_replication_role = origin;
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok((select at = '2021-03-01' and kind = 'edited' from public.product_last_activity(current_setting('tap.ws_a')::uuid, array[current_setting('tap.la_x')::uuid])), 'last activity: a product edit counts and is called "edited"');
select tap.ok((select at = '2022-05-05' and kind = 'order' from public.product_last_activity(current_setting('tap.ws_a')::uuid, array[current_setting('tap.la_o')::uuid])), 'last activity: an order that includes the product counts and is called "order"');
select tap.ok((select at = '2023-02-02' and kind = 'adjusted' from public.product_last_activity(current_setting('tap.ws_a')::uuid, array[current_setting('tap.la_i')::uuid])), 'last activity: a carton count correction counts and is called "adjusted"');
select tap.ok((select count(*) = 3 from public.product_last_activity(current_setting('tap.ws_a')::uuid, array[current_setting('tap.la_x')::uuid, current_setting('tap.la_o')::uuid, current_setting('tap.la_i')::uuid])), 'last activity: one row per product asked for');
select tap.ok((select count(*) = 0 from public.product_last_activity(current_setting('tap.ws_a')::uuid, '{}'::uuid[])), 'last activity: an empty list gives nothing');
select tap.ok((select max(ord) filter (where id = current_setting('tap.la_i')::uuid) < max(ord) filter (where id = current_setting('tap.la_o')::uuid) and max(ord) filter (where id = current_setting('tap.la_o')::uuid) < max(ord) filter (where id = current_setting('tap.la_x')::uuid) from (select id, row_number() over () as ord from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'activity', 'desc')) t), 'sort by activity, newest first: inventory 2023, then order 2022, then edit 2021');
select tap.ok((select (array_agg(id order by ord))[1] = current_setting('tap.la_i')::uuid from (select id, row_number() over () as ord from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'activity', 'desc')) t), 'sort by activity: the newest is first across all products');
select tap.ok((select (array_agg(id order by ord))[cardinality(array_agg(id))] = current_setting('tap.la_i')::uuid from (select id, row_number() over () as ord from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'activity', 'asc')) t), 'sort by activity, oldest first: the newest is last');
select tap.ok((select count(*) = (select count(*) from public.products where workspace_id = current_setting('tap.ws_a')::uuid and archived_at is null) from public.search_products(current_setting('tap.ws_a')::uuid, '', 500, 0, 'activity', 'desc')), 'sorting by activity still returns every product');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.ok((select count(*) = 0 from public.product_last_activity(current_setting('tap.ws_a')::uuid, array[current_setting('tap.la_x')::uuid])), 'another workspace gets no last activity for these products');
select tap.logout();

-- ---- Home to-do list (decision 175) ----
select tap.login('22222222-2222-4222-8222-222222222222');
insert into public.tasks (workspace_id, title, due_on) values (current_setting('tap.ws_a')::uuid, 'Call the freight forwarder', '2026-12-30');
insert into public.tasks (workspace_id, title) values (current_setting('tap.ws_a')::uuid, 'Renew domain');
select tap.count_is($q$select 1 from public.tasks$q$, 2, 'a Member can add tasks and see them');
select tap.ok((select status = 'open' and completed_at is null and created_by is not null from public.tasks where title = 'Renew domain'), 'a new task is Open, not completed, and remembers who added it');
select tap.throws($q$insert into public.tasks (workspace_id, title) values (current_setting('tap.ws_a')::uuid, '   ')$q$, '23514', 'a blank task is refused');
select tap.throws($q$insert into public.tasks (workspace_id, title, status) values (current_setting('tap.ws_a')::uuid, 'x', 'done')$q$, '23514', 'an unknown task status is refused');
update public.tasks set status = 'completed' where title = 'Renew domain';
select tap.ok((select completed_at is not null from public.tasks where title = 'Renew domain'), 'completing a task stamps the completed time');
update public.tasks set status = 'on_hold' where title = 'Renew domain';
select tap.ok((select completed_at is null and status = 'on_hold' from public.tasks where title = 'Renew domain'), 'moving a completed task on hold clears the completed time');
update public.tasks set status = 'open', due_on = '2027-01-15' where title = 'Renew domain';
select tap.ok((select status = 'open' and due_on = '2027-01-15' from public.tasks where title = 'Renew domain'), 'a task can go back to Open and take a new due date');
select tap.throws($q$update public.tasks set workspace_id = current_setting('tap.ws_b')::uuid where title = 'Renew domain'$q$, '23514', 'a task cannot move to another workspace');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.tasks$q$, 0, 'another workspace cannot see these tasks');
select tap.throws($q$insert into public.tasks (workspace_id, title) values (current_setting('tap.ws_a')::uuid, 'Sneaky')$q$, '42501', 'another workspace cannot add tasks here');
select tap.affects($q$update public.tasks set status = 'completed'$q$, 0, 'another workspace cannot change these tasks');
select tap.affects($q$delete from public.tasks$q$, 0, 'another workspace cannot delete these tasks');
select tap.logout();
select tap.login('22222222-2222-4222-8222-222222222222');
select tap.affects($q$delete from public.tasks where title = 'Renew domain'$q$, 1, 'a Member can delete a task');
select tap.logout();

-- ---- cycle time does not run while an order is Pending (decision 177) ----
insert into public.orders (workspace_id, order_date, supplier_id, status, production_days)
  values (current_setting('tap.ws_a')::uuid, date '2026-10-01', current_setting('tap.a_supplier')::uuid, 'pending', 10) returning id \gset cy_
select set_config('tap.cy', :'cy_id', false);
insert into public.orders (workspace_id, order_date, supplier_id, status, production_days)
  values (current_setting('tap.ws_a')::uuid, date '2026-10-05', current_setting('tap.a_supplier')::uuid, 'in_production', 10) returning id \gset cz_
select set_config('tap.cz', :'cz_id', false);
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok((select cycle_started_on is null from public.orders where id = current_setting('tap.cy')::uuid), 'a Pending order has not started its cycle');
select tap.ok((select cycle_days is null and cycle_started_on is null from public.orders_list where id = current_setting('tap.cy')::uuid), 'the Orders list shows no cycle time for a Pending order');
select tap.ok((select cycle_started_on = date '2026-10-05' and cycle_days = current_date - date '2026-10-05' from public.orders_list where id = current_setting('tap.cz')::uuid), 'an order created In Production starts on its order date');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.cy')::uuid$q$, 1, 'a Pending order moves to In Production');
select tap.ok((select cycle_started_on = (now() at time zone 'America/Chicago')::date from public.orders where id = current_setting('tap.cy')::uuid), 'the cycle starts on the day the order leaves Pending, not on its order date');
select tap.ok((select cycle_days = greatest(current_date - cycle_started_on, 0) from public.orders_list where id = current_setting('tap.cy')::uuid), 'the Orders list counts from the day it left Pending');
select tap.affects($q$update public.orders set cycle_started_on = date '2020-01-01' where id = current_setting('tap.cy')::uuid$q$, 1, 'a client tries to write the cycle start');
select tap.ok((select cycle_started_on = (now() at time zone 'America/Chicago')::date from public.orders where id = current_setting('tap.cy')::uuid), 'clients cannot change the cycle start');
select tap.affects($q$update public.orders set order_date = date '2026-09-01' where id = current_setting('tap.cy')::uuid$q$, 1, 'the order date of a started order is edited');
select tap.ok((select cycle_started_on = (now() at time zone 'America/Chicago')::date from public.orders where id = current_setting('tap.cy')::uuid), 'editing the order date does not move a cycle that started when it left Pending');
select tap.affects($q$update public.orders set order_date = date '2026-10-06' where id = current_setting('tap.cz')::uuid$q$, 1, 'the order date of an order that never was Pending is edited');
select tap.ok((select cycle_started_on = date '2026-10-06' from public.orders where id = current_setting('tap.cz')::uuid), 'its cycle start follows the order date, as before');
select tap.affects($q$update public.orders set status = 'pending' where id = current_setting('tap.cy')::uuid$q$, 1, 'an order goes back to Pending');
select tap.ok((select cycle_days is null and cycle_started_on is null from public.orders_list where id = current_setting('tap.cy')::uuid), 'back in Pending the order starts over: no cycle time and no start');
select tap.affects($q$update public.orders set status = 'shipped' where id = current_setting('tap.cy')::uuid$q$, 1, 'it leaves Pending again');
select tap.ok((select cycle_started_on = (now() at time zone 'America/Chicago')::date from public.orders where id = current_setting('tap.cy')::uuid), 'the clock starts again the day it leaves Pending');
select tap.affects($q$update public.orders set status = 'delivered' where id = current_setting('tap.cy')::uuid$q$, 1, 'the order is delivered');
select tap.ok((select cycle_time_days = delivered_on - cycle_started_on from public.orders where id = current_setting('tap.cy')::uuid), 'the delivered cycle time counts from the start day');
select tap.logout();

-- ---- no estimated completion while Pending (decision 178) ----
insert into public.orders (workspace_id, order_date, supplier_id, status, production_days)
  values (current_setting('tap.ws_a')::uuid, date '2026-10-02', current_setting('tap.a_supplier')::uuid, 'pending', 10) returning id \gset pc_
select set_config('tap.pc', :'pc_id', false);
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok((select completion_on is null from public.orders_list where id = current_setting('tap.pc')::uuid), 'a Pending order has no estimated completion in the Orders list');
select tap.affects($q$update public.orders set status = 'in_production' where id = current_setting('tap.pc')::uuid$q$, 1, 'the Pending order starts production');
select tap.ok((select completion_on is not null and completion_on = production_ends_on from public.orders_list where id = current_setting('tap.pc')::uuid), 'once in production the estimated completion shows');
select tap.ok((select production_ends_on is null from public.orders where id = current_setting('tap.pc')::uuid) is false, 'production_ends_on is set once the order leaves Pending');
select tap.ok((select production_ends_on = public.add_business_days(cycle_started_on, 10) and cycle_started_on is not null from public.orders where id = current_setting('tap.pc')::uuid), 'production days count from the day the order left Pending');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$insert into public.orders (workspace_id, order_date, supplier_id, status, production_days) values (current_setting('tap.ws_a')::uuid, date '2026-10-05', current_setting('tap.a_supplier')::uuid, 'pending', 10)$q$, 1, 'a second Pending order');
select tap.ok((select production_ends_on is null from public.orders where order_date = date '2026-10-05' and status = 'pending' and workspace_id = current_setting('tap.ws_a')::uuid), 'a Pending order has no estimated ready date');
select tap.count_is($q$select 1 from public.projected_payments p join public.orders o on o.id = p.order_id where o.status = 'pending'$q$, 0, 'Pending orders are left out of projected payments');
select tap.logout();

-- ---- AI daily summary cache (decision 181) ----
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$insert into public.daily_summaries (workspace_id, summary_date, insights, model) values (current_setting('tap.ws_a')::uuid, date '2026-12-20', '[{"title":"x"}]'::jsonb, 'm')$q$, 1, 'a Member can save the day''s summary');
select tap.affects($q$update public.daily_summaries set insights = '[]'::jsonb where workspace_id = current_setting('tap.ws_a')::uuid and summary_date = date '2026-12-20'$q$, 1, 'a Member can refresh it');
select tap.throws($q$insert into public.daily_summaries (workspace_id, summary_date, insights, model) values (current_setting('tap.ws_a')::uuid, date '2026-12-20', '[]'::jsonb, 'm')$q$, '23505', 'one summary per workspace per day');
select tap.throws($q$insert into public.daily_summaries (workspace_id, summary_date, insights, model) values (current_setting('tap.ws_a')::uuid, date '2026-12-21', '{"a":1}'::jsonb, 'm')$q$, '23514', 'insights must be a list');
select tap.throws($q$insert into public.daily_summaries (workspace_id, summary_date, insights, model) values (current_setting('tap.ws_b')::uuid, date '2026-12-20', '[]'::jsonb, 'm')$q$, '42501', 'a Member cannot write another workspace''s summary');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.daily_summaries$q$, 0, 'another workspace cannot read the summary');
select tap.logout();

-- ---- working capital estimate (decision 210) ----
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.affects($q$insert into public.working_capital_estimates (workspace_id, reason, source, currency, recommended, low, high, baseline, skus, inputs, narrative) values (current_setting('tap.ws_a')::uuid, 'manual', 'formula', 'USD', 5000, 4000, 6000, 5000, 10, '{}'::jsonb, '{}'::jsonb)$q$, 1, 'a Member can save an estimate');
select tap.throws($q$insert into public.working_capital_estimates (workspace_id, reason, source, currency, recommended, low, high, baseline, inputs, narrative) values (current_setting('tap.ws_a')::uuid, 'whenever', 'formula', 'USD', 1, 1, 1, 1, '{}'::jsonb, '{}'::jsonb)$q$, '23514', 'the reason must be a known one');
select tap.throws($q$insert into public.working_capital_estimates (workspace_id, reason, source, currency, recommended, low, high, baseline, inputs, narrative) values (current_setting('tap.ws_a')::uuid, 'manual', 'formula', 'USD', -1, 1, 1, 1, '{}'::jsonb, '{}'::jsonb)$q$, '23514', 'an estimate cannot be negative');
select tap.throws($q$insert into public.working_capital_estimates (workspace_id, reason, source, currency, recommended, low, high, baseline, inputs, narrative) values (current_setting('tap.ws_b')::uuid, 'manual', 'formula', 'USD', 1, 1, 1, 1, '{}'::jsonb, '{}'::jsonb)$q$, '42501', 'a Member cannot write another workspace''s estimate');
select tap.throws($q$update public.working_capital_estimates set recommended = 1$q$, '42501', 'estimates are only ever added, never changed');
select tap.affects($q$insert into public.working_capital_settings (workspace_id, saved_amount) values (current_setting('tap.ws_a')::uuid, 2500)$q$, 1, 'a Member can record the amount set aside');
select tap.affects($q$update public.working_capital_settings set saved_amount = 3000 where workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'and change it');
select tap.throws($q$update public.working_capital_settings set saved_amount = -5 where workspace_id = current_setting('tap.ws_a')::uuid$q$, '23514', 'the amount set aside cannot be negative');
select tap.affects($q$update public.working_capital_settings set approach = 'conservative' where workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'a Member can choose the working capital approach');
select tap.throws($q$update public.working_capital_settings set approach = 'reckless' where workspace_id = current_setting('tap.ws_a')::uuid$q$, '23514', 'the approach must be a known one');
select tap.affects($q$update public.working_capital_settings set saved_amount = null where workspace_id = current_setting('tap.ws_a')::uuid$q$, 1, 'the amount set aside can be unset so the approach can be saved alone');
select tap.affects($q$insert into public.working_capital_estimates (workspace_id, reason, source, currency, recommended, low, high, baseline, skus, inputs, narrative, approach) values (current_setting('tap.ws_a')::uuid, 'approach', 'formula', 'USD', 6000, 4000, 7500, 6000, 10, '{}'::jsonb, '{}'::jsonb, 'aggressive')$q$, 1, 'an estimate can be saved for an approach change');
select tap.throws($q$insert into public.working_capital_estimates (workspace_id, reason, source, currency, recommended, low, high, baseline, inputs, narrative, approach) values (current_setting('tap.ws_a')::uuid, 'manual', 'formula', 'USD', 1, 1, 1, 1, '{}'::jsonb, '{}'::jsonb, 'wild')$q$, '23514', 'an estimate records only a known approach');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.working_capital_estimates$q$, 0, 'another workspace cannot read the estimates');
select tap.count_is($q$select 1 from public.working_capital_settings$q$, 0, 'another workspace cannot read the amount set aside');
select tap.logout();

-- ---- to-do task order (decision 187) ----
select tap.login('11111111-1111-4111-8111-111111111111');
insert into public.tasks (workspace_id, title) values (current_setting('tap.ws_a')::uuid, 'Order A'), (current_setting('tap.ws_a')::uuid, 'Order B'), (current_setting('tap.ws_a')::uuid, 'Order C');
select tap.ok((select array_agg(title order by sort_order) = array['Order A','Order B','Order C'] from public.tasks where title like 'Order _'), 'new tasks go to the bottom, in the order they were added');
select set_config('tap.tc', (select id::text from public.tasks where title = 'Order C'), false);
select set_config('tap.ta', (select id::text from public.tasks where title = 'Order A'), false);
select set_config('tap.tb', (select id::text from public.tasks where title = 'Order B'), false);
select public.reorder_tasks(array[current_setting('tap.tc')::uuid, current_setting('tap.ta')::uuid, current_setting('tap.tb')::uuid]);
select tap.ok((select array_agg(title order by sort_order) = array['Order C','Order A','Order B'] from public.tasks where title like 'Order _'), 'the tasks now show in the order they were dropped in');
select tap.throws($q$select public.reorder_tasks(array[current_setting('tap.tc')::uuid, current_setting('tap.tc')::uuid])$q$, '22023', 'the same task twice is refused');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select public.reorder_tasks(array[current_setting('tap.ta')::uuid, current_setting('tap.tb')::uuid, current_setting('tap.tc')::uuid]);
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok((select array_agg(title order by sort_order) = array['Order C','Order A','Order B'] from public.tasks where title like 'Order _'), 'another workspace cannot reorder these tasks');
select tap.logout();

-- ---- channel sales (decision 284) ----
select tap.login('11111111-1111-4111-8111-111111111111');
select set_config('tap.sku', (select sku from public.products where workspace_id = current_setting('tap.ws_a')::uuid and archived_at is null order by sku limit 1), false);
select set_config('tap.rows', jsonb_build_array(
  jsonb_build_object('line_id','t1','order_ref','o1','sold_on','2026-12-01','quantity',2,'revenue',30,'currency','USD','listing_id','L1','variation','','title','A listing','sku', lower(current_setting('tap.sku'))),
  jsonb_build_object('line_id','t2','order_ref','o1','sold_on','2026-12-02','quantity',1,'revenue',9.5,'currency','USD','listing_id','L2','variation','Color: Red','title','Another','sku',''))::text, false);
select tap.ok(public.import_channel_sales(current_setting('tap.ws_a')::uuid, 'etsy', current_setting('tap.rows')::jsonb) = '{"added":2,"updated":0,"matched":1}'::jsonb, 'an import adds the sales and links the listing whose SKU matches');
select tap.ok(public.import_channel_sales(current_setting('tap.ws_a')::uuid, 'etsy', current_setting('tap.rows')::jsonb) = '{"added":0,"updated":2,"matched":0}'::jsonb, 'importing the same file again adds nothing');
select tap.ok((select sold = 2 and revenue = 30 from public.channel_listing_totals where listing_id = 'L1'), 'listing totals add up its sales');
select tap.affects($q$update public.channel_listings set product_id = null, matched_by = 'you' where listing_id = 'L1'$q$, 1, 'a member can unlink a listing');
select tap.ok((public.import_channel_sales(current_setting('tap.ws_a')::uuid, 'etsy', current_setting('tap.rows')::jsonb)->>'matched')::int = 0, 'a later import does not undo what a person chose');
select tap.throws($q$update public.channel_listings set title = 'x' where listing_id = 'L1'$q$, '42501', 'a listing''s title cannot be edited by hand');
select tap.throws($q$delete from public.channel_sales$q$, '42501', 'sales cannot be deleted by a client');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.count_is($q$select 1 from public.channel_listing_totals$q$, 0, 'another workspace sees no listings');
select tap.count_is($q$select 1 from public.channel_sales$q$, 0, 'another workspace sees no sales');
select tap.throws($q$select public.import_channel_sales(current_setting('tap.ws_a')::uuid, 'etsy', '[]'::jsonb)$q$, '42501', 'another workspace cannot import into this one');
select tap.logout();

-- ---- feature switches (decision 292) ----
select tap.login('11111111-1111-4111-8111-111111111111');
select tap.ok(not public.feature_enabled(current_setting('tap.ws_a')::uuid, 'sales'), 'a feature is off until switched on');
select tap.throws($q$select public.set_feature(current_setting('tap.ws_a')::uuid, 'sales', false, true)$q$, '42501', 'an owner who is not a platform admin cannot switch features');
select tap.throws($q$insert into public.platform_admins values (auth.uid())$q$, '42501', 'no one can make themselves a platform admin');
select tap.count_is($q$select 1 from public.feature_switches(current_setting('tap.ws_a')::uuid)$q$, 0, 'the switches are not listed to others');
select tap.logout();
insert into public.platform_admins values ('11111111-1111-4111-8111-111111111111');
select tap.login('11111111-1111-4111-8111-111111111111');
select public.set_feature(current_setting('tap.ws_a')::uuid, 'sales', false, true);
select tap.ok(public.feature_enabled(current_setting('tap.ws_a')::uuid, 'sales'), 'an admin can switch a feature on for their workspace');
select tap.logout();
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.ok(not public.feature_enabled(current_setting('tap.ws_a')::uuid, 'sales'), 'another workspace is told nothing about this one');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select public.set_feature(current_setting('tap.ws_a')::uuid, 'sales', false, false);
select public.set_feature(current_setting('tap.ws_a')::uuid, 'sales', true, true);
select tap.ok(public.feature_enabled(current_setting('tap.ws_a')::uuid, 'sales'), 'on for everyone covers a workspace without its own switch');
select tap.logout();

-- ---- delete an order (decision 294) ----
select tap.login('33333333-3333-4333-8333-333333333333');
select tap.throws($q$select public.delete_order(current_setting('tap.a_order')::uuid)$q$, 'P0002', 'another workspace cannot delete the order');
select tap.logout();
select tap.login('11111111-1111-4111-8111-111111111111');
select public.delete_order(current_setting('tap.a_order')::uuid);
select tap.count_is($q$select 1 from public.orders where id = current_setting('tap.a_order')::uuid$q$, 0, 'a deleted order is no longer listed');
select tap.count_is($q$select 1 from public.orders_list where id = current_setting('tap.a_order')::uuid$q$, 0, 'nor in the sorted list');
select tap.count_is($q$select 1 from public.order_lines where order_id = current_setting('tap.a_order')::uuid$q$, 0, 'its lines are hidden');
select tap.count_is($q$select 1 from public.payments where order_id = current_setting('tap.a_order')::uuid$q$, 0, 'its payments are hidden');
select tap.count_is($q$select 1 from public.files where order_id = current_setting('tap.a_order')::uuid$q$, 0, 'its files are hidden');
select tap.logout();
select tap.ok((select deleted_at is not null from public.orders where id = current_setting('tap.a_order')::uuid), 'the order is kept, marked deleted');

\echo 'ALL MILESTONE 1 DATABASE CHECKS PASSED'
rollback;
