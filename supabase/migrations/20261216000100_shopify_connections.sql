-- Backlog 64, part A (decision 148): a workspace can be connected to one Shopify store.
--
-- The store's access token is stored ENCRYPTED. The app encrypts it with a key that lives only in the server's environment
-- (never in the database, the repo or the browser), so even someone who could read this table could not use the token.
-- On top of that, clients cannot read the token column at all: they can read who is connected (store, scopes, when) and
-- nothing else, and only Owners can connect, read the (encrypted) token for the server to use, or disconnect, through
-- functions that check ownership. The token is never written to the History.

create table public.shopify_connections (
  workspace_id            uuid primary key references public.workspaces (id),
  shop_domain             text not null check (shop_domain ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  access_token_encrypted  text not null check (btrim(access_token_encrypted) <> ''),
  scopes                  text not null default '',
  connected_by            uuid,
  connected_at            timestamptz not null default now()
);
alter table public.shopify_connections enable row level security;

-- Members can see that a store is connected, never the token.
grant select (workspace_id, shop_domain, scopes, connected_by, connected_at) on public.shopify_connections to authenticated;
create policy shopify_connections_select on public.shopify_connections for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));

create function public.shopify_save_connection(p_workspace_id uuid, p_shop text, p_token text, p_scopes text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prev text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can connect Shopify' using errcode = '42501';
  end if;
  select shop_domain into v_prev from public.shopify_connections where workspace_id = p_workspace_id;
  insert into public.shopify_connections (workspace_id, shop_domain, access_token_encrypted, scopes, connected_by, connected_at)
    values (p_workspace_id, p_shop, p_token, coalesce(p_scopes, ''), auth.uid(), now())
  on conflict (workspace_id) do update
    set shop_domain = excluded.shop_domain, access_token_encrypted = excluded.access_token_encrypted,
        scopes = excluded.scopes, connected_by = excluded.connected_by, connected_at = excluded.connected_at;
  perform private.log_audit(p_workspace_id, 'shopify_connections', p_workspace_id, 'shopify_connect',
    case when v_prev is null then null else jsonb_build_object('shop_domain', v_prev) end,
    jsonb_build_object('shop_domain', p_shop, 'scopes', coalesce(p_scopes, '')));
end $$;

-- The encrypted token, for the server to decrypt and use. Owners only.
create function public.shopify_connection_secret(p_workspace_id uuid) returns text
language plpgsql security definer stable set search_path = '' as $$
declare v_token text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can use the Shopify connection' using errcode = '42501';
  end if;
  select access_token_encrypted into v_token from public.shopify_connections where workspace_id = p_workspace_id;
  return v_token;
end $$;

create function public.shopify_disconnect(p_workspace_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_prev text;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_workspace_id not in (select private.owner_workspace_ids()) then
    raise exception 'only an owner can disconnect Shopify' using errcode = '42501';
  end if;
  delete from public.shopify_connections where workspace_id = p_workspace_id returning shop_domain into v_prev;
  if v_prev is not null then
    perform private.log_audit(p_workspace_id, 'shopify_connections', p_workspace_id, 'shopify_disconnect',
      jsonb_build_object('shop_domain', v_prev), null);
  end if;
end $$;

revoke all on function public.shopify_save_connection(uuid, text, text, text) from public, anon;
revoke all on function public.shopify_connection_secret(uuid) from public, anon;
revoke all on function public.shopify_disconnect(uuid) from public, anon;
grant execute on function public.shopify_save_connection(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.shopify_connection_secret(uuid) to authenticated, service_role;
grant execute on function public.shopify_disconnect(uuid) to authenticated, service_role;
