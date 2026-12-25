-- Shipping time per supplier (decision 297): the days an order is in transit once it is ready to ship, and whether the
-- supplier's own delivered orders should replace that figure. Run once, on staging and on production.
begin;

alter table public.suppliers add column default_ship_days integer check (default_ship_days between 0 and 365);
alter table public.suppliers add column use_actual_shipping boolean not null default true;

commit;
