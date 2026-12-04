-- Milestone 1 / 05: private file metadata. Bytes live in the private 'workspace-files' bucket.
-- Convention: storage_path = '<workspace_id>/<file_id>/<sanitised name>'.

create table public.files (
  id            uuid primary key default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  purpose       public.file_purpose not null,
  storage_path  text not null unique,
  original_name text not null check (btrim(original_name) <> ''),
  content_type  text not null check (btrim(content_type) <> ''),
  size_bytes    bigint not null check (size_bytes > 0 and size_bytes <= 26214400),   -- 25 MiB
  uploaded_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  product_id    uuid,
  supplier_id   uuid,
  order_id      uuid,
  unique (workspace_id, id),
  unique (workspace_id, id, product_id),    -- targets for primary image / contact photo FKs
  unique (workspace_id, id, supplier_id),
  constraint files_path_in_workspace check (storage_path like (workspace_id::text || '/%')),
  constraint files_single_parent check (num_nonnulls(product_id, supplier_id, order_id) = 1),
  constraint files_purpose_matches_parent check (
    (purpose in ('product_image', 'product_attachment') and product_id is not null)
    or (purpose = 'supplier_contact_photo' and supplier_id is not null)
    or (purpose = 'order_document' and order_id is not null)),
  foreign key (workspace_id, product_id)  references public.products  (workspace_id, id),
  foreign key (workspace_id, supplier_id) references public.suppliers (workspace_id, id),
  foreign key (workspace_id, order_id)    references public.orders    (workspace_id, id)
);
create index files_product_idx  on public.files (workspace_id, product_id)  where product_id  is not null;
create index files_supplier_idx on public.files (workspace_id, supplier_id) where supplier_id is not null;
create index files_order_idx    on public.files (workspace_id, order_id)    where order_id    is not null;

-- The primary image must be a file that belongs to THAT product; likewise the contact photo.
alter table public.products add constraint products_primary_image_fk
  foreign key (workspace_id, primary_image_file_id, id)
  references public.files (workspace_id, id, product_id)
  on delete set null (primary_image_file_id);

alter table public.suppliers add constraint suppliers_contact_photo_fk
  foreign key (workspace_id, contact_photo_file_id, id)
  references public.files (workspace_id, id, supplier_id)
  on delete set null (contact_photo_file_id);
