begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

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

select has_column('public', 'profiles', 'tours_seen', 'profiles has tours_seen column');
select hasnt_column('public', 'profiles', 'onboarding_completed_at', 'profiles no longer has onboarding_completed_at');

select pg_temp.login_as('42a00000-0000-0000-0000-000000000001');
select public.mark_tour_seen('dashboard');
select is(
  (select tours_seen from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  array['dashboard']::text[],
  'mark_tour_seen appends tour id for caller'
);

select pg_temp.logout();
select is(
  (select tours_seen from public.profiles where user_id = '42a00000-0000-0000-0000-000000000002'),
  '{}'::text[],
  'other user tours_seen remains empty'
);

select pg_temp.login_as('42a00000-0000-0000-0000-000000000001');
select public.mark_tour_seen('dashboard');
select public.mark_tour_seen('my-learning');
select is(
  (select tours_seen from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  array['dashboard', 'my-learning']::text[],
  'mark_tour_seen is idempotent and records each tour separately'
);

select public.mark_tour_seen('add-certificate');
select is(
  (select tours_seen from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  array['dashboard', 'my-learning', 'add-certificate']::text[],
  'mark_tour_seen accepts the add-certificate form tour'
);

select public.mark_tour_seen('add-learning');
select is(
  (select tours_seen from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  array['dashboard', 'my-learning', 'add-certificate', 'add-learning']::text[],
  'mark_tour_seen accepts the add-learning form tour'
);

select public.mark_tour_seen('my-skills');
select is(
  (select tours_seen from public.profiles where user_id = '42a00000-0000-0000-0000-000000000001'),
  array['dashboard', 'my-learning', 'add-certificate', 'add-learning', 'my-skills']::text[],
  'mark_tour_seen accepts the my-skills tour'
);

select throws_ok(
  $$select public.mark_tour_seen('nope')$$,
  '22023',
  null,
  'mark_tour_seen rejects unknown tour id'
);

select results_eq(
  $q$with u as (update public.profiles set role = 'admin' where user_id = '42a00000-0000-0000-0000-000000000001' returning 1) select count(*)::int from u$q$,
  $e$values (0)$e$,
  'member still cannot update profiles directly'
);

select pg_temp.logout();
set local role anon;
select throws_ok(
  $$select public.mark_tour_seen('dashboard')$$,
  '42501',
  null,
  'anon cannot execute mark_tour_seen'
);
reset role;

select * from finish();
rollback;
