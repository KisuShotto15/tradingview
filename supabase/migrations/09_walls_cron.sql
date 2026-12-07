-- Runs the order-walls recorder (workers/walls-recorder) once a minute from
-- Supabase, one call per exchange. Cloudflare's Free plan allows 5 cron
-- triggers per account; with those taken, pg_cron is the free scheduler.
--
-- Before running this, store the Worker's URL and its trigger token in Vault
-- (SQL Editor, values never committed):
--   select vault.create_secret('https://kisu-walls-recorder.<sub>.workers.dev', 'walls_recorder_url');
--   select vault.create_secret('<the Worker''s TRIGGER_TOKEN>', 'walls_trigger_token');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.walls_recorder_tick()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  base text := (select decrypted_secret from vault.decrypted_secrets where name = 'walls_recorder_url');
  token text := (select decrypted_secret from vault.decrypted_secrets where name = 'walls_trigger_token');
  ex text;
begin
  if base is null or token is null then
    return;
  end if;
  foreach ex in array array['binance', 'coinbase'] loop
    perform net.http_post(
      url := rtrim(base, '/') || '/run?exchange=' || ex,
      headers := jsonb_build_object('x-trigger-token', token),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  end loop;
end;
$$;

-- Not callable from the API: only pg_cron runs it.
revoke execute on function public.walls_recorder_tick() from public, anon, authenticated;

select cron.unschedule('walls-recorder')
where exists (select 1 from cron.job where jobname = 'walls-recorder');
select cron.schedule('walls-recorder', '* * * * *', 'select public.walls_recorder_tick()');
