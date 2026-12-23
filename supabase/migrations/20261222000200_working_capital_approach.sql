-- Working capital approach (requirements decision 224, requested Dec 22 2026): Conservative / Moderate / Aggressive.
-- working_capital_settings gets the workspace's chosen approach (Moderate until someone picks); saved_amount becomes optional so
-- the approach can be saved before an amount is set aside. Each estimate row records the approach it was worked out with, and
-- "approach" joins the reasons an estimate can be saved for.

alter table public.working_capital_settings
  add column approach text not null default 'moderate' check (approach in ('conservative', 'moderate', 'aggressive')),
  alter column saved_amount drop not null;

alter table public.working_capital_estimates
  add column approach text not null default 'moderate' check (approach in ('conservative', 'moderate', 'aggressive'));

alter table public.working_capital_estimates drop constraint working_capital_estimates_reason_check;
alter table public.working_capital_estimates add constraint working_capital_estimates_reason_check
  check (reason in ('order_created', 'order_status', 'payment', 'manual', 'first_view', 'approach'));
