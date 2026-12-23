-- Backlog 9 (decision 217): the phone capture page can take back a photo it just sent.
--
-- Like removing a photo on the receipt page (decision 73) this is a soft remove: removed_at is set and the stored file is kept.
-- The link itself is the permission (decision 69), so the function only removes photos that this live link's own folder holds
-- and that were registered without a signed-in person (the phone), never a photo a member added on the computer.

create function public.capture_remove_photo(p_link uuid, p_path text) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_ws uuid; v_line uuid; v_receipt uuid;
begin
  select c.workspace_id, c.receipt_line_id, c.receipt_id into v_ws, v_line, v_receipt
    from public.capture_links c
   where c.id = p_link and c.revoked_at is null and c.expires_at > now();
  if not found then
    raise exception 'this capture link is not valid any more' using errcode = '42501';
  end if;
  update public.inventory_receipt_photos p set removed_at = now()
   where p.workspace_id = v_ws and p.receipt_line_id = v_line and p.removed_at is null and p.created_by is null
     and p.storage_path = p_path
     and p_path like v_ws::text || '/receipts/' || v_receipt::text || '/' || p_link::text || '/%';
  if not found then
    raise exception 'photo not found' using errcode = 'P0002';
  end if;
  return (select count(*)::integer from public.inventory_receipt_photos p where p.workspace_id = v_ws and p.receipt_line_id = v_line and p.removed_at is null);
end $$;

revoke all on function public.capture_remove_photo(uuid, text) from public, anon;
grant execute on function public.capture_remove_photo(uuid, text) to anon, authenticated, service_role;
