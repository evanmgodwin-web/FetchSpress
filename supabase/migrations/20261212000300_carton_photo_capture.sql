-- Storage part 3 (decision 69): carton photos, from the desktop or from a phone that scans a QR code.
--
-- A phone does not sign in. The desktop makes a CAPTURE LINK for one product line of one receipt; the QR code carries
-- the link's id (a random uuid, the secret). A link is valid for two hours, can be ended early, and lets whoever holds it
-- do exactly two things and nothing else: upload photos into that line's folder, and register them as that line's photos.
-- It cannot read anything except the product name, receipt number and photo count shown on the phone's page.
-- Anonymous people have no table access at all; everything goes through the functions below.

-- ------------------------------------------------------------------ capture links (no client access)
create table public.capture_links (
  id              uuid primary key default gen_random_uuid(),      -- the secret carried by the QR code
  workspace_id    uuid not null references public.workspaces (id) on delete cascade,
  receipt_id      uuid not null,
  receipt_line_id uuid not null,
  created_by      uuid default auth.uid() references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '2 hours',
  revoked_at      timestamptz,
  foreign key (workspace_id, receipt_id)      references public.inventory_receipts (workspace_id, id),
  foreign key (workspace_id, receipt_line_id) references public.inventory_receipt_lines (workspace_id, id)
);
create index capture_links_line_idx on public.capture_links (workspace_id, receipt_line_id);
alter table public.capture_links enable row level security;          -- no policies: functions only
grant all on public.capture_links to service_role;
revoke all on public.capture_links from anon, authenticated;

-- ------------------------------------------------------------------ the one rule that decides whether a path may be written
-- Photo paths are '<workspace>/receipts/<receipt>/<link or nothing>/<photo>.<ext>'.
-- For an anonymous upload the path must be '<workspace>/receipts/<receipt>/<link>/<uuid>.<ext>' and the link must be live.
create function private.capture_check(p_name text, p_max_objects integer) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_parts text[]; v_link uuid;
  v_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  v_parts := string_to_array(coalesce(p_name, ''), '/');
  if array_length(v_parts, 1) is distinct from 5
     or v_parts[2] <> 'receipts'
     or v_parts[1] !~ v_uuid or v_parts[3] !~ v_uuid or v_parts[4] !~ v_uuid
     or v_parts[5] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic)$' then
    return null;
  end if;
  v_link := v_parts[4]::uuid;
  if not exists (
    select 1 from public.capture_links c
     where c.id = v_link and c.workspace_id = v_parts[1]::uuid and c.receipt_id = v_parts[3]::uuid
       and c.revoked_at is null and c.expires_at > now()) then
    return null;
  end if;
  -- A stolen link cannot be used to fill the storage: at most p_max_objects files per link.
  if (select count(*) from storage.objects o
       where o.bucket_id = 'workspace-files'
         and o.name like v_parts[1] || '/receipts/' || v_parts[3] || '/' || v_parts[4] || '/%') >= p_max_objects then
    return null;
  end if;
  return v_link;
end $$;

create function public.capture_path_ok(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.capture_check(p_name, 60) is not null;
$$;

-- Anonymous upload policy: only into a live capture link's folder, only in the private bucket.
create policy "capture links upload carton photos" on storage.objects
  for insert to anon
  with check (bucket_id = 'workspace-files' and public.capture_path_ok(name));

-- ------------------------------------------------------------------ desktop: start and end a capture link
create function public.create_capture_link(p_line_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_receipt uuid; v_id uuid; v_exp timestamptz;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id, l.receipt_id into v_ws, v_receipt from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  -- One live link per line: a new QR code replaces the old one.
  update public.capture_links set revoked_at = now()
   where receipt_line_id = p_line_id and revoked_at is null;
  insert into public.capture_links (workspace_id, receipt_id, receipt_line_id)
    values (v_ws, v_receipt, p_line_id) returning id, expires_at into v_id, v_exp;
  return jsonb_build_object('link', v_id, 'expires_at', v_exp);
end $$;

create function public.end_capture_links(p_line_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id into v_ws from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  update public.capture_links set revoked_at = now() where receipt_line_id = p_line_id and revoked_at is null;
end $$;

-- ------------------------------------------------------------------ desktop: register a photo the member uploaded
create function public.add_receipt_photo(p_line_id uuid, p_path text, p_content_type text, p_size bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_receipt uuid; v_parts text[];
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select l.workspace_id, l.receipt_id into v_ws, v_receipt from public.inventory_receipt_lines l where l.id = p_line_id;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'receipt line not found' using errcode = 'P0002';
  end if;
  v_parts := string_to_array(coalesce(p_path, ''), '/');
  if array_length(v_parts, 1) is distinct from 4 or v_parts[1] <> v_ws::text or v_parts[2] <> 'receipts' or v_parts[3] <> v_receipt::text
     or v_parts[4] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic)$' then
    raise exception 'that photo path is not allowed' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'workspace-files' and o.name = p_path) then
    raise exception 'the photo was not uploaded' using errcode = 'check_violation';
  end if;
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes, created_by)
    values (v_ws, p_line_id, p_path, p_content_type, p_size, auth.uid());
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = p_line_id);
end $$;

-- ------------------------------------------------------------------ phone: what the page shows, and registering a photo
create function public.capture_info(p_link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'workspace_id', c.workspace_id, 'receipt_id', c.receipt_id,
           'product_name', p.name, 'sku', p.sku, 'receipt_number', r.receipt_number, 'cartons', l.cartons,
           'photos', (select count(*)::integer from public.inventory_receipt_photos ph where ph.workspace_id = l.workspace_id and ph.receipt_line_id = l.id),
           'expires_at', c.expires_at)
    from public.capture_links c
    join public.inventory_receipt_lines l on l.workspace_id = c.workspace_id and l.id = c.receipt_line_id
    join public.inventory_receipts r on r.workspace_id = c.workspace_id and r.id = c.receipt_id
    join public.products p on p.workspace_id = l.workspace_id and p.id = l.product_id
   where c.id = p_link and c.revoked_at is null and c.expires_at > now();
$$;

create function public.capture_add_photo(p_link uuid, p_path text, p_content_type text, p_size bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_line uuid;
begin
  -- 61: the file being registered is already counted among the link's objects.
  if p_link is null or private.capture_check(p_path, 61) is distinct from p_link then
    raise exception 'this capture link is not valid any more' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'workspace-files' and o.name = p_path) then
    raise exception 'the photo was not uploaded' using errcode = 'check_violation';
  end if;
  select c.workspace_id, c.receipt_line_id into v_ws, v_line from public.capture_links c where c.id = p_link;
  insert into public.inventory_receipt_photos (workspace_id, receipt_line_id, storage_path, content_type, size_bytes, created_by)
    values (v_ws, v_line, p_path, p_content_type, p_size, null);
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line);
end $$;

-- ------------------------------------------------------------------ who may call what
revoke all on function private.capture_check(text, integer) from public, anon, authenticated;
revoke all on function public.capture_path_ok(text), public.capture_info(uuid),
                       public.capture_add_photo(uuid, text, text, bigint),
                       public.create_capture_link(uuid), public.end_capture_links(uuid),
                       public.add_receipt_photo(uuid, text, text, bigint) from public, anon;
grant execute on function public.capture_path_ok(text), public.capture_info(uuid),
                          public.capture_add_photo(uuid, text, text, bigint) to anon, authenticated, service_role;
grant execute on function public.create_capture_link(uuid), public.end_capture_links(uuid),
                          public.add_receipt_photo(uuid, text, text, bigint) to authenticated, service_role;
