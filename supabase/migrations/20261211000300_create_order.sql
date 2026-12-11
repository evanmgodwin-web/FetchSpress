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
