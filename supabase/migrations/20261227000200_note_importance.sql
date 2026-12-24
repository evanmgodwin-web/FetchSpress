-- Notes on an order, supplier or product can be flagged as important (requirements decision 289, requested Dec 24 2026).
-- Members already may update these rows in their own workspace.
alter table public.orders add column notes_important boolean not null default false;
alter table public.suppliers add column notes_important boolean not null default false;
alter table public.products add column notes_important boolean not null default false;
