-- Feature switches (decision 292): a part of the app can be on for one workspace, for every workspace, or off.
-- Only a platform admin can change them. Admins are added by hand in the database; the app cannot add one.

create table public.platform_admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
create table public.feature_flags (
  key        text primary key,
  on_for_all boolean not null default false
);
create table public.workspace_features (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  key          text not null references public.feature_flags (key) on delete cascade,
  primary key (workspace_id, key)
);
-- No policies: clients reach these tables only through the functions below.
alter table public.platform_admins enable row level security;
alter table public.feature_flags enable row level security;
alter table public.workspace_features enable row level security;
revoke all on public.platform_admins, public.feature_flags, public.workspace_features from anon, authenticated;

insert into public.feature_flags (key) values ('sales');

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins a where a.user_id = auth.uid());
$$;

create function public.feature_enabled(p_workspace_id uuid, p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_workspace_id in (select private.member_workspace_ids()), false) and (
    exists (select 1 from public.feature_flags f where f.key = p_key and f.on_for_all)
    or exists (select 1 from public.workspace_features w where w.workspace_id = p_workspace_id and w.key = p_key));
$$;

-- What the switches screen shows. Returns no rows to anyone but an admin.
create function public.feature_switches(p_workspace_id uuid) returns table (key text, on_here boolean, on_for_all boolean)
language sql stable security definer set search_path = '' as $$
  select f.key, exists (select 1 from public.workspace_features w where w.workspace_id = p_workspace_id and w.key = f.key), f.on_for_all
    from public.feature_flags f
   where public.is_platform_admin()
   order by f.key;
$$;

create function public.set_feature(p_workspace_id uuid, p_key text, p_everyone boolean, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then
    raise exception 'only a platform admin can change feature switches' using errcode = '42501';
  end if;
  if not exists (select 1 from public.feature_flags f where f.key = p_key) then
    raise exception 'no such feature' using errcode = '22023';
  end if;
  if p_everyone then
    update public.feature_flags set on_for_all = p_on where key = p_key;
  elsif p_workspace_id is null or p_workspace_id not in (select private.member_workspace_ids()) then
    raise exception 'not a member of this workspace' using errcode = '42501';
  elsif p_on then
    insert into public.workspace_features (workspace_id, key) values (p_workspace_id, p_key) on conflict do nothing;
  else
    delete from public.workspace_features where workspace_id = p_workspace_id and key = p_key;
  end if;
end $$;

revoke all on function public.is_platform_admin(), public.feature_enabled(uuid, text), public.feature_switches(uuid), public.set_feature(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.is_platform_admin(), public.feature_enabled(uuid, text), public.feature_switches(uuid), public.set_feature(uuid, text, boolean, boolean) to authenticated;
