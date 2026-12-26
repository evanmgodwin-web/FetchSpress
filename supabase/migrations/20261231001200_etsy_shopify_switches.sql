begin;
-- Sales is switched per channel (decision 327). The 'sales' switch now means Etsy; Shopify gets its own,
-- starting wherever 'sales' is on today.
insert into public.feature_flags (key, on_for_all)
  select 'shopify_sales', on_for_all from public.feature_flags where key = 'sales';
insert into public.workspace_features (workspace_id, key)
  select workspace_id, 'shopify_sales' from public.workspace_features where key = 'sales';
commit;
