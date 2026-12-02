-- Run once in the RELAY project (SQL Editor). It gives the keep-alive job a tiny database call,
-- so Supabase sees activity and does not pause this free project after a week without use.
create or replace function public.ping()
returns text
language sql
stable
security definer
set search_path = public
as $$ select 'ok'::text from pg_catalog.pg_class limit 1; $$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
