-- Milestone 1 / 08: private storage bucket and read policy.
-- Clients get NO direct write access to storage.objects. The API authorises the parent record, inserts the
-- public.files row, then issues a short-lived signed upload URL with the service role.
-- Reads: a signed-in member may read an object only if a public.files row for it exists in a workspace
-- they belong to. Bare objects without a files row (orphans) are invisible to every client.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workspace-files', 'workspace-files', false, 26214400, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf',
  'text/csv', 'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "workspace members read their files" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workspace-files'
    and exists (
      select 1 from public.files f
       where f.storage_path = name
         and f.workspace_id in (select private.member_workspace_ids())
    )
  );
