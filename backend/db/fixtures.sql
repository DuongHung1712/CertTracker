-- Local-only fixtures for the Rust db tests, applied after supabase/seed.sql (never to Supabase).
-- Gives every role-matrix side a non-empty, distinct row: Team Cloud (an, Châu) vs Team AI (Bình).
insert into public.training_records (id, member_id, certificate_id, status, progress, issued_date)
values
  ('5eed0000-0000-0000-0000-00000000d003', '5eed0000-0000-0000-0000-00000000b003',
   '5eed0000-0000-0000-0000-00000000e001', 'done', 100, public.vn_today() - 30),
  ('5eed0000-0000-0000-0000-00000000d002', '5eed0000-0000-0000-0000-00000000b002',
   '5eed0000-0000-0000-0000-00000000e002', 'done', 100, public.vn_today() - 60)
on conflict do nothing;
