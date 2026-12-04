-- Milestone 1 / 02: workspaces, memberships, tenancy helpers.

create table public.workspaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (btrim(name) <> ''),
  currency    text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  timezone    text not null default 'UTC' check (private.is_valid_timezone(timezone)),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  row_version bigint not null default 1
);

create function private.workspaces_guard() returns trigger language plpgsql as $$
begin
  if new.currency is distinct from old.currency then
    raise exception 'workspace currency cannot be changed in Phase 1' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger workspaces_guard before update on public.workspaces
  for each row execute function private.workspaces_guard();
create trigger workspaces_touch before update on public.workspaces
  for each row execute function private.touch_row();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  role         public.workspace_role not null default 'member',
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);

-- A workspace must always keep at least one Owner.
create function private.protect_last_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_leaving boolean := false;
begin
  if old.role = 'owner' then
    if tg_op = 'DELETE' then
      v_leaving := true;
    else
      v_leaving := new.role <> 'owner' or new.workspace_id <> old.workspace_id or new.user_id <> old.user_id;
    end if;
    -- If the workspace itself is being deleted (cascade) the parent row is already gone: allow.
    if v_leaving
       and exists (select 1 from public.workspaces w where w.id = old.workspace_id)
       and not exists (select 1 from public.workspace_members m
                        where m.workspace_id = old.workspace_id and m.role = 'owner' and m.user_id <> old.user_id) then
      raise exception 'a workspace must keep at least one owner' using errcode = 'check_violation';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger workspace_members_protect_last_owner before update or delete on public.workspace_members
  for each row execute function private.protect_last_owner();

-- Tenancy helpers. SECURITY DEFINER so policies on workspace_members itself cannot recurse.
-- Returned as sets so policies can use "workspace_id in (select ...)", which Postgres evaluates once per query.
create function private.member_workspace_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.workspace_members m where m.user_id = (select auth.uid())
$$;

create function private.owner_workspace_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select m.workspace_id from public.workspace_members m
   where m.user_id = (select auth.uid()) and m.role = 'owner'
$$;

revoke all on function private.member_workspace_ids(), private.owner_workspace_ids() from public;
grant execute on function private.member_workspace_ids(), private.owner_workspace_ids()
  to authenticated, service_role;
