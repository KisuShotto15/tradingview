-- Migration 07: errors the app hit in the browser (src/lib/monitoring).
-- Run in the Supabase SQL Editor after 06_push_subscriptions.sql.
--
-- Each signed-in user can only insert and read their own rows; to see
-- everyone's, use the Table Editor (it runs as the service role):
--
--   select created_at, release, source, message, url
--   from public.client_errors order by created_at desc limit 100;

create table if not exists public.client_errors (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  release     text,
  source      text not null,
  message     text not null,
  stack       text,
  url         text,
  user_agent  text,
  context     jsonb
);

create index if not exists client_errors_created_idx on public.client_errors(created_at desc);

alter table public.client_errors enable row level security;

drop policy if exists "Users insert their own errors" on public.client_errors;
create policy "Users insert their own errors"
  on public.client_errors for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users read their own errors" on public.client_errors;
create policy "Users read their own errors"
  on public.client_errors for select
  using (auth.uid() = user_id);
