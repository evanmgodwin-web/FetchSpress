-- AI Daily summary on Home (requirements decision 181, requested Dec 20 2026).
-- One row per workspace per day holds the summary the AI wrote, so Home opens instantly and the AI is called at most once a day
-- (plus the Refresh button). insights is a JSON list written and checked by the server; the table is written under row-level
-- security by the signed-in member, like tasks.

create table public.daily_summaries (
  id            uuid not null default gen_random_uuid(),
  workspace_id  uuid not null references public.workspaces (id) on delete cascade,
  summary_date  date not null,
  insights      jsonb not null check (jsonb_typeof(insights) = 'array' and jsonb_array_length(insights) <= 10),
  model         text not null check (char_length(model) <= 100),
  generated_at  timestamptz not null default now(),
  generated_by  uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (workspace_id, summary_date),
  unique (workspace_id, id)
);

alter table public.daily_summaries enable row level security;
grant select, insert, update on public.daily_summaries to authenticated;
create policy daily_summaries_select on public.daily_summaries for select to authenticated
  using (workspace_id in (select private.member_workspace_ids()));
create policy daily_summaries_insert on public.daily_summaries for insert to authenticated
  with check (workspace_id in (select private.member_workspace_ids()));
create policy daily_summaries_update on public.daily_summaries for update to authenticated
  using (workspace_id in (select private.member_workspace_ids()))
  with check (workspace_id in (select private.member_workspace_ids()));
