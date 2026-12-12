-- Rename brands -> categories and systems -> subcategories (decision 77).
-- Everything is renamed in place: rows, ids, foreign keys, policies and grants all stay as they are.
-- Row-level security policies are attached to the table itself, so they keep working after the rename.

alter table public.brands  rename to categories;
alter table public.systems rename to subcategories;

alter table public.subcategories rename column brand_id to category_id;
alter table public.products rename column brand_id  to category_id;
alter table public.products rename column system_id to subcategory_id;

-- Constraint and index names, so error messages and tools read sensibly.
alter table public.categories    rename constraint brands_pkey to categories_pkey;
alter table public.categories    rename constraint brands_name_check to categories_name_check;
alter table public.categories    rename constraint brands_workspace_id_id_key to categories_workspace_id_id_key;
alter table public.categories    rename constraint brands_workspace_id_fkey to categories_workspace_id_fkey;
alter table public.subcategories rename constraint systems_pkey to subcategories_pkey;
alter table public.subcategories rename constraint systems_name_check to subcategories_name_check;
alter table public.subcategories rename constraint systems_workspace_id_id_key to subcategories_workspace_id_id_key;
alter table public.subcategories rename constraint systems_workspace_id_brand_id_id_key to subcategories_workspace_id_category_id_id_key;
alter table public.subcategories rename constraint systems_workspace_id_fkey to subcategories_workspace_id_fkey;
alter table public.subcategories rename constraint systems_workspace_id_brand_id_fkey to subcategories_workspace_id_category_id_fkey;
alter table public.products rename constraint products_brand_fk to products_category_fk;
alter table public.products rename constraint products_system_fk to products_subcategory_fk;
alter table public.products rename constraint products_system_requires_brand to products_subcategory_requires_category;

alter index public.brands_workspace_name_uidx rename to categories_workspace_name_uidx;
alter index public.systems_brand_name_uidx    rename to subcategories_category_name_uidx;
alter index public.products_workspace_brand_idx  rename to products_workspace_category_idx;
alter index public.products_workspace_system_idx rename to products_workspace_subcategory_idx;

alter policy brands_select  on public.categories rename to categories_select;
alter policy brands_insert  on public.categories rename to categories_insert;
alter policy brands_update  on public.categories rename to categories_update;
alter policy brands_delete  on public.categories rename to categories_delete;
alter policy systems_select on public.subcategories rename to subcategories_select;
alter policy systems_insert on public.subcategories rename to subcategories_insert;
alter policy systems_update on public.subcategories rename to subcategories_update;
alter policy systems_delete on public.subcategories rename to subcategories_delete;

-- The starter values still use the example names from the pilot (Nintendo, Sega, Sony ...). They are only
-- examples that every workspace can edit; this function now writes them into the renamed tables.
create or replace function private.seed_default_lookups(p_workspace uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  with c as (
    insert into public.categories (workspace_id, name)
    values (p_workspace, 'Nintendo'), (p_workspace, 'Sega'), (p_workspace, 'Sony')
    returning id, name
  )
  insert into public.subcategories (workspace_id, category_id, name)
  select p_workspace, c.id, s.sub_name
    from c
    join (values
      ('Nintendo', 'NES'), ('Nintendo', 'Super Nintendo'), ('Nintendo', 'Nintendo 64'),
      ('Nintendo', 'GameCube'), ('Nintendo', 'Game Boy'),
      ('Sega', 'Master System'), ('Sega', 'Genesis / Mega Drive'), ('Sega', 'Saturn'), ('Sega', 'Dreamcast'),
      ('Sony', 'PlayStation'), ('Sony', 'PlayStation 2'), ('Sony', 'PSP')
    ) as s(cat_name, sub_name) on s.cat_name = c.name;
end $$;
