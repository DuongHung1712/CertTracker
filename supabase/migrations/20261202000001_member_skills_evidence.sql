-- Adds optional evidence_url (external link) and evidence_path (Supabase Storage key)
-- to public.member_skills so members can attach files or links backing up skill ratings.

alter table public.member_skills
  add column if not exists evidence_url text,
  add column if not exists evidence_path text;

alter table public.member_skills
  drop constraint if exists member_skills_evidence_url_check,
  add constraint member_skills_evidence_url_check
    check (
      evidence_url is null
      or (length(btrim(evidence_url)) between 1 and 2000 and evidence_url ~* '^https?://')
    );

-- The key must live under this row's own folder: the evidence route signs whatever path is stored,
-- so without this a member could point it at another member's file (confused deputy).
alter table public.member_skills
  drop constraint if exists member_skills_evidence_path_check,
  add constraint member_skills_evidence_path_check
    check (
      evidence_path is null
      or evidence_path ~ ('^' || member_id::text || '/skills/' || id::text || '/[0-9]+\.(pdf|jpg|png|webp)$')
    );
