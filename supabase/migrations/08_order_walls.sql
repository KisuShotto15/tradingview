-- Migration 08: order-wall snapshots recorded by workers/walls-recorder.
-- Run in the Supabase SQL Editor after 07_client_errors.sql.
--
-- One row per exchange per minute: the BTC spot book reduced to $10 buckets
-- of at least 10 BTC, flattened as [bucket, qty, bucket, qty, ...]. Market
-- data, the same for everyone: any signed-in user reads it, only the
-- recorder (service role, which bypasses RLS) writes it. Kept 7 days, about
-- 2,900 small rows a day.

create table if not exists public.order_wall_snapshots (
  symbol    text not null,
  exchange  text not null,
  t         bigint not null,           -- minute, ms since epoch
  bids      double precision[] not null,
  asks      double precision[] not null,
  primary key (symbol, t, exchange)
);

create index if not exists order_wall_snapshots_t_idx on public.order_wall_snapshots(t);

alter table public.order_wall_snapshots enable row level security;

drop policy if exists "Signed-in users read order walls" on public.order_wall_snapshots;
create policy "Signed-in users read order walls"
  on public.order_wall_snapshots for select
  to authenticated
  using (true);
