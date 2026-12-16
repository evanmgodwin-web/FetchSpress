-- Backlog 54 and 55 (decisions 144 and 145).
--
-- 54: removing a document from an order now really deletes it. Until now a removal only set files.removed_at and the stored
-- file stayed in Storage. Members may now delete an ORDER DOCUMENT of their own workspace: first the stored object, then its
-- files row (the app does them in that order, so a failed delete never leaves a row pointing at nothing). Nothing else can be
-- deleted by a client: product pictures, supplier photos, product attachments and receipt photos stay closed.
--
-- 55: a supplier can carry default production days. A new order for that supplier starts with the number filled in.

grant delete on public.files to authenticated;
create policy files_delete_order_documents on public.files for delete to authenticated
  using (purpose = 'order_document' and workspace_id in (select private.member_workspace_ids()));

create policy "members delete their order documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'workspace-files'
    and exists (
      select 1 from public.files f
       where f.storage_path = name
         and f.purpose = 'order_document'
         and f.workspace_id in (select private.member_workspace_ids())
    )
  );

alter table public.suppliers add column default_production_days integer;
alter table public.suppliers add constraint suppliers_default_production_days_range
  check (default_production_days is null or default_production_days between 1 and 365);
