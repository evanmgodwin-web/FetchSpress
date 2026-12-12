-- Undo a product import (decision 79).
-- A product that has an image cannot be deleted by the app directly: its image row (files) points at the product,
-- and the app may never delete file rows. This function lets a member remove products that an import just created,
-- together with their product-image rows. The image files themselves stay in storage (stored files are never deleted
-- by the app). A product that is referenced by anything else (supplier prices, order lines, inventory, attachments)
-- is NOT deleted and is returned so the app can tell the person.

create function public.undo_import_products(p_workspace uuid, p_ids uuid[]) returns uuid[]
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_kept uuid[] := '{}';
begin
  if p_workspace is null or p_workspace not in (select private.member_workspace_ids()) then
    raise exception 'You are not a member of this workspace.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 500 then
    raise exception 'Too many products in one request.' using errcode = '22023';
  end if;
  foreach v_id in array coalesce(p_ids, '{}') loop
    begin
      delete from public.files where workspace_id = p_workspace and product_id = v_id and purpose = 'product_image';
      delete from public.products where workspace_id = p_workspace and id = v_id;
    exception when foreign_key_violation then
      v_kept := v_kept || v_id;   -- the sub-transaction rolls back, so the image rows come back too
    end;
  end loop;
  return v_kept;
end $$;

revoke all on function public.undo_import_products(uuid, uuid[]) from public, anon;
grant execute on function public.undo_import_products(uuid, uuid[]) to authenticated, service_role;
