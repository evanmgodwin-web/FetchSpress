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
