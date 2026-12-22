-- Base de test locale : ce que Supabase fournit déjà (rôles, auth.users, tables de Kalword consultées par la suppression)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text, raw_app_meta_data jsonb not null default '{}');
create table if not exists public.scores (user_id uuid);
create table if not exists public.level_wins (user_id uuid);
create table if not exists public.purchases (user_id uuid);
