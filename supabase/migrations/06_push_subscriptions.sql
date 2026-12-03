-- Migration 06: Web Push subscriptions, one row per device and browser.
-- Run in the Supabase SQL Editor after 05_alerts.sql.
--
-- The alerts watcher (workers/alerts-watcher, service role) reads these to
-- notify a user whose alert fired while the app was closed, and deletes a row
-- once the push service reports it gone (404 / 410).

create table if not exists public.push_subscriptions (
  endpoint    text primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz default now()
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users manage their own push subscriptions" on public.push_subscriptions;
create policy "Users manage their own push subscriptions"
  on public.push_subscriptions for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
