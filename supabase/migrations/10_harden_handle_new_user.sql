-- handle_new_user() is a SECURITY DEFINER trigger function, so it must not be
-- reachable through /rest/v1/rpc and must not resolve names through a search
-- path the caller controls (Supabase security advisor, lints 0011/0028/0029).
-- The trigger on auth.users keeps working: triggers do not need EXECUTE.

alter function public.handle_new_user() set search_path = public;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
