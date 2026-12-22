-- Working capital estimate on Finances (requirements decision 210, requested Dec 21 2026).
-- working_capital_estimates keeps every estimate the app works out (a new row each time an order is created, changes status or gets
-- a payment, plus the Refresh button), so the latest one is shown and the history can be listed. Rows are only ever added.
-- working_capital_settings holds the one amount the person says they have set aside in their working-capital account.
-- Both are written by the signed-in member under row-level security, like daily_summaries.

create table public.working_capital_estimates (
  id            uuid not null default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  created_at    timestamptz not null default now(),
  reason        text not null check (reason in ('order_created', 'order_status', 'payment', 'manual', 'first_view')),
  source        text not null check (source in ('ai', 'formula')),
  model         text check (model is null or char_length(model) <= 100),
  currency      text not null check (char_length(currency) <= 10),
  recommended   numeric(14, 2) not null check (recommended >= 0),
  low           numeric(14, 2) not null check (low >= 0),
  high          numeric(14, 2) not null check (high >= 0),
  baseline      numeric(14, 2) not null check (baseline >= 0),
  per_new_sku   numeric(14, 2) not null default 0 check (per_new_sku >= 0),
  skus          integer not null default 0 check (skus >= 0),
  inputs        jsonb not null check (jsonb_typeof(inputs) = 'object'),
  narrative     jsonb not null check (jsonb_typeof(narrative) = 'object'),
  primary key (id),
  unique (workspace_id, id)
);
create index working_capital_estimates_recent on public.working_capital_estimates (workspace_id, created_at desc);

alter table public.working_capital_estimates enable row level security;
grant select, insert on public.working_capital_estimates to authenticated;
create policy working_capital_estimates_select on public.working_capital_estimates for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy working_capital_estimates_insert on public.working_capital_estimates for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));

create table public.working_capital_settings (
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  saved_amount  numeric(14, 2) not null check (saved_amount >= 0),
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (workspace_id)
);

alter table public.working_capital_settings enable row level security;
grant select, insert, update on public.working_capital_settings to authenticated;
create policy working_capital_settings_select on public.working_capital_settings for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy working_capital_settings_insert on public.working_capital_settings for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy working_capital_settings_update on public.working_capital_settings for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
