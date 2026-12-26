begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

select is((select rolbypassrls from pg_roles where rolname = 'certtracker_api'), false, 'api role does not bypass RLS');
select is((select rolsuper from pg_roles where rolname = 'certtracker_api'), false, 'api role is not superuser');
select is((select rolinherit from pg_roles where rolname = 'certtracker_api'), false, 'api role is NOINHERIT');
select is((select count(*) from pg_auth_members m join pg_roles r on r.oid = m.member
           where r.rolname = 'certtracker_api' and m.inherit_option), 0::bigint, 'no inheriting membership for api role');
select is((select rolbypassrls from pg_roles where rolname = 'service_role'), true, 'service_role bypasses RLS');
select is((select rolcanlogin from pg_roles where rolname = 'service_role'), false, 'service_role cannot log in');
select is((select count(*) from pg_tables where tableowner = 'certtracker_api'), 0::bigint, 'api role owns no tables');
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
             -- sqlx-cli's bookkeeping table (not created by a migration); API roles are revoked from it (asserted below).
             and c.relname <> '_sqlx_migrations'), 0::bigint, 'every public table has RLS');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5eed0000-0000-0000-0000-00000000f00c","role":"authenticated"}', true);
select is(auth.uid(), '5eed0000-0000-0000-0000-00000000f00c'::uuid, 'auth.uid() reads the sub claim');
select is(auth.role(), 'authenticated', 'auth.role() reads the role claim');
reset role;

set local role anon;
select set_config('request.jwt.claims', '', true);
select is(auth.uid(), null, 'auth.uid() is null for anon');
select is(auth.jwt(), null, 'auth.jwt() is null for anon');
reset role;

select is((select count(*) from pg_roles where rolname in ('anon','authenticated','service_role')), 3::bigint, 'platform roles exist');

select is((select count(*) from unnest(array['anon','authenticated']) r, unnest(array['INSERT','UPDATE','DELETE']) p
           where has_table_privilege(r, 'storage.buckets', p)), 0::bigint, 'anon/authenticated cannot write storage.buckets');
select is((select count(*) from unnest(array['anon','authenticated','service_role']) r,
           unnest(array['SELECT','INSERT','UPDATE','DELETE']) p
           where has_table_privilege(r, 'public._sqlx_migrations', p)), 0::bigint, 'API roles have no access to _sqlx_migrations');

select * from finish();
rollback;
