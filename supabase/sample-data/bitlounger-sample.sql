-- FetchSpress sample data for BitLounger (generated from the prototype's sample data on 2026-12-11).
--
-- WHAT THIS DOES: replaces ALL suppliers, products, supplier prices, orders, payments, freight and inventory
-- in ONE workspace of yours with 2 suppliers, 12 products, 10 orders (with payments and freight) and
-- two inventory receipts. Categories and subcategories you already have are kept (missing ones are added). Nothing in any
-- other workspace is touched. The whole script is one transaction: if anything fails, nothing changes.
--
-- HOW TO RUN: Supabase dashboard -> SQL Editor -> New query -> paste this whole file, change the email on the
-- line marked CHANGE THIS to the email you sign in with, then Run. Use your TEST project only.
-- Dates are relative to the day this file was generated (2026-12-11); run it soon, or ask for a fresh copy.
--
-- It picks the first workspace (alphabetical) that you own, which is the one the app opens.

begin;

do $$
declare
  v_email text := 'CHANGE-ME@example.com';   -- <<< CHANGE THIS to your sign-in email
  v_user  uuid;
  ws      uuid;
  v_name  text;
  v_n     integer;
begin
  if v_email = 'CHANGE-ME@example.com' then
    raise exception 'Edit the line marked CHANGE THIS: put your sign-in email between the quotes.';
  end if;
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then raise exception 'No user with email % in this project.', v_email; end if;
  select w.id, w.name into ws, v_name
    from public.workspaces w join public.workspace_members m on m.workspace_id = w.id
   where m.user_id = v_user and m.role = 'owner'
   order by w.name limit 1;
  if ws is null then raise exception 'That user does not own a workspace yet. Sign in once and create one first.'; end if;
  raise notice 'Replacing the data in workspace "%" (%)', v_name, ws;

  -- ---- 1. wipe this workspace's business data. Triggers are switched off for the wipe only, because payments,
  --         audit history and inventory events are append-only by design.
  set local session_replication_role = replica;
  delete from public.inventory_events         where workspace_id = ws;
  delete from public.inventory_receipt_photos where workspace_id = ws;
  delete from public.inventory_receipt_lines  where workspace_id = ws;
  delete from public.inventory_receipts       where workspace_id = ws;
  delete from public.inventory_counters       where workspace_id = ws;
  delete from public.payments                 where workspace_id = ws;
  delete from public.order_freight_charges    where workspace_id = ws;
  delete from public.order_lines              where workspace_id = ws;
  delete from public.orders                   where workspace_id = ws;
  delete from public.order_counters           where workspace_id = ws;
  delete from public.supplier_products        where workspace_id = ws;
  delete from public.products                 where workspace_id = ws;
  delete from public.suppliers                where workspace_id = ws;
  delete from public.audit_events             where workspace_id = ws;
  set local session_replication_role = origin;

  -- ---- 2. categories and subcategories (kept if present)
  insert into public.categories (workspace_id, name) select ws, 'Nintendo' where not exists (select 1 from public.categories where workspace_id = ws and lower(name) = lower('Nintendo'));
  insert into public.categories (workspace_id, name) select ws, 'Sega' where not exists (select 1 from public.categories where workspace_id = ws and lower(name) = lower('Sega'));
  insert into public.categories (workspace_id, name) select ws, 'Sony' where not exists (select 1 from public.categories where workspace_id = ws and lower(name) = lower('Sony'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'DS/3DS' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('DS/3DS'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Dreamcast' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Sega') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Dreamcast'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Game Boy/Advance' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Game Boy/Advance'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'GameCube' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('GameCube'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Genesis / Mega Drive' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Sega') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Genesis / Mega Drive'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Master System' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Sega') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Master System'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'N64' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('N64'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'NES' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('NES'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'PSP' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Sony') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('PSP'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Playstation' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Sony') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Playstation'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'SNES' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('SNES'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Saturn' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Sega') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Saturn'));
  insert into public.subcategories (workspace_id, category_id, name) select ws, b.id, 'Switch' from public.categories b where b.workspace_id = ws and lower(b.name) = lower('Nintendo') and not exists (select 1 from public.subcategories s where s.workspace_id = ws and s.category_id = b.id and lower(s.name) = lower('Switch'));

  -- ---- 3. suppliers
  insert into public.suppliers (id, workspace_id, name, address, contact_name, phone, whatsapp, email, notes) values ('a50749e4-cae0-524c-9520-d9ec2b66df84', ws, 'Shenzhen Huachuang Craft Gift Co., Ltd.', null, null, null, null, null, 'Multispecialty Supplier. Sample record built from the Airtable export; contact details not included.');
  insert into public.suppliers (id, workspace_id, name, address, contact_name, phone, whatsapp, email, notes) values ('af80a4a0-5469-5873-bbbd-b9a171ba7551', ws, 'Anhui Yageli Display Co.,Ltd', null, null, null, null, null, 'Sample record built from the Airtable export; contact details not included.');

  -- ---- 4. products
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('45c8292a-f7a4-53a5-82d1-f5cc4379f08d', ws, 'Japanese Game Boy Game Box CartVault Display Case', 'BLCVGBJGB001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('Game Boy/Advance')), 4.85, 3.85, 0.9, 'in', '10794969990485', 15.00, 'Product line: CartVault Cases');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('0f51ace0-095d-53b3-8943-533e7240d51e', ws, 'Game Boy Color CartVault Display Case', 'BLCVGBCS001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('Game Boy/Advance')), 133.5, 78, 30.4, 'mm', '10794969990591', 14.00, 'Product line: CartVault Cases');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('a3f28e07-e9eb-5c5d-84f2-52e9479133bc', ws, 'Game Boy Game Box CartVault Display Case', 'BLCVGBGB001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('Game Boy/Advance')), 127, 129, 30.6, 'mm', '10794969989922', 17.00, 'Product line: CartVault Cases');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('d0c68e9e-bc6a-52a7-9295-9bd7da87951e', ws, 'Gamecube Game Case CartVault Display Case', 'BLCVGCGB001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('GameCube')), 137, 18, 194, 'mm', '10794969990799', 18.00, 'Product line: CartVault Cases');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('40c74a14-d7b8-5a6d-856e-57ffea48faa4', ws, 'Japanese SNES Game Box CartVault Display Case', 'BLCVSFJGB001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('SNES')), 110, 32, 192, 'mm', '10794969990652', 19.00, 'Product line: CartVault Cases. Outer size 118x41x207 mm');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('ce0787a9-207d-578c-aa5c-dfe0dd1ae0e3', ws, 'Game Boy Advance SP Console CartVault Display Case', 'BLCVGBSPS001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('Game Boy/Advance')), 92, 34, 100, 'mm', '10794969990058', 15.00, 'Product line: CartVault Cases');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('857746db-12e6-55f9-a429-bd15521e74d9', ws, 'DS Lite Console CartVault Display Case', 'BLCVDSLS001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('DS/3DS')), 142, 10, 125, 'mm', '10794969989991', 15.00, 'Product line: CartVault Cases. 4 mm UV-resistant acrylic, slide bottom');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('588ebb43-fc0d-5c49-908a-2c22a6897953', ws, 'Game Boy ClearStand 6GB Display Stand', 'BLCSGBC6001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('Game Boy/Advance')), null, null, null, 'mm', '10794969990553', 45.00, 'Product line: ClearStand Displays. Customized acrylic 6 cell stand with removable base');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('aad300ce-6a90-5d73-8b6c-6b0d90560bee', ws, '3DS XL Console CartVault Display Case', 'BLCV3DSXLS001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('DS/3DS')), 160, 94, 22, 'mm', '10794969990003', 16.00, 'Product line: CartVault Cases');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('41635d05-a833-5674-a0d7-bdeee5003d55', ws, 'Game Boy Color CartVault Reserve Display Case', 'BL-CVR-GBCS-001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Nintendo')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Nintendo') and lower(s.name) = lower('Game Boy/Advance')), 94, 48, 152, 'mm', '10613960878113', 18.99, 'Product line: CartVault Reserve. 200 piece minimum');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('71bee83c-5a67-51d8-bc99-cbe9ed3dbab2', ws, 'PS Vita CartStand Display Stand', 'BL-CTPSPS-001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Sony')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Sony') and lower(s.name) = lower('PSP')), 184, 50, 8, 'mm', '10613960878106', 13.00, 'Product line: CartStand. MOQ 100 sets, clear acrylic 8 mm + 5 mm');
  insert into public.products (id, workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value, dimension_unit, gtin, msrp, notes) values ('00c396cd-aa53-54a0-a07d-6a0347bb8824', ws, 'Sony PlayStation 3 Game Case CartVault Display Case', 'BLCVPS3GB001', (select id from public.categories where workspace_id = ws and lower(name) = lower('Sony')), (select s.id from public.subcategories s join public.categories b on b.id = s.category_id and b.workspace_id = s.workspace_id where s.workspace_id = ws and lower(b.name) = lower('Sony') and lower(s.name) = lower('Playstation')), 146, 26, 187, 'mm', '10613960878229', 17.00, 'Product line: CartVault Cases. MOQ 100 pieces, 4 mm clear acrylic');

  -- ---- 5. supplier prices
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 2.4100);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 2.9900);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '0f51ace0-095d-53b3-8943-533e7240d51e', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 3.2500);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 2.9200);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 3.3500);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 3.0500);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 4.2200);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 3.7600);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 5.1500);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'ce0787a9-207d-578c-aa5c-dfe0dd1ae0e3', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 1.6900);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'ce0787a9-207d-578c-aa5c-dfe0dd1ae0e3', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 3.1000);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '857746db-12e6-55f9-a429-bd15521e74d9', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 3.2500);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '588ebb43-fc0d-5c49-908a-2c22a6897953', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 11.0500);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 3.1600);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '41635d05-a833-5674-a0d7-bdeee5003d55', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 5.1700);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '71bee83c-5a67-51d8-bc99-cbe9ed3dbab2', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 1.2000);
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost) values (ws, '00c396cd-aa53-54a0-a07d-6a0347bb8824', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 3.2500);

  -- ---- 6. orders (inserted in order so numbers come out PO-00001, PO-00002, ...). Status is set after payments are in.
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('e85b1d89-1b2f-508e-99cb-8a255bd0aa53', ws, date '2026-07-14', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 'HC-26-0718', 'in_production', 29, 'https://www.17track.net/en/track?nums=HC260718');
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 500, 2.4100);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc', 300, 2.9200);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 300, 3.7600);
  insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', 'ocean_freight', 1180.00);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', 'deposit', 962.70, date '2026-07-15', 'WIRE-71042', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', 'balance', 2246.30, date '2026-08-24', 'WIRE-72988', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', 'shipping', 1180.00, date '2026-08-27', 'WIRE-73110', 'ocean_freight');
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('539d167d-df36-5cb3-9cd4-2b3ffe1300fa', ws, date '2026-08-13', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 'YG-26-0412', 'in_production', 25, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', '0f51ace0-095d-53b3-8943-533e7240d51e', 400, 3.2500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 300, 3.0500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', '857746db-12e6-55f9-a429-bd15521e74d9', 300, 3.2500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 200, 3.1600);
  insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'express', 420.00);
  insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'ocean_freight', 960.00);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'deposit', 1146.60, date '2026-08-14', 'WIRE-74455', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'balance', 2675.40, date '2026-09-17', 'WIRE-75120', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'shipping', 420.00, date '2026-09-19', 'CARD-1177', 'express');
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', 'shipping', 960.00, date '2026-09-21', 'WIRE-75302', 'ocean_freight');
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('56812b82-c5ac-59f0-aca7-0d80822b460e', ws, date '2026-09-07', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 'HC-26-0903', 'in_production', 20, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '56812b82-c5ac-59f0-aca7-0d80822b460e', 'ce0787a9-207d-578c-aa5c-dfe0dd1ae0e3', 600, 1.6900);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '56812b82-c5ac-59f0-aca7-0d80822b460e', '71bee83c-5a67-51d8-bc99-cbe9ed3dbab2', 500, 1.2000);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '56812b82-c5ac-59f0-aca7-0d80822b460e', '00c396cd-aa53-54a0-a07d-6a0347bb8824', 250, 3.2500);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '56812b82-c5ac-59f0-aca7-0d80822b460e', 'deposit', 1213.25, date '2026-09-08', 'WIRE-78001', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '56812b82-c5ac-59f0-aca7-0d80822b460e', 'balance', 1213.25, date '2026-10-05', 'WIRE-78702', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '56812b82-c5ac-59f0-aca7-0d80822b460e', 'shipping', 540.00, date '2026-10-07', 'CARD-1190', 'express');
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('4ea5ac28-a665-5f70-bac0-b5cbc8cddf94', ws, date '2026-09-27', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 'YG-26-0611', 'in_production', 22, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '4ea5ac28-a665-5f70-bac0-b5cbc8cddf94', '588ebb43-fc0d-5c49-908a-2c22a6897953', 100, 11.0500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '4ea5ac28-a665-5f70-bac0-b5cbc8cddf94', 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 200, 3.0500);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '4ea5ac28-a665-5f70-bac0-b5cbc8cddf94', 'deposit', 343.00, date '2026-09-28', 'WIRE-79310', null);
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('67a995fa-2638-547d-875a-6cc8bdffce15', ws, date '2026-10-14', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 'HC-26-1021', 'in_production', 20, 'https://www.17track.net/en/track?nums=HC261021');
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '67a995fa-2638-547d-875a-6cc8bdffce15', '41635d05-a833-5674-a0d7-bdeee5003d55', 200, 5.1700);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '67a995fa-2638-547d-875a-6cc8bdffce15', '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 200, 3.7600);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '67a995fa-2638-547d-875a-6cc8bdffce15', '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 300, 2.4100);
  insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (ws, '67a995fa-2638-547d-875a-6cc8bdffce15', 'ocean_freight', 720.00);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '67a995fa-2638-547d-875a-6cc8bdffce15', 'deposit', 752.70, date '2026-10-15', 'WIRE-80214', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '67a995fa-2638-547d-875a-6cc8bdffce15', 'balance', 1756.30, date '2026-11-11', 'WIRE-81020', null);
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('1bdd5156-7d7b-5245-b698-2b85508b4601', ws, date '2026-10-30', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 'YG-26-1105', 'in_production', 12, 'https://www.17track.net/en/track?nums=YG261105');
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '1bdd5156-7d7b-5245-b698-2b85508b4601', 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 300, 3.1600);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '1bdd5156-7d7b-5245-b698-2b85508b4601', '857746db-12e6-55f9-a429-bd15521e74d9', 200, 3.2500);
  insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (ws, '1bdd5156-7d7b-5245-b698-2b85508b4601', 'express', 310.00);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '1bdd5156-7d7b-5245-b698-2b85508b4601', 'deposit', 479.40, date '2026-10-31', 'WIRE-81877', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '1bdd5156-7d7b-5245-b698-2b85508b4601', 'balance', 1118.60, date '2026-11-17', 'WIRE-82640', null);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '1bdd5156-7d7b-5245-b698-2b85508b4601', 'shipping', 310.00, date '2026-11-18', 'CARD-1203', 'express');
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('3fba4a98-e599-560b-a717-66d68c882b55', ws, date '2026-10-24', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 'HC-26-1118', 'in_production', 28, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '3fba4a98-e599-560b-a717-66d68c882b55', '00c396cd-aa53-54a0-a07d-6a0347bb8824', 400, 3.2500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '3fba4a98-e599-560b-a717-66d68c882b55', 'ce0787a9-207d-578c-aa5c-dfe0dd1ae0e3', 400, 1.6900);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '3fba4a98-e599-560b-a717-66d68c882b55', '41635d05-a833-5674-a0d7-bdeee5003d55', 150, 5.1700);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '3fba4a98-e599-560b-a717-66d68c882b55', 'deposit', 825.45, date '2026-10-25', 'WIRE-83305', null);
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('a3c800d2-2edd-5a8f-9de4-50e8f6cdb7ef', ws, date '2026-11-11', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 'YG-26-1201', 'in_production', 24, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'a3c800d2-2edd-5a8f-9de4-50e8f6cdb7ef', 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 250, 3.0500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'a3c800d2-2edd-5a8f-9de4-50e8f6cdb7ef', '0f51ace0-095d-53b3-8943-533e7240d51e', 300, 3.2500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'a3c800d2-2edd-5a8f-9de4-50e8f6cdb7ef', '588ebb43-fc0d-5c49-908a-2c22a6897953', 60, 11.0500);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, 'a3c800d2-2edd-5a8f-9de4-50e8f6cdb7ef', 'deposit', 720.15, date '2026-11-12', 'WIRE-84470', null);
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('985b1a7d-caf9-5bba-adac-6b743d1b47dc', ws, date '2026-11-29', 'a50749e4-cae0-524c-9520-d9ec2b66df84', 'HC-26-1213', 'in_production', 28, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '985b1a7d-caf9-5bba-adac-6b743d1b47dc', '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 600, 2.4100);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '985b1a7d-caf9-5bba-adac-6b743d1b47dc', 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc', 400, 2.9200);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '985b1a7d-caf9-5bba-adac-6b743d1b47dc', '71bee83c-5a67-51d8-bc99-cbe9ed3dbab2', 400, 1.2000);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, '985b1a7d-caf9-5bba-adac-6b743d1b47dc', '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 250, 3.7600);
  insert into public.order_freight_charges (workspace_id, order_id, method, amount) values (ws, '985b1a7d-caf9-5bba-adac-6b743d1b47dc', 'ocean_freight', 880.00);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, freight_method) values (ws, '985b1a7d-caf9-5bba-adac-6b743d1b47dc', 'deposit', 1613.60, date '2026-11-30', 'WIRE-85012', null);
  insert into public.orders (id, workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, tracking_url) values ('d909c660-751f-5ea4-a481-9de39e764e53', ws, date '2026-12-09', 'af80a4a0-5469-5873-bbbd-b9a171ba7551', 'YG-Q-1207', 'in_production', 40, null);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'd909c660-751f-5ea4-a481-9de39e764e53', '857746db-12e6-55f9-a429-bd15521e74d9', 500, 3.2500);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'd909c660-751f-5ea4-a481-9de39e764e53', 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 300, 3.1600);
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, 'd909c660-751f-5ea4-a481-9de39e764e53', '588ebb43-fc0d-5c49-908a-2c22a6897953', 80, 11.0500);

  -- ---- 7. final order statuses
  update public.orders set status = 'delivered' where id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53';
  update public.orders set status = 'delivered' where id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa';
  update public.orders set status = 'delivered' where id = '56812b82-c5ac-59f0-aca7-0d80822b460e';
  update public.orders set status = 'canceled' where id = '4ea5ac28-a665-5f70-bac0-b5cbc8cddf94';
  update public.orders set status = 'shipped' where id = '67a995fa-2638-547d-875a-6cc8bdffce15';
  update public.orders set status = 'shipped' where id = '1bdd5156-7d7b-5245-b698-2b85508b4601';
  update public.orders set status = 'pending' where id = 'd909c660-751f-5ea4-a481-9de39e764e53';
  -- delivery dates (the system normally stamps today; the sample data has realistic past dates)
  set local session_replication_role = replica;
  update public.orders set delivered_on = date '2026-09-18' where id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53';
  update public.orders set delivered_on = date '2026-10-17' where id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa';
  update public.orders set delivered_on = date '2026-11-01' where id = '56812b82-c5ac-59f0-aca7-0d80822b460e';
  set local session_replication_role = origin;

  -- ---- 8. inventory: two received orders, then some cartons broken open (carton photos are not included)
  insert into public.inventory_receipts (workspace_id, order_id, created_at) values (ws, 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53', timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53'), '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 3, timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, '45c8292a-f7a4-53a5-82d1-f5cc4379f08d', 'receive', 3, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53' and l2.product_id = '45c8292a-f7a4-53a5-82d1-f5cc4379f08d'), timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53'), 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc', 2, timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc', 'receive', 2, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53' and l2.product_id = 'a3f28e07-e9eb-5c5d-84f2-52e9479133bc'), timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53'), '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 2, timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 'receive', 2, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = 'e85b1d89-1b2f-508e-99cb-8a255bd0aa53' and l2.product_id = '40c74a14-d7b8-5a6d-856e-57ffea48faa4'), timestamptz '2026-09-19T15:00:00.000Z');
  insert into public.inventory_receipts (workspace_id, order_id, created_at) values (ws, '539d167d-df36-5cb3-9cd4-2b3ffe1300fa', timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa'), '0f51ace0-095d-53b3-8943-533e7240d51e', 4, timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, '0f51ace0-095d-53b3-8943-533e7240d51e', 'receive', 4, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa' and l2.product_id = '0f51ace0-095d-53b3-8943-533e7240d51e'), timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa'), 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 3, timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 'receive', 3, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa' and l2.product_id = 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e'), timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa'), '857746db-12e6-55f9-a429-bd15521e74d9', 3, timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, '857746db-12e6-55f9-a429-bd15521e74d9', 'receive', 3, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa' and l2.product_id = '857746db-12e6-55f9-a429-bd15521e74d9'), timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_receipt_lines (workspace_id, receipt_id, product_id, cartons, created_at) values (ws, (select id from public.inventory_receipts where workspace_id = ws and order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa'), 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 2, timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, receipt_line_id, created_at) values (ws, 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 'receive', 2, (select l2.id from public.inventory_receipt_lines l2 join public.inventory_receipts r2 on r2.id = l2.receipt_id where r2.workspace_id = ws and r2.order_id = '539d167d-df36-5cb3-9cd4-2b3ffe1300fa' and l2.product_id = 'aad300ce-6a90-5d73-8b6c-6b0d90560bee'), timestamptz '2026-10-18T15:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (ws, '40c74a14-d7b8-5a6d-856e-57ffea48faa4', 'break', 1, timestamptz '2026-11-21T16:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (ws, 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 'break', 1, timestamptz '2026-11-21T16:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (ws, 'aad300ce-6a90-5d73-8b6c-6b0d90560bee', 'break', 1, timestamptz '2026-11-21T16:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (ws, 'd0c68e9e-bc6a-52a7-9295-9bd7da87951e', 'break', 1, timestamptz '2026-11-21T16:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (ws, '0f51ace0-095d-53b3-8943-533e7240d51e', 'break', 1, timestamptz '2026-11-21T16:00:00.000Z');
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons, created_at) values (ws, '0f51ace0-095d-53b3-8943-533e7240d51e', 'break', 1, timestamptz '2026-11-21T16:00:00.000Z');

  select count(*) into v_n from public.orders where workspace_id = ws;
  raise notice 'Done: % orders loaded into workspace "%".', v_n, v_name;
end $$;

commit;
