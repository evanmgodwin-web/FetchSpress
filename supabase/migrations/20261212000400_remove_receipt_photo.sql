-- Storage part 6 (decision 73): a carton photo can be removed from a receipt.
--
-- A soft remove, like order documents: removed_at is set, the stored file is kept, and every count (the photo limit,
-- "photos missing", the phone page) ignores removed photos. Done through one member-only function that also writes an
-- audit record; clients still have no write access to the photo table.

alter table public.inventory_receipt_photos add column removed_at timestamptz;

-- The per-line limit of 40 counts only photos that are still on the receipt.
create or replace function private.receipt_photo_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.inventory_receipt_photos p
       where p.workspace_id = new.workspace_id and p.receipt_line_id = new.receipt_line_id and p.removed_at is null) >= 40 then
    raise exception 'at most 40 photos per product on a receipt' using errcode = 'check_violation';
  end if;
  return new;
end $$;

-- "Photos missing" counts only photos that are still on the receipt.
create or replace view public.inventory_receipt_summaries with (security_invoker = true) as
select r.workspace_id, r.id as receipt_id, r.receipt_number, r.order_id, r.received_by, r.created_at,
       t.product_count, t.total_cartons, t.photos_missing
from public.inventory_receipts r
cross join lateral (
  select count(*)::integer as product_count,
         coalesce(sum(l.cartons), 0)::integer as total_cartons,
         coalesce(sum(greatest(l.cartons - ph.n, 0)), 0)::integer as photos_missing
    from public.inventory_receipt_lines l
    cross join lateral (select count(*)::integer as n from public.inventory_receipt_photos p
                         where p.workspace_id = l.workspace_id and p.receipt_line_id = l.id and p.removed_at is null) ph
   where l.workspace_id = r.workspace_id and l.receipt_id = r.id) t;

create or replace function public.capture_info(p_link uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
           'workspace_id', c.workspace_id, 'receipt_id', c.receipt_id,
           'product_name', p.name, 'sku', p.sku, 'receipt_number', r.receipt_number, 'cartons', l.cartons,
           'photos', (select count(*)::integer from public.inventory_receipt_photos ph where ph.workspace_id = l.workspace_id and ph.receipt_line_id = l.id and ph.removed_at is null),
           'expires_at', c.expires_at)
    from public.capture_links c
    join public.inventory_receipt_lines l on l.workspace_id = c.workspace_id and l.id = c.receipt_line_id
    join public.inventory_receipts r on r.workspace_id = c.workspace_id and r.id = c.receipt_id
    join public.products p on p.workspace_id = l.workspace_id and p.id = l.product_id
   where c.id = p_link and c.revoked_at is null and c.expires_at > now();
$$;

create or replace function public.capture_add_photo(p_link uuid, p_path text, p_content_type text, p_size bigint) returns integer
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
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line and p.removed_at is null);
end $$;

create or replace function public.add_receipt_photo(p_line_id uuid, p_path text, p_content_type text, p_size bigint) returns integer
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
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = p_line_id and p.removed_at is null);
end $$;

-- Remove one photo from a receipt (members only). Returns how many photos the line has left.
create function public.remove_receipt_photo(p_photo_id uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_line uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select p.workspace_id, p.receipt_line_id into v_ws, v_line
    from public.inventory_receipt_photos p where p.id = p_photo_id and p.removed_at is null for update;
  if not found or v_ws not in (select private.member_workspace_ids()) then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  update public.inventory_receipt_photos set removed_at = now() where id = p_photo_id;
  perform private.log_audit(v_ws, 'inventory_receipt_photos', p_photo_id, 'receipt_photo_removed', jsonb_build_object('receipt_line_id', v_line), null);
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line and p.removed_at is null);
end $$;

revoke all on function public.remove_receipt_photo(uuid) from public, anon;
grant execute on function public.remove_receipt_photo(uuid) to authenticated, service_role;
