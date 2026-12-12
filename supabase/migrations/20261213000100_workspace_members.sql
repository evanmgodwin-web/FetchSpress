-- Workspace page (decision 74): see the team, invite people by email, change roles, remove people.
--
-- The app never reads auth.users directly (clients cannot). Three things need the database to do it for them:
--   * showing members' email addresses (workspace_roster, members of that workspace only),
--   * inviting by email (invite_member, owners only), and
--   * joining when the invited person signs up or signs in (claim_my_invites, for their own confirmed email only).
-- Changing a role and removing a member stay plain table writes under the existing owner-only policies, and the
-- existing trigger still guarantees a workspace keeps at least one owner.

create table public.workspace_invites (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email        text not null check (email = lower(btrim(email)) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' and length(email) <= 254),
  role         public.workspace_role not null default 'member',
  invited_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '14 days',
  unique (workspace_id, id),
  unique (workspace_id, email)
);
alter table public.workspace_invites enable row level security;
grant select on public.workspace_invites to authenticated;
grant all on public.workspace_invites to service_role;
create policy workspace_invites_select on public.workspace_invites for select to authenticated
  using (workspace_id in (select private.owner_workspace_ids()));      -- only owners see pending invites; writes go through functions

-- ------------------------------------------------------------------ the team, with email addresses
create function public.workspace_roster(p_workspace_id uuid)
returns table (user_id uuid, email text, role public.workspace_role, joined_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.member_workspace_ids()) then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.created_at
      from public.workspace_members m
      join auth.users u on u.id = m.user_id
     where m.workspace_id = p_workspace_id
     order by (m.role = 'owner') desc, u.email;
end $$;

-- ------------------------------------------------------------------ invite
create function public.invite_member(p_workspace_id uuid, p_email text, p_role public.workspace_role default 'member')
returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(coalesce(p_email, ''))); v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can invite people' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or length(v_email) > 254 then
    raise exception 'enter a valid email address' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.workspace_members m join auth.users u on u.id = m.user_id
              where m.workspace_id = p_workspace_id and lower(u.email) = v_email) then
    raise exception 'that person is already a member' using errcode = 'unique_violation';
  end if;
  if (select count(*) from public.workspace_invites i where i.workspace_id = p_workspace_id and i.email <> v_email) >= 25 then
    raise exception 'too many pending invites; cancel some first' using errcode = 'check_violation';
  end if;
  insert into public.workspace_invites (workspace_id, email, role) values (p_workspace_id, v_email, p_role)
    on conflict (workspace_id, email) do update set role = excluded.role, invited_by = auth.uid(), created_at = now(), expires_at = now() + interval '14 days'
    returning id into v_id;
  perform private.log_audit(p_workspace_id, 'workspace_invites', v_id, 'member_invited', null, jsonb_build_object('email', v_email, 'role', p_role));
  return v_id;
end $$;

create function public.cancel_invite(p_invite_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_email text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select i.workspace_id, i.email into v_ws, v_email from public.workspace_invites i where i.id = p_invite_id;
  if not found or v_ws not in (select private.owner_workspace_ids()) then
    raise exception 'invite not found' using errcode = 'P0002';
  end if;
  delete from public.workspace_invites where id = p_invite_id;
  perform private.log_audit(v_ws, 'workspace_invites', p_invite_id, 'invite_canceled', jsonb_build_object('email', v_email), null);
end $$;

-- ------------------------------------------------------------------ join when invited
-- Called after sign-in (and when a signed-in person has no workspace yet). Only a CONFIRMED email address counts,
-- so nobody can join by signing up with an address they do not own. Returns how many workspaces were joined.
create function public.claim_my_invites() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_email text; r record; v_n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null then
    return 0;
  end if;
  for r in delete from public.workspace_invites i where i.email = v_email returning i.* loop
    if r.expires_at > now() then
      insert into public.workspace_members (workspace_id, user_id, role) values (r.workspace_id, auth.uid(), r.role)
        on conflict (workspace_id, user_id) do nothing;
      perform private.log_audit(r.workspace_id, 'workspace_members', auth.uid(), 'member_joined', null, jsonb_build_object('role', r.role));
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;

-- ------------------------------------------------------------------ who may call what
revoke all on function public.workspace_roster(uuid), public.invite_member(uuid, text, public.workspace_role),
                       public.cancel_invite(uuid), public.claim_my_invites() from public, anon;
grant execute on function public.workspace_roster(uuid), public.invite_member(uuid, text, public.workspace_role),
                          public.cancel_invite(uuid), public.claim_my_invites() to authenticated, service_role;
