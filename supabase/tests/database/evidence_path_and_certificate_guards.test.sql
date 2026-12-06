begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

create function pg_temp.login_as(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.logout() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- Fixtures written as trusted setup (no JWT).
insert into public.dcs (id, name) values ('e7000000-0000-0000-0000-0000000000d1', 'E7 DC') on conflict do nothing;
insert into public.programs (id, name, dc_id)
  values ('e7000000-0000-0000-0000-0000000000f1', 'E7 Program', 'e7000000-0000-0000-0000-0000000000d1') on conflict do nothing;
insert into public.teams (id, name, program_id)
  values ('e7000000-0000-0000-0000-0000000000a1', 'E7 Team', 'e7000000-0000-0000-0000-0000000000f1') on conflict do nothing;
insert into public.members (id, full_name, email, team_id, is_active) values
  ('e7000000-0000-0000-0000-00000000b001', 'E7 Member One', 'e7m1@test.local', 'e7000000-0000-0000-0000-0000000000a1', true),
  ('e7000000-0000-0000-0000-00000000b002', 'E7 Member Two', 'e7m2@test.local', 'e7000000-0000-0000-0000-0000000000a1', true),
  ('e7000000-0000-0000-0000-00000000b003', 'E7 Manager',    'e7mgr@test.local', 'e7000000-0000-0000-0000-0000000000a1', true),
  ('e7000000-0000-0000-0000-00000000b004', 'E7 Admin',      'e7adm@test.local', 'e7000000-0000-0000-0000-0000000000a1', true)
  on conflict do nothing;
insert into auth.users (id, email) values
  ('e7a00000-0000-0000-0000-000000000001', 'e7m1@test.local'),
  ('e7a00000-0000-0000-0000-000000000003', 'e7mgr@test.local'),
  ('e7a00000-0000-0000-0000-000000000004', 'e7adm@test.local')
  on conflict do nothing;
update public.profiles set role = 'member'  where user_id = 'e7a00000-0000-0000-0000-000000000001';
update public.profiles set role = 'manager' where user_id = 'e7a00000-0000-0000-0000-000000000003';
update public.profiles set role = 'admin'   where user_id = 'e7a00000-0000-0000-0000-000000000004';
insert into public.manager_scopes (team_id, user_id)
  values ('e7000000-0000-0000-0000-0000000000a1', 'e7a00000-0000-0000-0000-000000000003')
  on conflict do nothing;

insert into public.providers (id, name) values ('e7000000-0000-0000-0000-000000000101', 'E7 Provider') on conflict do nothing;
insert into public.cert_types (id, name) values ('e7000000-0000-0000-0000-000000000201', 'E7 Type') on conflict do nothing;
insert into public.courses (id, name, provider_id)
  values ('e7000000-0000-0000-0000-000000000301', 'E7 Course', 'e7000000-0000-0000-0000-000000000101') on conflict do nothing;
insert into public.certificates (id, name, kind, provider_id, cert_type_id, validity_months)
  values ('e7000000-0000-0000-0000-000000000401', 'E7 Approved Exam', 'exam',
          'e7000000-0000-0000-0000-000000000101', 'e7000000-0000-0000-0000-000000000201', 12)
  on conflict do nothing;
insert into public.training_records (id, member_id, certificate_id, status, progress, issued_date, evidence_path)
  values ('e7000000-0000-0000-0000-000000000501', 'e7000000-0000-0000-0000-00000000b001',
          'e7000000-0000-0000-0000-000000000401', 'done', 100, '2026-10-01', null);

insert into public.skill_domains (id, name, slug, sort_order)
  values ('e7000000-0000-0000-0000-000000000601', 'E7 Domain', 'e7-domain', 3701);
insert into public.skills (id, code, name, domain_id, description)
  values ('e7000000-0000-0000-0000-000000000701', 'SKL-GRD-01', 'E7 Skill', 'e7000000-0000-0000-0000-000000000601', 'E7 test skill description.');
insert into public.member_skills (id, member_id, skill_id, current_level, verification_status, manager_endorsement_requested) values
  ('e7000000-0000-0000-0000-000000000801', 'e7000000-0000-0000-0000-00000000b003', 'e7000000-0000-0000-0000-000000000701', 5, 'pending_review', true),
  ('e7000000-0000-0000-0000-000000000802', 'e7000000-0000-0000-0000-00000000b004', 'e7000000-0000-0000-0000-000000000701', 5, 'pending_review', true);

-- 1..5: training_records.evidence_path CHECK (E7, X6)
select pg_temp.login_as('e7a00000-0000-0000-0000-000000000001');

select lives_ok(
  $$update public.training_records set evidence_path = null
    where id = 'e7000000-0000-0000-0000-000000000501'$$,
  'E7: evidence_path = null is valid');

select lives_ok(
  $$update public.training_records
    set evidence_path = 'e7000000-0000-0000-0000-00000000b001/e7000000-0000-0000-0000-000000000501/1700000000.pdf'
    where id = 'e7000000-0000-0000-0000-000000000501'$$,
  'valid own member/record evidence_path is accepted');

select throws_ok(
  $$update public.training_records
    set evidence_path = 'e7000000-0000-0000-0000-00000000b002/e7000000-0000-0000-0000-000000000501/1.pdf'
    where id = 'e7000000-0000-0000-0000-000000000501'$$,
  '23514', null, 'X6: rejects evidence_path pointing to another member folder');

select throws_ok(
  $$update public.training_records
    set evidence_path = 'e7000000-0000-0000-0000-00000000b001/e7000000-0000-0000-0000-000000000501/../x.pdf'
    where id = 'e7000000-0000-0000-0000-000000000501'$$,
  '23514', null, 'X6: rejects evidence_path with traversal segment');

select throws_ok(
  $$update public.training_records
    set evidence_path = 'e7000000-0000-0000-0000-00000000b001/e7000000-0000-0000-0000-000000000501/1.exe'
    where id = 'e7000000-0000-0000-0000-000000000501'$$,
  '23514', null, 'X6: rejects evidence_path with disallowed extension');

-- 6..11: certificates_member_columns trigger (H7, X7)
select lives_ok(
  $$insert into public.certificates (id, name, kind, proposed_by, catalogue_status, proposed_provider, proposal_reason)
    values ('e7000000-0000-0000-0000-000000000499', 'E7 Member Proposal', 'exam',
            'e7000000-0000-0000-0000-00000000b001', 'pending', 'New Vendor', 'Needed for Q4')$$,
  'H7: member inserts pending certificate proposal with only allowed columns');

select lives_ok(
  $$update public.certificates set proposal_reason = 'Updated reason'
    where id = 'e7000000-0000-0000-0000-000000000499'$$,
  'member updates allowed column on own pending proposal');

select throws_ok(
  $$insert into public.certificates (name, kind, proposed_by, catalogue_status, proposed_provider, validity_months)
    values ('Bad Validity Proposal', 'exam', 'e7000000-0000-0000-0000-00000000b001', 'pending', 'Vendor', 24)$$,
  '42501', null, 'X7: member cannot set validity_months on pending proposal');

select throws_ok(
  $$insert into public.certificates (name, kind, proposed_by, catalogue_status, proposed_provider, course_id)
    values ('Bad Course Proposal', 'completion', 'e7000000-0000-0000-0000-00000000b001', 'pending', 'Vendor',
            'e7000000-0000-0000-0000-000000000301')$$,
  '42501', null, 'X7: member cannot set course_id on pending proposal');

select throws_ok(
  $$update public.certificates set level = 'Professional'
    where id = 'e7000000-0000-0000-0000-000000000499'$$,
  '42501', null, 'X7: member cannot change level on own pending proposal');

select throws_ok(
  $$update public.certificates set catalogue_status = 'approved'
    where id = 'e7000000-0000-0000-0000-000000000499'$$,
  '42501', null, 'X7: member cannot change catalogue_status on own pending proposal');

select pg_temp.logout();

-- 12: Admin updates catalogue columns on certificate (E8)
select pg_temp.login_as('e7a00000-0000-0000-0000-000000000004');
select lives_ok(
  $$update public.certificates set level = 'Professional', validity_months = 36
    where id = 'e7000000-0000-0000-0000-000000000401'$$,
  'E8: admin updates level and validity_months on certificate');

-- 13..14: Level 5 self-review guard preserved for manager (X8), allowed for admin (decision #76)
select lives_ok(
  $$update public.member_skills set verification_status = 'certified'
    where id = 'e7000000-0000-0000-0000-000000000802'$$,
  'linked admin can self-certify own Level 5 skill');
select pg_temp.logout();

select pg_temp.login_as('e7a00000-0000-0000-0000-000000000003');
select throws_ok(
  $$update public.member_skills set verification_status = 'certified'
    where id = 'e7000000-0000-0000-0000-000000000801'$$,
  '42501', null, 'X8: manager still cannot self-certify own Level 5 skill');
select pg_temp.logout();

select * from finish();
rollback;
