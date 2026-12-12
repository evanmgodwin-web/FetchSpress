-- Storage part 2 (decision 68): order documents get a type label, and a document can be removed from an order.
--
-- document_type: only for order documents; null means "unlabelled" (older rows).
-- removed_at: a soft remove. The stored file is kept (nothing is ever deleted by a client); the app simply stops listing it.
-- Members may set removed_at (and nothing else) on files in their own workspace.

alter table public.files
  add column document_type text,
  add column removed_at timestamptz;

alter table public.files
  add constraint files_document_type_valid check (
    document_type is null
    or (purpose = 'order_document' and document_type in ('invoice', 'packing_list', 'bill_of_lading', 'receipt', 'other')));

grant update (removed_at) on public.files to authenticated;
create policy files_remove on public.files for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
