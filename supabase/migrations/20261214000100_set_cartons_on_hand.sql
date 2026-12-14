-- Set cartons on hand directly (requirements decision 134): a person types the real count for a product (opening stock when a
-- business first starts, or a correction after a recount). Stored as one more event in the carton log, never as an edit, so the
-- history stays complete and the total is still "events added up".
--   adjust_up   = the count was raised to match reality (cartons = how many were added)
--   adjust_down = the count was lowered to match reality (cartons = how many were removed)
-- Reorder flag: after a break or a count change, 1 carton or fewer left flags the product; receiving cartons clears it.

alter type public.inventory_event_type add value if not exists 'adjust_up';
alter type public.inventory_event_type add value if not exists 'adjust_down';

-- The new values are compared as text below so this file also works inside one transaction (a new enum value cannot be
-- used by name until the transaction that added it has finished).
create or replace view public.inventory_levels with (security_invoker = true) as
select p.workspace_id, p.id as product_id,
       coalesce(s.on_hand, 0)::integer as cartons_on_hand,
       coalesce(l.last_type is not null and l.last_type::text <> 'receive' and coalesce(s.on_hand, 0) <= 1, false) as needs_reorder,
       case when l.last_type is null then 'none'
            when coalesce(s.on_hand, 0) <= 0 then 'out'
            when l.last_type::text <> 'receive' and s.on_hand <= 1 then 'reorder'
            else 'ok' end as stock_status
from public.products p
left join lateral (
  select sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end) as on_hand
    from public.inventory_events e
   where e.workspace_id = p.workspace_id and e.product_id = p.id and e.voided_at is null) s on true
left join lateral (
  select e.event_type as last_type
    from public.inventory_events e
   where e.workspace_id = p.workspace_id and e.product_id = p.id and e.voided_at is null
   order by e.seq desc limit 1) l on true;

-- break_carton and undo_carton_break add events up the same way, so they must understand the new types.
create or replace function public.break_carton(p_product_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_on_hand integer; v_event uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select p.workspace_id into v_ws from public.products p where p.id = p_product_id for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select coalesce(sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end), 0) into v_on_hand
    from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = p_product_id and e.voided_at is null;
  if v_on_hand <= 0 then
    raise exception 'no cartons on hand to break' using errcode = 'check_violation';
  end if;
  insert into public.inventory_events (workspace_id, product_id, event_type, cartons)
    values (v_ws, p_product_id, 'break', 1) returning id into v_event;
  perform private.log_audit(v_ws, 'products', p_product_id, 'carton_break',
    jsonb_build_object('cartons_on_hand', v_on_hand), jsonb_build_object('cartons_on_hand', v_on_hand - 1));
  return jsonb_build_object('event_id', v_event, 'cartons_on_hand', v_on_hand - 1, 'needs_reorder', (v_on_hand - 1) <= 1);
end $$;

create or replace function public.undo_carton_break(p_event_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_prod uuid; v_on_hand integer; v_last_type public.inventory_event_type; ev public.inventory_events;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select e.workspace_id, e.product_id into v_ws, v_prod from public.inventory_events e where e.id = p_event_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'carton break not found' using errcode = 'P0002';
  end if;
  perform 1 from public.products p where p.id = v_prod for update;   -- same lock order as break_carton
  select * into ev from public.inventory_events e where e.id = p_event_id for update;
  if ev.event_type <> 'break' or ev.voided_at is not null then
    raise exception 'only a break that has not been undone can be undone' using errcode = 'check_violation';
  end if;
  if ev.created_by is distinct from auth.uid() or ev.created_at < now() - interval '15 minutes' then
    raise exception 'you can only undo your own break, within 15 minutes' using errcode = 'check_violation';
  end if;
  if ev.seq <> (select max(e.seq) from public.inventory_events e
                 where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null) then
    raise exception 'a newer inventory change exists for this product' using errcode = 'check_violation';
  end if;
  update public.inventory_events set voided_at = now(), voided_by = auth.uid() where id = p_event_id;
  select coalesce(sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end), 0) into v_on_hand
    from public.inventory_events e where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null;
  select e.event_type into v_last_type from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = v_prod and e.voided_at is null order by e.seq desc limit 1;
  perform private.log_audit(v_ws, 'products', v_prod, 'carton_break_undo',
    jsonb_build_object('cartons_on_hand', v_on_hand - 1), jsonb_build_object('cartons_on_hand', v_on_hand));
  return jsonb_build_object('cartons_on_hand', v_on_hand,
                            'needs_reorder', coalesce(v_last_type::text <> 'receive' and v_on_hand <= 1, false));
end $$;

-- set_cartons_on_hand: makes the count for one product exactly p_cartons (0 to 9999) by logging the difference.
-- Returns {changed, previous, cartons_on_hand, needs_reorder}. Entering the number it already has changes nothing.
create function public.set_cartons_on_hand(p_product_id uuid, p_cartons integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid; v_prev integer; v_delta integer; v_left integer; v_type public.inventory_event_type;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_cartons is null or p_cartons not between 0 and 9999 then
    raise exception 'cartons on hand must be a whole number from 0 to 9999' using errcode = 'check_violation';
  end if;
  -- Locking the product row serialises this with breaks and other counts, so the number it reads cannot go stale.
  select p.workspace_id into v_ws from public.products p where p.id = p_product_id for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'product not found' using errcode = 'P0002';
  end if;
  select coalesce(sum(case e.event_type::text when 'receive' then e.cartons when 'adjust_up' then e.cartons else -e.cartons end), 0) into v_prev
    from public.inventory_events e
   where e.workspace_id = v_ws and e.product_id = p_product_id and e.voided_at is null;
  v_delta := p_cartons - v_prev;
  if v_delta = 0 then
    return jsonb_build_object('changed', false, 'previous', v_prev, 'cartons_on_hand', v_prev,
                              'needs_reorder', exists (select 1 from public.inventory_levels l where l.product_id = p_product_id and l.needs_reorder));
  end if;
  v_type := case when v_delta > 0 then 'adjust_up' else 'adjust_down' end;
  v_left := abs(v_delta);
  while v_left > 0 loop   -- one event holds at most 9999 cartons; a very large correction is logged in pieces
    insert into public.inventory_events (workspace_id, product_id, event_type, cartons)
      values (v_ws, p_product_id, v_type, least(v_left, 9999));
    v_left := v_left - least(v_left, 9999);
  end loop;
  perform private.log_audit(v_ws, 'products', p_product_id, 'carton_count_set',
    jsonb_build_object('cartons_on_hand', v_prev), jsonb_build_object('cartons_on_hand', p_cartons));
  return jsonb_build_object('changed', true, 'previous', v_prev, 'cartons_on_hand', p_cartons, 'needs_reorder', p_cartons <= 1);
end $$;

revoke all on function public.set_cartons_on_hand(uuid, integer) from public, anon;
grant execute on function public.set_cartons_on_hand(uuid, integer) to authenticated, service_role;
