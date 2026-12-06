-- (a) Confused-deputy guard: the evidence route signs whatever evidence_path is stored,
-- so constrain every non-null key to this record's own member/record folder.
alter table public.training_records
  drop constraint if exists training_records_evidence_path_check,
  add constraint training_records_evidence_path_check check (
    evidence_path is null
    or evidence_path ~ ('^' || member_id::text || '/' || id::text || '/[0-9]+\.(pdf|jpg|png|webp)$')
  );

-- (b) Members may only propose name/kind/provider/url/reason; catalogue fields and review stamps belong to admins.
create function public.certificates_member_columns() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.app_role() is not distinct from 'admin' or auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.cert_type_id is not null or new.level is not null or new.validity_months is not null
       or new.course_id is not null or new.reviewed_by is not null or new.reviewed_at is not null then
      raise exception 'only an admin can set catalogue fields on a certificate' using errcode = '42501';
    end if;
  elsif (new.cert_type_id, new.level, new.validity_months, new.course_id,
         new.reviewed_by, new.reviewed_at, new.proposed_by, new.catalogue_status)
        is distinct from
        (old.cert_type_id, old.level, old.validity_months, old.course_id,
         old.reviewed_by, old.reviewed_at, old.proposed_by, old.catalogue_status) then
    raise exception 'only an admin can change catalogue fields on a certificate' using errcode = '42501';
  end if;
  return new;
end; $$;

create trigger certificates_member_columns before insert or update on public.certificates
  for each row execute function public.certificates_member_columns();
