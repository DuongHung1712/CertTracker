-- Local development seed. Test-only credentials; never used outside local Supabase.
-- UUIDs use the 5eed prefix so they never collide with pgTAP fixtures (tests run on the seeded DB).
insert into public.dcs (id, name) values ('5eed0000-0000-0000-0000-0000000000d1', 'DC34');
insert into public.programs (id, name, dc_id)
  values ('5eed0000-0000-0000-0000-0000000000f1', 'Digital Delivery', '5eed0000-0000-0000-0000-0000000000d1');
insert into public.teams (id, name, program_id) values
  ('5eed0000-0000-0000-0000-00000000a001', 'Team Cloud', '5eed0000-0000-0000-0000-0000000000f1'),
  ('5eed0000-0000-0000-0000-00000000a002', 'Team AI', '5eed0000-0000-0000-0000-0000000000f1');

insert into public.members (id, full_name, email, team_id) values
  ('5eed0000-0000-0000-0000-00000000b001', 'Nguyễn Văn An', 'an@certtracker.test', '5eed0000-0000-0000-0000-00000000a001'),
  ('5eed0000-0000-0000-0000-00000000b002', 'Trần Thị Bình', 'binh@certtracker.test', '5eed0000-0000-0000-0000-00000000a002'),
  ('5eed0000-0000-0000-0000-00000000b003', 'Lê Minh Châu', 'member@certtracker.test', '5eed0000-0000-0000-0000-00000000a001');

insert into public.cert_types (id, name) values
  ('5eed0000-0000-0000-0000-00000000c001', 'Cloud'),
  ('5eed0000-0000-0000-0000-00000000c002', 'AI');
insert into public.providers (id, name) values
  ('5eed0000-0000-0000-0000-00000000c101', 'AWS'),
  ('5eed0000-0000-0000-0000-00000000c102', 'NVIDIA'),
  ('5eed0000-0000-0000-0000-00000000c103', 'DeepLearning.AI');
-- Certificates and courses share ids for the two exams, as after the catalogue migration.
insert into public.certificates (id, name, kind, cert_type_id, provider_id, level, validity_months, url) values
  ('5eed0000-0000-0000-0000-00000000e001', 'AWS Solutions Architect Associate', 'exam',
   '5eed0000-0000-0000-0000-00000000c001', '5eed0000-0000-0000-0000-00000000c101', 'Associate', 36,
   'https://aws.amazon.com/certification/certified-solutions-architect-associate/'),
  ('5eed0000-0000-0000-0000-00000000e002', 'NVIDIA Generative AI LLMs', 'exam',
   '5eed0000-0000-0000-0000-00000000c002', '5eed0000-0000-0000-0000-00000000c102', 'Associate', 24, null);
insert into public.courses (id, name, provider_id, refundable, cost, cost_currency, est_hours, prepares_for_id) values
  ('5eed0000-0000-0000-0000-00000000e001', 'AWS Solutions Architect Associate',
   '5eed0000-0000-0000-0000-00000000c101', true, null, null, null, '5eed0000-0000-0000-0000-00000000e001'),
  ('5eed0000-0000-0000-0000-00000000e002', 'NVIDIA Generative AI LLMs',
   '5eed0000-0000-0000-0000-00000000c102', false, null, null, null, '5eed0000-0000-0000-0000-00000000e002'),
  ('5eed0000-0000-0000-0000-00000000e003', 'Machine Learning Specialization',
   '5eed0000-0000-0000-0000-00000000c103', false, null, null, null, null);
-- A course completion (no validity) granted by the course above; no records, for the e2e. Same provider as supabase/catalog/courses.sql,
-- whose page states no total hours and only a monthly subscription, so hours and cost are empty here too.
insert into public.certificates (id, name, kind, cert_type_id, provider_id, course_id) values
  ('5eed0000-0000-0000-0000-00000000e103', 'Machine Learning Specialization', 'completion',
   '5eed0000-0000-0000-0000-00000000c002', '5eed0000-0000-0000-0000-00000000c103',
   '5eed0000-0000-0000-0000-00000000e003');

insert into public.training_records (member_id, certificate_id, course_id, status, progress, issued_date, planned_exam_date) values
  ('5eed0000-0000-0000-0000-00000000b001', '5eed0000-0000-0000-0000-00000000e001', '5eed0000-0000-0000-0000-00000000e001', 'done', 100, public.vn_today() - 1070, null);

-- The journey (decision #72): Bình studies the NVIDIA course for its exam; Châu plans AWS on her own.
insert into public.learning_items (member_id, course_id, target_certificate_id, status, progress, planned_date) values
  ('5eed0000-0000-0000-0000-00000000b002', '5eed0000-0000-0000-0000-00000000e002', '5eed0000-0000-0000-0000-00000000e002', 'in_progress', 40, public.vn_today() + 20),
  ('5eed0000-0000-0000-0000-00000000b003', null, '5eed0000-0000-0000-0000-00000000e001', 'not_started', 0, null);

-- Login users (email + password). Members must exist first so the profile trigger links them.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  extensions.crypt('Password123!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', ''
from (values
  ('5eed0000-0000-0000-0000-00000000f00a'::uuid, 'admin@certtracker.test'),
  ('5eed0000-0000-0000-0000-00000000f00b'::uuid, 'manager@certtracker.test'),
  ('5eed0000-0000-0000-0000-00000000f00c'::uuid, 'member@certtracker.test')
) as u (id, email);

insert into auth.identities (user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id, u.id::text, json_build_object('sub', u.id::text, 'email', u.email), 'email', now(), now(), now()
from auth.users u
where u.email like '%@certtracker.test';

update public.profiles set role = 'admin' where user_id = '5eed0000-0000-0000-0000-00000000f00a';
update public.profiles set role = 'manager' where user_id = '5eed0000-0000-0000-0000-00000000f00b';
insert into public.manager_scopes (team_id, user_id)
  values ('5eed0000-0000-0000-0000-00000000a001', '5eed0000-0000-0000-0000-00000000f00b');

-- Skills matrix demo data (moved from migration 20261119000001: it names seed-only members and certificates).
-- The canonical 9 skill_domains and 200 skills catalogue are seeded by migrations
-- (20261126000001_my_skills_persistence.sql + 20261130000001_normalize_skills_catalog.sql
--  + 20261130000002_curate_skills_catalog.sql),
-- so seed.sql only inserts demo certificate links and member_skills rows.

-- Link Skills to Certificates in Seed DB
insert into public.skill_certificate_links (skill_id, certificate_id, proves_level)
select
  '5eed0000-0000-0000-0000-00000000a201',
  '5eed0000-0000-0000-0000-00000000e001',
  3
where exists (select 1 from public.certificates where id = '5eed0000-0000-0000-0000-00000000e001')
on conflict (skill_id, certificate_id) do nothing;

insert into public.skill_certificate_links (skill_id, certificate_id, proves_level)
select
  '5eed0000-0000-0000-0000-00000000a211',
  '5eed0000-0000-0000-0000-00000000e002',
  2
where exists (select 1 from public.certificates where id = '5eed0000-0000-0000-0000-00000000e002')
on conflict (skill_id, certificate_id) do nothing;

-- Member Skills for Nguyễn Văn An (an@certtracker.test, 5eed0000-0000-0000-0000-00000000b001) and Lê Minh Châu (member@certtracker.test, 5eed0000-0000-0000-0000-00000000b003).
-- Châu keeps zero training_records so e2e/dashboard.spec.ts and e2e/approval.spec.ts stay clean; non-L5 rows are self_assessed and a213 is an L5 endorsement request.
-- An holds e001 (AWS SAA), so a201 automatically derives Certified proof from training_records + skill_certificate_links.
insert into public.member_skills (
  member_id, skill_id, current_level, years_of_experience,
  verification_status, manager_endorsement_requested, evidence_note, last_evaluated_at
) values
  ('5eed0000-0000-0000-0000-00000000b001', '5eed0000-0000-0000-0000-00000000a201', 4, 4.0, 'self_assessed', false, 'Designed and operated multi-AZ AWS production workloads backed by AWS SAA certification.', '2026-10-15'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a201', 4, 5.0, 'self_assessed', false, 'Led production migration of core microservices to AWS EKS with multi-AZ failover and IAM Role for Service Accounts.', '2026-10-15'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a202', 3, 3.0, 'self_assessed', false, 'Maintains production Kubernetes manifests, node pools, and pod disruption budgets across 3 clusters.', '2026-09-20'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a203', 4, 4.0, 'self_assessed', false, 'Author of our internal VPC & RDS reusable Terraform modules used across 6 client project repositories.', '2026-11-01'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a204', 4, 5.0, 'self_assessed', false, 'Architected CertTracker UI with Base UI, accessible radix primitives, and strict dual-axis theme switcher.', '2026-11-12'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a205', 4, 4.0, 'self_assessed', false, 'Enforced zero-any lint rules across codebase; maintained Supabase auto-generated schema bindings.', '2026-10-18'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a206', 3, 3.0, 'self_assessed', false, 'Implemented transactional outbox pattern for notification queue in Go microservice.', '2026-08-30'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a207', 3, 4.0, 'self_assessed', false, 'Designed CertTracker RLS security invoker policies and compound indices for 100k+ certificate rows.', '2026-09-10'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a208', 2, 2.0, 'self_assessed', false, 'Implemented PKCE auth flow and CSRF protections across team internal web properties.', '2026-07-15'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a209', 3, 3.0, 'self_assessed', false, 'Engineered zero-downtime deployment pipelines with Vitest and Playwright end-to-end regression gates.', '2026-10-02'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a210', 2, 2.0, 'self_assessed', false, 'Configured Grafana dashboards for API response p99 latency and database connection pool saturation.', '2026-08-14'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a211', 2, 2.0, 'self_assessed', false, 'Integrated server-side DeepSeek analysis pipelines with sanitized member IDs respecting decision #50.', '2026-11-05'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a212', 4, 4.0, 'self_assessed', false, 'Authored OpenAPI 3.1 specifications and unified response envelope patterns for all team services.', '2026-10-25'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a213', 5, 4.0, 'pending_review', true, 'Submitted RFC for asynchronous export worker queue. Endorsement review requested from DC Manager for Level 5 DC Master.', '2026-11-15'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a214', 3, 3.0, 'self_assessed', false, 'Mentored 2 junior engineers through their first production release cycle; authored team Git conventions guide.', '2026-10-30'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a215', 1, 1.0, 'self_assessed', false, 'Basic event listener consumer implemented in development environment.', '2026-06-12'),
  ('5eed0000-0000-0000-0000-00000000b003', '5eed0000-0000-0000-0000-00000000a216', 3, 3.0, 'self_assessed', false, 'Achieved sub-100ms LCP on CertTracker dashboard views with zero cumulative layout shift (CLS).', '2026-09-18')
on conflict (member_id, skill_id) do nothing;
