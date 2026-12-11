-- Self-service workspace creation for a signed-in user (used by the app's first-run screen).
-- Workspace rows still cannot be inserted directly by clients; this function is the one sanctioned path.
-- It makes the caller the Owner and seeds the default brands and systems.

create function public.create_workspace(p_name text, p_currency text default 'USD', p_timezone text default 'UTC')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, ''));
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if v_name = '' or char_length(v_name) > 80 then
    raise exception 'workspace name must be 1 to 80 characters' using errcode = 'check_violation';
  end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then
    raise exception 'currency must be a 3-letter code such as USD' using errcode = 'check_violation';
  end if;
  if p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_timezone) then
    raise exception 'unknown time zone' using errcode = 'check_violation';
  end if;
  -- Guard against runaway creation: at most 5 workspaces created by one person.
  if (select count(*) from public.workspaces w where w.created_by = auth.uid()) >= 5 then
    raise exception 'workspace limit reached' using errcode = 'check_violation';
  end if;
  return private.provision_workspace(auth.uid(), v_name, p_currency, p_timezone);
end $$;

revoke all on function public.create_workspace(text, text, text) from public, anon;
grant execute on function public.create_workspace(text, text, text) to authenticated, service_role;
