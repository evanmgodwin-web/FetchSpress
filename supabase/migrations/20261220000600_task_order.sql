-- To-do tasks can be put in any order (requirements decision 187, requested Dec 20 2026).
-- sort_order holds the order of Open and On hold tasks (smaller shows first). New tasks go to the bottom. Existing tasks keep the
-- order they were shown in until now (soonest due first, undated last, then oldest first). reorder_tasks() re-deals the same set of
-- order numbers among the tasks it is given, so a task moved on screen lands exactly where it was dropped and every task
-- that was not moved keeps its place relative to the tasks of other statuses. Row-level security still applies (security invoker).

alter table public.tasks add column sort_order integer not null default 0;

alter table public.tasks disable trigger user;
update public.tasks t set sort_order = r.rn
from (select id, row_number() over (partition by workspace_id order by due_on nulls last, created_at, id)::integer as rn from public.tasks) r
where t.id = r.id;
alter table public.tasks enable trigger user;

create function private.tasks_sort_order() returns trigger language plpgsql set search_path = '' as $$
begin
  new.sort_order := coalesce((select max(t.sort_order) from public.tasks t where t.workspace_id = new.workspace_id), 0) + 1;
  return new;
end $$;
create trigger tasks_sort_order before insert on public.tasks for each row execute function private.tasks_sort_order();

create function public.reorder_tasks(p_ids uuid[]) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if p_ids is null or cardinality(p_ids) = 0 then return; end if;
  if cardinality(p_ids) > 500 then raise exception 'too many tasks' using errcode = '22023'; end if;
  if (select count(distinct x) from unnest(p_ids) x) <> cardinality(p_ids) then raise exception 'duplicate task ids' using errcode = '22023'; end if;
  with wanted as (select x.id, x.ord from unnest(p_ids) with ordinality as x(id, ord)),
       slots as (select t.sort_order, row_number() over (order by t.sort_order, t.id) as rn from public.tasks t where t.id = any (p_ids))
  update public.tasks t set sort_order = s.sort_order
  from wanted w join slots s on s.rn = w.ord
  where t.id = w.id and t.sort_order is distinct from s.sort_order;
end $$;
revoke all on function public.reorder_tasks(uuid[]) from public;
grant execute on function public.reorder_tasks(uuid[]) to authenticated;
