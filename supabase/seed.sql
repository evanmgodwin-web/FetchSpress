-- DEVELOPMENT / TEST SEED ONLY. Never run against production.
-- Creates three local users (password for all: password123), two workspaces, and realistic sample data.
-- Fixed ids make the isolation tests deterministic.
--   11111111-...  owner@bitlounger.test   Owner of BitLounger (pilot workspace)
--   22222222-...  member@bitlounger.test  Member of BitLounger
--   33333333-...  owner@acme.test         Owner of Acme Test Co (second tenant used for isolation checks)

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change_token_new, email_change)
select '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
       extensions.crypt('password123', extensions.gen_salt('bf')), now(),
       '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now(), '', '', '', ''
  from (values
    ('11111111-1111-4111-8111-111111111111'::uuid, 'owner@bitlounger.test'),
    ('22222222-2222-4222-8222-222222222222'::uuid, 'member@bitlounger.test'),
    ('33333333-3333-4333-8333-333333333333'::uuid, 'owner@acme.test')
  ) as u(id, email)
on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
  from auth.users u
 where u.email in ('owner@bitlounger.test', 'member@bitlounger.test', 'owner@acme.test')
   and not exists (select 1 from auth.identities i where i.user_id = u.id);

-- ---------------------------------------------------------------- BitLounger (pilot workspace)
do $$
declare
  ws        constant uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  v_owner   constant uuid := '11111111-1111-4111-8111-111111111111';
  v_member  constant uuid := '22222222-2222-4222-8222-222222222222';
  b_sega uuid; b_nintendo uuid; b_sony uuid;
  y_gen uuid; y_snes uuid; y_ps2 uuid;
  s_bright uuid; s_pixel uuid;
  p_gen uuid; p_snes uuid; p_ps2 uuid; p_hdmi uuid;
  v_order uuid;
begin
  perform private.provision_workspace(v_owner, 'BitLounger', 'USD', 'America/Chicago', ws);
  insert into public.workspace_members (workspace_id, user_id, role) values (ws, v_member, 'member');

  select id into b_sega     from public.categories where workspace_id = ws and name = 'Sega';
  select id into b_nintendo from public.categories where workspace_id = ws and name = 'Nintendo';
  select id into b_sony     from public.categories where workspace_id = ws and name = 'Sony';
  select id into y_gen  from public.subcategories where workspace_id = ws and category_id = b_sega     and name = 'Genesis / Mega Drive';
  select id into y_snes from public.subcategories where workspace_id = ws and category_id = b_nintendo and name = 'Super Nintendo';
  select id into y_ps2  from public.subcategories where workspace_id = ws and category_id = b_sony     and name = 'PlayStation 2';

  insert into public.suppliers (workspace_id, name, address, contact_name, phone, whatsapp, email, notes, created_by)
  values (ws, 'Shenzhen Brightwave Electronics Co.', 'Bldg 7, Longhua Industrial Park, Shenzhen, Guangdong, China',
          'Lily Chen', '+86 755 0123 4567', '+86 138 0013 8000', 'lily@brightwave.example',
          'Sample supplier for local development.', v_owner)
  returning id into s_bright;
  insert into public.suppliers (workspace_id, name, contact_name, phone, whatsapp, email, created_by)
  values (ws, 'Dongguan Pixelcraft Manufacturing', 'Marcus Wu', '0769 8800 1122', '+86 139 0000 1234',
          'marcus@pixelcraft.example', v_owner)
  returning id into s_pixel;

  insert into public.products (workspace_id, name, sku, category_id, subcategory_id, length_value, width_value, height_value,
                               dimension_unit, gtin, msrp, created_by)
  values (ws, 'Wireless 6-Button Controller (Genesis / Mega Drive)', 'BL-GEN-6B-BK', b_sega, y_gen,
          15, 10, 5, 'cm', '812345000016', 24.99, v_owner)
  returning id into p_gen;
  insert into public.products (workspace_id, name, sku, category_id, subcategory_id, gtin, msrp, created_by)
  values (ws, 'USB Controller Adapter (Super Nintendo)', 'BL-SNES-USB', b_nintendo, y_snes, '001234567895', 19.99, v_owner)
  returning id into p_snes;
  insert into public.products (workspace_id, name, sku, category_id, subcategory_id, gtin, msrp, created_by)
  values (ws, '8 MB Memory Card (PlayStation 2)', 'BL-PS2-MC8', b_sony, y_ps2, '0036000291452', 14.99, v_owner)
  returning id into p_ps2;
  insert into public.products (workspace_id, name, sku, gtin, msrp, notes, created_by)
  values (ws, 'HDMI Cable 1.8 m (universal)', 'BL-HDMI-180', '614141007349', 12.00, 'No category or subcategory.', v_owner)
  returning id into p_hdmi;

  -- One SKU, two supplier prices (acceptance test for milestone 2).
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost, created_by) values
    (ws, p_gen,  s_bright, 8.4000, v_owner),
    (ws, p_gen,  s_pixel,  7.9500, v_owner),
    (ws, p_snes, s_bright, 5.2500, v_owner),
    (ws, p_ps2,  s_bright, 3.1000, v_owner),
    (ws, p_hdmi, s_pixel,  1.8500, v_owner);

  -- One realistic multi-product order with a deposit. Product subtotal = 4,200 + 1,575 + 1,240 = 7,015.00.
  insert into public.orders (workspace_id, order_date, supplier_id, supplier_invoice_number, status, production_days, created_by)
  values (ws, date '2026-11-12', s_bright, 'BW-2026-1187', 'in_production', 20, v_owner)
  returning id into v_order;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values
    (ws, v_order, p_gen,  500, 8.4000),
    (ws, v_order, p_snes, 300, 5.2500),
    (ws, v_order, p_ps2,  400, 3.1000);
  insert into public.payments (workspace_id, order_id, type, amount, payment_date, confirmation_number, created_by)
  values (ws, v_order, 'deposit', 2104.50, date '2026-11-13', 'WIRE-88421', v_owner);   -- 30% deposit
end $$;

-- ---------------------------------------------------------------- Acme Test Co (second tenant)
do $$
declare
  ws        constant uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  v_owner   constant uuid := '33333333-3333-4333-8333-333333333333';
  s uuid; p uuid; v_order uuid;
begin
  perform private.provision_workspace(v_owner, 'Acme Test Co', 'USD', 'America/New_York', ws);
  insert into public.suppliers (workspace_id, name, created_by) values (ws, 'Acme Widgets Ltd', v_owner) returning id into s;
  -- Same SKU as BitLounger on purpose: SKU uniqueness is per workspace.
  insert into public.products (workspace_id, name, sku, msrp, created_by)
  values (ws, 'Isolation test product', 'BL-GEN-6B-BK', 30.00, v_owner) returning id into p;
  insert into public.supplier_products (workspace_id, product_id, supplier_id, current_unit_cost, created_by)
  values (ws, p, s, 10.0000, v_owner);
  insert into public.orders (workspace_id, order_date, supplier_id, production_days, created_by)
  values (ws, date '2026-11-01', s, 30, v_owner) returning id into v_order;
  insert into public.order_lines (workspace_id, order_id, product_id, quantity, unit_cost) values (ws, v_order, p, 10, 10.0000);
end $$;
