begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

create function pg_temp.login_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.logout() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '{}', true);
end;
$$;

insert into auth.users (id, email) values
  ('42a00000-0000-0000-0000-000000000001', 'tour-member-1@test.local'),
  ('42a00000-0000-0000-0000-000000000002', 'tour-member-2@test.local') on conflict do nothing;
update public.profiles set role = 'member' where user_id in (
  '42a00000-0000-0000-0000-000000000001',
  '42a00000-0000-0000-0000-000000000002'
);

select has_column('public', 'profiles', 'onboarding_completed_at', 'profiles has onboarding_completed_at column');

select pg_temp.login_as('42a00000-0000-0000-0000-000000000001');
select public.complete_onboarding();
select isnt(
  (select onboarding_completed_at from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  null,
  'complete_onboarding sets onboarding_completed_at for caller'
);

select pg_temp.logout();
select is(
  (select onboarding_completed_at from public.profiles where user_id = '42a00000-0000-0000-0000-000000000002'),
  null,
  'other user onboarding_completed_at remains null'
);

create temp table first_stamp as
  select onboarding_completed_at as ts
  from public.profiles
  where user_id = '42a00000-0000-0000-0000-000000000001';

select pg_temp.login_as('42a00000-0000-0000-0000-000000000001');
select public.complete_onboarding();
select pg_temp.logout();
select is(
  (select onboarding_completed_at from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  (select ts from first_stamp),
  'second call preserves the first timestamp'
);

select pg_temp.login_as('42a00000-0000-0000-0000-000000000001');
select results_eq(
  $q$with u as (update public.profiles set role = 'admin' where user_id = '42a00000-0000-0000-0000-000000000001' returning 1) select count(*)::int from u$q$,
  $e$values (0)$e$,
  'member still cannot update profiles directly'
);

select pg_temp.logout();
set local role anon;
select throws_ok('select public.complete_onboarding()', '42501', null, 'anon cannot execute complete_onboarding');
reset role;

select * from finish();
rollback;
