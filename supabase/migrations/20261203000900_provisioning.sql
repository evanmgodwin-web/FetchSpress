-- Milestone 1 / 09: workspace provisioning (service role / SQL editor only) and default lookup values.

create function private.seed_default_lookups(p_workspace uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with b as (
    insert into public.brands (workspace_id, name)
    values (p_workspace, 'Nintendo'), (p_workspace, 'Sega'), (p_workspace, 'Sony')
    returning id, name
  )
  insert into public.systems (workspace_id, brand_id, name)
  select p_workspace, b.id, s.system_name
    from b
    join (values
      ('Nintendo', 'NES'), ('Nintendo', 'Super Nintendo'), ('Nintendo', 'Nintendo 64'),
      ('Nintendo', 'GameCube'), ('Nintendo', 'Game Boy'),
      ('Sega', 'Master System'), ('Sega', 'Genesis / Mega Drive'), ('Sega', 'Saturn'), ('Sega', 'Dreamcast'),
      ('Sony', 'PlayStation'), ('Sony', 'PlayStation 2'), ('Sony', 'PSP')
    ) as s(brand_name, system_name) on s.brand_name = b.name;
end $$;

-- Creates a workspace, makes p_owner its Owner, and seeds editable example brands/systems.
create function private.provision_workspace(
  p_owner uuid, p_name text, p_currency text default 'USD', p_timezone text default 'UTC',
  p_workspace_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  insert into public.workspaces (id, name, currency, timezone, created_by)
  values (coalesce(p_workspace_id, gen_random_uuid()), p_name, p_currency, p_timezone, p_owner)
  returning id into v_ws;
  insert into public.workspace_members (workspace_id, user_id, role) values (v_ws, p_owner, 'owner');
  perform private.seed_default_lookups(v_ws);
  return v_ws;
end $$;

revoke all on function private.seed_default_lookups(uuid), private.provision_workspace(uuid, text, text, text, uuid) from public;
grant execute on function private.provision_workspace(uuid, text, text, text, uuid) to service_role;
