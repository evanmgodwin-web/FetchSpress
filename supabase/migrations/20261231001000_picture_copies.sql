-- Smaller copies of pictures (requirements decision 325, Dec 26 2026). The app stores them under
-- '<workspace_id>/variants/<file_id>/', which members may already upload to; this lets them read those copies too.
-- Run after 20261231000900.

begin;

create policy "workspace members read picture copies" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'workspace-files'
    and split_part(name, '/', 2) = 'variants'
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then split_part(name, '/', 1)::uuid in (select private.member_workspace_ids())
      else false
    end
  );

commit;
