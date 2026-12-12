-- Storage part 1 (decision 67): signed-in members may upload into their own workspace's folder of the private
-- 'workspace-files' bucket, straight from the browser, without any service-role key anywhere.
--
-- Object names are '<workspace_id>/<file_id>/<name>'. The first folder must be a workspace the person belongs to.
-- An uploaded object stays invisible (see the read policy) until a public.files row registers it, and the files
-- insert policy (workspace member, uploaded_by = the caller) plus the parent foreign keys decide that.
-- Bucket limits (25 MB, allowed types) are enforced by Storage itself. Updating or deleting objects stays closed.

create policy "members upload into their workspace folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'workspace-files'
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid in (select private.member_workspace_ids())
      else false
    end
  );
