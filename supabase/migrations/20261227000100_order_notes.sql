-- Notes on an order (requirements decision 288, requested Dec 24 2026). Members already may update their workspace's orders.
alter table public.orders add column notes text check (char_length(notes) <= 5000);
