-- Emulates the Supabase platform objects the migrations expect.
-- Run as superuser on a self-hosted database only, before the first migration.
-- Idempotent. Variables: owner_password, api_password.
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

select format('create role certtracker_owner login password %L', :'owner_password')
where not exists (select from pg_roles where rolname = 'certtracker_owner') \gexec
select format('create role certtracker_api login noinherit nobypassrls password %L', :'api_password')
where not exists (select from pg_roles where rolname = 'certtracker_api') \gexec

alter role certtracker_api noinherit;
-- PG16+ stores inherit per grant, so make it explicit (also corrects existing clusters).
grant anon, authenticated, service_role to certtracker_api with inherit false, set true;

create schema if not exists extensions authorization certtracker_owner;
create extension if not exists citext schema extensions;
create extension if not exists pgcrypto schema extensions;

create schema if not exists auth authorization certtracker_owner;
create schema if not exists storage authorization certtracker_owner;

create table if not exists auth.users (
  instance_id uuid,
  id uuid primary key,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb,
  raw_user_meta_data jsonb,
  created_at timestamptz,
  updated_at timestamptz,
  confirmation_token text,
  recovery_token text,
  email_change_token_new text,
  email_change text,
  last_sign_in_at timestamptz,
  banned_until timestamptz,
  deleted_at timestamptz
);
create table if not exists auth.identities (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references auth.users on delete cascade,
  provider_id text,
  identity_data jsonb,
  provider text,
  last_sign_in_at timestamptz,
  created_at timestamptz,
  updated_at timestamptz
);

create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text
$$;
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$$;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now()
);
create table if not exists storage.objects (
  id uuid default gen_random_uuid() primary key,
  bucket_id text references storage.buckets,
  name text,
  owner uuid,
  created_at timestamptz default now(),
  metadata jsonb
);
alter table storage.objects enable row level security;

alter table auth.users owner to certtracker_owner;
alter table auth.identities owner to certtracker_owner;
alter table storage.buckets owner to certtracker_owner;
alter table storage.objects owner to certtracker_owner;
alter function auth.uid() owner to certtracker_owner;
alter function auth.role() owner to certtracker_owner;
alter function auth.jwt() owner to certtracker_owner;

grant usage on schema public, auth, extensions, storage to anon, authenticated, service_role;
grant execute on function auth.uid(), auth.role(), auth.jwt() to anon, authenticated, service_role;

alter default privileges for role certtracker_owner in schema public
  grant select, insert, update, delete on tables to anon, authenticated, service_role;
alter default privileges for role certtracker_owner in schema public
  grant usage, select on sequences to anon, authenticated, service_role;
alter default privileges for role certtracker_owner in schema public
  grant execute on functions to anon, authenticated, service_role;

-- Supabase puts `extensions` on every role's search_path; pgTAP/citext/pgcrypto rely on it.
select format('alter database %I set search_path = "$user", public, extensions', current_database()) \gexec

-- Supabase API roles can use the storage tables; policies on storage.objects do the filtering.
grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
-- Buckets are read-only for API roles and RLS-locked with no policies, as on Supabase.
grant select on storage.buckets to anon, authenticated, service_role;
alter table storage.buckets enable row level security;

-- Kept because pgTAP 05_records_week3.test.sql (test 6) asserts it. Migrations add tables to it when it exists; owned by certtracker_owner so they may.
grant create on database certtracker to certtracker_owner;
select 'create publication supabase_realtime' where not exists (select from pg_publication where pubname = 'supabase_realtime') \gexec
alter publication supabase_realtime owner to certtracker_owner;
