-- Sort order for categories and subcategories (decision 93, backlog item 15).
-- Until now both were listed alphabetically. Each now has a position the person can change by dragging.
-- Existing rows keep their current (alphabetical) order; new rows go to the end of their list.

alter table public.categories    add column sort_order integer not null default 0;
alter table public.subcategories add column sort_order integer not null default 0;

-- Number the existing rows in the order people see today: categories by name within a workspace,
-- subcategories by name within their category.
update public.categories c set sort_order = n.pos
  from (select id, row_number() over (partition by workspace_id order by lower(name), id) as pos from public.categories) n
 where n.id = c.id;
update public.subcategories s set sort_order = n.pos
  from (select id, row_number() over (partition by category_id order by lower(name), id) as pos from public.subcategories) n
 where n.id = s.id;

-- A new row that does not say where it goes is placed after the others.
create function private.set_category_sort_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sort_order = 0 then
    new.sort_order := coalesce((select max(sort_order) from public.categories where workspace_id = new.workspace_id), 0) + 1;
  end if;
  return new;
end $$;

create function private.set_subcategory_sort_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sort_order = 0 then
    new.sort_order := coalesce((select max(sort_order) from public.subcategories where category_id = new.category_id), 0) + 1;
  end if;
  return new;
end $$;

create trigger categories_sort_order    before insert on public.categories    for each row execute function private.set_category_sort_order();
create trigger subcategories_sort_order before insert on public.subcategories for each row execute function private.set_subcategory_sort_order();

-- Saves a new order for every category of a workspace. The list must contain each of the workspace's categories
-- exactly once, so a list that went stale (someone added or removed one meanwhile) is refused, not half applied.
create function public.reorder_categories(p_workspace uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 1000
     or (select count(distinct x) from unnest(coalesce(p_ids, '{}')) x) <> coalesce(array_length(p_ids, 1), 0)
     or coalesce(array_length(p_ids, 1), 0) <> (select count(*) from public.categories where workspace_id = p_workspace)
     or exists (select 1 from unnest(coalesce(p_ids, '{}')) x where x not in (select id from public.categories where workspace_id = p_workspace)) then
    raise exception 'The list of categories changed. Refresh the page and try again.' using errcode = '22023';
  end if;
  update public.categories c set sort_order = t.pos
    from unnest(p_ids) with ordinality as t(id, pos)
   where c.id = t.id and c.workspace_id = p_workspace;
end $$;

-- The same for the subcategories of one category.
create function public.reorder_subcategories(p_workspace uuid, p_category uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 1000
     or (select count(distinct x) from unnest(coalesce(p_ids, '{}')) x) <> coalesce(array_length(p_ids, 1), 0)
     or coalesce(array_length(p_ids, 1), 0) <> (select count(*) from public.subcategories where workspace_id = p_workspace and category_id = p_category)
     or exists (select 1 from unnest(coalesce(p_ids, '{}')) x where x not in (select id from public.subcategories where workspace_id = p_workspace and category_id = p_category)) then
    raise exception 'The list of subcategories changed. Refresh the page and try again.' using errcode = '22023';
  end if;
  update public.subcategories s set sort_order = t.pos
    from unnest(p_ids) with ordinality as t(id, pos)
   where s.id = t.id and s.workspace_id = p_workspace and s.category_id = p_category;
end $$;

revoke all on function public.reorder_categories(uuid, uuid[]) from public, anon;
revoke all on function public.reorder_subcategories(uuid, uuid, uuid[]) from public, anon;
grant execute on function public.reorder_categories(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.reorder_subcategories(uuid, uuid, uuid[]) to authenticated, service_role;
