-- Backlog 64 (decision 149): Shopify now only accepts EXPIRING access tokens for its Admin API (an hour long, renewed with a
-- refresh token). The app stores both, encrypted, and renews the access token itself. Renewing replaces the stored value, and
-- Shopify retires the old refresh token when a new one is issued, so the replacement only goes through if nobody else has
-- renewed in the meantime: the caller says which stored value it started from (p_expected). False means "someone else got
-- there first; read the stored value again and use that". Quiet on purpose: no History entry for each renewal.

create function public.shopify_update_token(p_workspace_id uuid, p_expected text, p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_rows integer;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can use the Shopify connection' using errcode = '42501';
  end if;
  update public.shopify_connections set access_token_encrypted = p_token
   where workspace_id = p_workspace_id and access_token_encrypted = p_expected;
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end $$;

revoke all on function public.shopify_update_token(uuid, text, text) from public, anon;
grant execute on function public.shopify_update_token(uuid, text, text) to authenticated, service_role;
