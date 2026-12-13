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
