-- Additive guard: persist the parent patient on each prescription version and
-- enforce that an attached treatment session belongs to that same clinic and patient.
-- Existing mismatches fail closed for manual review; no rows are deleted or relinked.
do $$
begin
  if exists (
    select 1
    from public.patient_prescription_versions v
    join public.patient_prescriptions p
      on p.clinic_id = v.clinic_id and p.id = v.prescription_id
    join public.patient_treatment_sessions s
      on s.clinic_id = v.clinic_id and s.id = v.session_id
    where v.session_id is not null and s.patient_id is distinct from p.patient_id
  ) then
    raise exception 'EXISTING_PRESCRIPTION_SESSION_PATIENT_SCOPE_MISMATCH';
  end if;
end;
$$;

alter table public.patient_prescription_versions
  add column if not exists patient_id uuid;

update public.patient_prescription_versions v
set patient_id = p.patient_id
from public.patient_prescriptions p
where p.clinic_id = v.clinic_id
  and p.id = v.prescription_id
  and v.patient_id is null;

do $$
begin
  if exists (
    select 1
    from public.patient_prescription_versions v
    join public.patient_prescriptions p
      on p.clinic_id = v.clinic_id and p.id = v.prescription_id
    where v.patient_id is distinct from p.patient_id
  ) then
    raise exception 'PRESCRIPTION_VERSION_PATIENT_BACKFILL_MISMATCH';
  end if;
  if exists (
    select 1 from public.patient_prescription_versions where patient_id is null
  ) then
    raise exception 'PRESCRIPTION_VERSION_PATIENT_BACKFILL_INCOMPLETE';
  end if;
end;
$$;

alter table public.patient_prescription_versions
  alter column patient_id set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.patient_prescription_versions'::regclass
      and conname = 'patient_prescription_versions_clinic_patient_prescription_fkey'
  ) then
    alter table public.patient_prescription_versions
      add constraint patient_prescription_versions_clinic_patient_prescription_fkey
      foreign key (clinic_id, patient_id, prescription_id)
      references public.patient_prescriptions (clinic_id, patient_id, id)
      on delete cascade;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.patient_prescription_versions'::regclass
      and conname = 'patient_prescription_versions_clinic_patient_session_fkey'
  ) then
    alter table public.patient_prescription_versions
      add constraint patient_prescription_versions_clinic_patient_session_fkey
      foreign key (clinic_id, patient_id, session_id)
      references public.patient_treatment_sessions (clinic_id, patient_id, id)
      on delete restrict;
  end if;
end;
$$;

create index if not exists idx_patient_prescription_versions_patient_session
  on public.patient_prescription_versions (clinic_id, patient_id, session_id)
  where session_id is not null;

create or replace function public.set_patient_prescription_version_patient_scope()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
declare parent_patient_id uuid;
begin
  select p.patient_id into parent_patient_id
  from public.patient_prescriptions p
  where p.clinic_id = new.clinic_id and p.id = new.prescription_id;
  if not found then raise exception 'PRESCRIPTION_NOT_FOUND'; end if;
  if new.patient_id is not null and new.patient_id is distinct from parent_patient_id then
    raise exception 'PRESCRIPTION_VERSION_PATIENT_SCOPE_MISMATCH';
  end if;
  new.patient_id := parent_patient_id;
  return new;
end;
$$;

drop trigger if exists patient_prescription_versions_patient_scope on public.patient_prescription_versions;
create trigger patient_prescription_versions_patient_scope
  before insert or update of clinic_id, patient_id, prescription_id
  on public.patient_prescription_versions
  for each row execute function public.set_patient_prescription_version_patient_scope();

revoke all on function public.set_patient_prescription_version_patient_scope() from public, anon, authenticated;
