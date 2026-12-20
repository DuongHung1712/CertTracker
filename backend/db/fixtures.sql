-- Local-only fixtures for the Rust db tests, applied after supabase/seed.sql (never to Supabase).
-- Certificates are swapped on purpose: trigger training_records_close_learning would close a member's open
-- learning item that targets the same certificate (seed: b003->e001, b002->e002).
-- Gives every role-matrix side a non-empty, distinct row: Team Cloud (an, Châu) vs Team AI (Bình).
insert into public.training_records (id, member_id, certificate_id, status, progress, issued_date)
values
  ('5eed0000-0000-0000-0000-00000000d003', '5eed0000-0000-0000-0000-00000000b003',
   '5eed0000-0000-0000-0000-00000000e002', 'done', 100, public.vn_today() - 30),
  ('5eed0000-0000-0000-0000-00000000d002', '5eed0000-0000-0000-0000-00000000b002',
   '5eed0000-0000-0000-0000-00000000e001', 'done', 100, public.vn_today() - 60)
on conflict do nothing;
