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
