-- Migration 05: standalone alerts (price / RSI / MACD) in the cloud.
-- Run in the Supabase SQL Editor after 04_snapshots.sql.
--
-- One row per alert. A deleted alert stays as a tombstone (deleted = true,
-- data = null) so the deletion reaches every device instead of being brought
-- back by one that still has a copy. `updated_ms` is the client's clock in
-- epoch ms: the newer change wins when two devices merge.
--
-- The background watcher (Cloudflare Worker, service role) reads the enabled
-- rows and writes `last_triggered_at`, and `enabled = false` for a one-shot
-- alert, bumping `updated_ms` so devices pick the change up.

create table if not exists public.user_alerts (
  id                text not null,
  user_id           uuid not null references auth.users(id) on delete cascade,
  symbol            text not null default '',
  enabled           boolean not null default true,
  deleted           boolean not null default false,
  data              jsonb,
  updated_ms        bigint not null default 0,
  last_triggered_at timestamptz,
  primary key (user_id, id)
);

create index if not exists user_alerts_active_idx
  on public.user_alerts(enabled) where enabled and not deleted;

alter table public.user_alerts enable row level security;

drop policy if exists "Users can only access their own alerts" on public.user_alerts;
create policy "Users can only access their own alerts"
  on public.user_alerts for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
