-- Phase 3: structured immutable prescription versions and append-only stop history.
-- Self-reported patients.metadata.medical_history.medications is preserved and not backfilled.
create table if not exists public.patient_prescriptions (
  id uuid primary key default gen_random_uuid(),clinic_id uuid not null,patient_id uuid not null,current_version_id uuid,
  created_by uuid not null,created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
  unique(clinic_id,id),unique(clinic_id,patient_id,id),
  foreign key(clinic_id,patient_id) references public.patients(clinic_id,id) on delete cascade
);
create index if not exists idx_patient_prescriptions_patient_created on public.patient_prescriptions(clinic_id,patient_id,created_at desc);

create table if not exists public.patient_prescription_versions (
  id uuid primary key default gen_random_uuid(),clinic_id uuid not null,prescription_id uuid not null,version_number integer not null check(version_number>0),
  supersedes_version_id uuid,session_id uuid,provider_id uuid,diagnosis_snapshot text not null default '',
  status text not null default 'draft' check(status in ('draft','issued')),prescribed_at timestamptz,issued_at timestamptz,issued_by uuid,
  created_by uuid not null,created_at timestamptz not null default now(),
  unique(clinic_id,id),unique(clinic_id,prescription_id,id),unique(clinic_id,prescription_id,version_number),
  foreign key(clinic_id,prescription_id) references public.patient_prescriptions(clinic_id,id) on delete cascade,
  foreign key(clinic_id,prescription_id,supersedes_version_id) references public.patient_prescription_versions(clinic_id,prescription_id,id) on delete restrict,
  foreign key(clinic_id,provider_id) references public.providers(clinic_id,id) on delete restrict,
  foreign key(clinic_id,session_id) references public.patient_treatment_sessions(clinic_id,id) on delete restrict,
  check((status='draft' and issued_at is null and issued_by is null) or (status='issued' and prescribed_at is not null and issued_at is not null and issued_by is not null and provider_id is not null))
);
create index if not exists idx_patient_prescription_versions_prescription on public.patient_prescription_versions(clinic_id,prescription_id,version_number desc);
create index if not exists idx_patient_prescription_versions_session on public.patient_prescription_versions(clinic_id,session_id,prescribed_at desc) where session_id is not null;
alter table public.patient_prescriptions drop constraint if exists patient_prescriptions_current_version_fkey;
alter table public.patient_prescriptions add constraint patient_prescriptions_current_version_fkey
  foreign key(clinic_id,id,current_version_id) references public.patient_prescription_versions(clinic_id,prescription_id,id) deferrable initially deferred;

create table if not exists public.patient_prescription_items (
  id uuid primary key default gen_random_uuid(),clinic_id uuid not null,prescription_id uuid not null,version_id uuid not null,sort_order integer not null default 0,
  medication_name text not null check(length(btrim(medication_name)) between 1 and 200),strength text not null default '',dosage_form text not null default '',
  dose text not null check(length(btrim(dose))>0),route text not null check(length(btrim(route))>0),frequency text not null check(length(btrim(frequency))>0),
  duration text not null check(length(btrim(duration))>0),quantity text not null default '',refills integer not null default 0 check(refills between 0 and 99),
  instructions text not null default '',created_at timestamptz not null default now(),
  unique(clinic_id,id),unique(clinic_id,version_id,id),
  foreign key(clinic_id,prescription_id,version_id) references public.patient_prescription_versions(clinic_id,prescription_id,id) on delete cascade
);
create index if not exists idx_patient_prescription_items_version on public.patient_prescription_items(clinic_id,version_id,sort_order);

create or replace function public.guard_patient_prescription_item_draft_only()
returns trigger language plpgsql as $$
declare c uuid;v uuid;state text;
begin
 c:=case when tg_op='DELETE' then old.clinic_id else new.clinic_id end;
 v:=case when tg_op='DELETE' then old.version_id else new.version_id end;
 select status into state from public.patient_prescription_versions where clinic_id=c and id=v;
 if state is distinct from 'draft' then raise exception 'ISSUED_PRESCRIPTION_VERSION_IMMUTABLE'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end;
$$;
drop trigger if exists patient_prescription_items_draft_only on public.patient_prescription_items;
create trigger patient_prescription_items_draft_only before insert or update or delete on public.patient_prescription_items for each row execute function public.guard_patient_prescription_item_draft_only();
create or replace function public.guard_patient_prescription_version_update()
returns trigger language plpgsql as $$ begin
 if old.status='draft' and new.status in ('draft','issued') then return new; end if;
 raise exception 'ISSUED_PRESCRIPTION_VERSION_IMMUTABLE';
end; $$;
drop trigger if exists patient_prescription_versions_immutable on public.patient_prescription_versions;
create trigger patient_prescription_versions_immutable before update on public.patient_prescription_versions for each row execute function public.guard_patient_prescription_version_update();

create table if not exists public.patient_prescription_events (
  id uuid primary key default gen_random_uuid(),clinic_id uuid not null,patient_id uuid not null,prescription_id uuid not null,version_id uuid,item_id uuid,
  event_type text not null check(event_type in ('issued','amended','discontinued','voided')),reason text not null default '',actor_user_id uuid not null,
  clinician_provider_id uuid,occurred_at timestamptz not null default now(),metadata jsonb not null default '{}'::jsonb,
  foreign key(clinic_id,patient_id,prescription_id) references public.patient_prescriptions(clinic_id,patient_id,id) on delete cascade,
  foreign key(clinic_id,prescription_id,version_id) references public.patient_prescription_versions(clinic_id,prescription_id,id) on delete restrict,
  foreign key(clinic_id,version_id,item_id) references public.patient_prescription_items(clinic_id,version_id,id) on delete restrict,
  foreign key(clinic_id,clinician_provider_id) references public.providers(clinic_id,id) on delete restrict,
  check((event_type not in ('discontinued','voided')) or length(btrim(reason))>0)
);
create index if not exists idx_patient_prescription_events_prescription on public.patient_prescription_events(clinic_id,prescription_id,occurred_at desc);
create index if not exists idx_patient_prescription_events_item on public.patient_prescription_events(clinic_id,item_id,occurred_at desc) where item_id is not null;

create or replace function public.save_patient_prescription_draft(p_mode text,p_clinic_id uuid,p_patient_id uuid,p_actor_user_id uuid,p_prescription_id uuid,p_base_version_id uuid,p_payload jsonb)
returns table(prescription_id uuid,version_id uuid,version_number integer)
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare out_prescription uuid;out_version uuid;next_version integer;row_item record;
begin
 if p_mode not in ('create','update','amend') then raise exception 'INVALID_PRESCRIPTION_MODE'; end if;
 if jsonb_typeof(p_payload->'items')<>'array' or jsonb_array_length(p_payload->'items')=0 then raise exception 'PRESCRIPTION_ITEMS_REQUIRED'; end if;
 if p_mode='create' then
   if p_prescription_id is not null or p_base_version_id is not null then raise exception 'INVALID_PRESCRIPTION_MODE'; end if;
   insert into public.patient_prescriptions(clinic_id,patient_id,created_by) values(p_clinic_id,p_patient_id,p_actor_user_id) returning id into out_prescription;
   next_version:=1;
   insert into public.patient_prescription_versions(clinic_id,prescription_id,version_number,provider_id,session_id,diagnosis_snapshot,prescribed_at,created_by)
   values(p_clinic_id,out_prescription,1,nullif(p_payload->>'provider_id','')::uuid,nullif(p_payload->>'session_id','')::uuid,coalesce(p_payload->>'diagnosis_snapshot',''),nullif(p_payload->>'prescribed_at','')::timestamptz,p_actor_user_id) returning id into out_version;
 elsif p_mode='update' then
   if p_prescription_id is null or p_base_version_id is null then raise exception 'PRESCRIPTION_DRAFT_NOT_FOUND'; end if;
   perform 1 from public.patient_prescriptions where clinic_id=p_clinic_id and patient_id=p_patient_id and id=p_prescription_id for update;
   if not found then raise exception 'PRESCRIPTION_NOT_FOUND'; end if;
   select v.version_number into next_version from public.patient_prescription_versions v where v.clinic_id=p_clinic_id and v.prescription_id=p_prescription_id and v.id=p_base_version_id and v.status='draft' for update;
   if not found then raise exception 'PRESCRIPTION_DRAFT_NOT_FOUND'; end if;
   out_prescription:=p_prescription_id;out_version:=p_base_version_id;
   update public.patient_prescription_versions set provider_id=nullif(p_payload->>'provider_id','')::uuid,session_id=nullif(p_payload->>'session_id','')::uuid,diagnosis_snapshot=coalesce(p_payload->>'diagnosis_snapshot',''),prescribed_at=nullif(p_payload->>'prescribed_at','')::timestamptz where clinic_id=p_clinic_id and id=out_version;
   delete from public.patient_prescription_items item where item.clinic_id=p_clinic_id and item.version_id=out_version;
 else
   if p_prescription_id is null or p_base_version_id is null then raise exception 'PRESCRIPTION_BASE_VERSION_REQUIRED'; end if;
   select v.version_number into next_version from public.patient_prescription_versions v join public.patient_prescriptions p on p.clinic_id=v.clinic_id and p.id=v.prescription_id
    where v.clinic_id=p_clinic_id and v.prescription_id=p_prescription_id and v.id=p_base_version_id and v.status='issued' and p.patient_id=p_patient_id for update of v;
   if not found then raise exception 'PRESCRIPTION_BASE_VERSION_NOT_ISSUED'; end if;
   next_version:=next_version+1;out_prescription:=p_prescription_id;
   insert into public.patient_prescription_versions(clinic_id,prescription_id,version_number,supersedes_version_id,provider_id,session_id,diagnosis_snapshot,prescribed_at,created_by)
   values(p_clinic_id,p_prescription_id,next_version,p_base_version_id,nullif(p_payload->>'provider_id','')::uuid,nullif(p_payload->>'session_id','')::uuid,coalesce(p_payload->>'diagnosis_snapshot',''),nullif(p_payload->>'prescribed_at','')::timestamptz,p_actor_user_id) returning id into out_version;
 end if;
 for row_item in select * from jsonb_to_recordset(p_payload->'items') as i(sort_order integer,medication_name text,strength text,dosage_form text,dose text,route text,frequency text,duration text,quantity text,refills integer,instructions text) loop
   insert into public.patient_prescription_items(clinic_id,prescription_id,version_id,sort_order,medication_name,strength,dosage_form,dose,route,frequency,duration,quantity,refills,instructions)
   values(p_clinic_id,out_prescription,out_version,coalesce(row_item.sort_order,0),btrim(row_item.medication_name),coalesce(row_item.strength,''),coalesce(row_item.dosage_form,''),btrim(row_item.dose),btrim(row_item.route),btrim(row_item.frequency),btrim(row_item.duration),coalesce(row_item.quantity,''),coalesce(row_item.refills,0),coalesce(row_item.instructions,''));
 end loop;
 return query select out_prescription,out_version,next_version;
end;
$$;

create or replace function public.issue_patient_prescription_version(p_clinic_id uuid,p_patient_id uuid,p_prescription_id uuid,p_version_id uuid,p_actor_user_id uuid,p_provider_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v public.patient_prescription_versions%rowtype;item_count integer;provider_kind text;
begin
 select pv.* into v from public.patient_prescription_versions pv join public.patient_prescriptions p on p.clinic_id=pv.clinic_id and p.id=pv.prescription_id and p.patient_id=p_patient_id
  where pv.clinic_id=p_clinic_id and pv.prescription_id=p_prescription_id and pv.id=p_version_id for update of pv;
 if not found or v.status<>'draft' then return false; end if;
 select p.provider_type into provider_kind from public.providers p where p.clinic_id=p_clinic_id and p.id=p_provider_id and p.deleted_at is null;
 if provider_kind is distinct from 'dentist' or v.provider_id is distinct from p_provider_id then raise exception 'PRESCRIBER_NOT_AUTHORIZED'; end if;
 if v.session_id is not null and not exists(select 1 from public.patient_treatment_sessions s where s.clinic_id=p_clinic_id and s.patient_id=p_patient_id and s.id=v.session_id and s.status='finalized') then raise exception 'PRESCRIPTION_SESSION_NOT_FINALIZED'; end if;
 select count(*) into item_count from public.patient_prescription_items i where i.clinic_id=p_clinic_id and i.version_id=p_version_id;
 if item_count=0 then raise exception 'PRESCRIPTION_ITEMS_REQUIRED'; end if;
 update public.patient_prescription_versions set status='issued',prescribed_at=coalesce(v.prescribed_at,now()),issued_at=now(),issued_by=p_actor_user_id where clinic_id=p_clinic_id and id=p_version_id;
 update public.patient_prescriptions set current_version_id=p_version_id,updated_at=now() where clinic_id=p_clinic_id and patient_id=p_patient_id and id=p_prescription_id;
 insert into public.patient_prescription_events(clinic_id,patient_id,prescription_id,version_id,event_type,actor_user_id,clinician_provider_id)
 values(p_clinic_id,p_patient_id,p_prescription_id,p_version_id,case when v.supersedes_version_id is null then 'issued' else 'amended' end,p_actor_user_id,p_provider_id);
 return true;
end;
$$;

create or replace function public.record_patient_prescription_discontinuation(p_clinic_id uuid,p_patient_id uuid,p_prescription_id uuid,p_version_id uuid,p_item_id uuid,p_actor_user_id uuid,p_provider_id uuid,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare event_id uuid; provider_kind text;
begin
 select provider_type into provider_kind from public.providers where clinic_id=p_clinic_id and id=p_provider_id and deleted_at is null;
 if provider_kind not in ('dentist','hygienist') or provider_kind is null then raise exception 'CLINICAL_PROVIDER_REQUIRED'; end if;
 if length(btrim(coalesce(p_reason,'')))=0 then raise exception 'DISCONTINUATION_REASON_REQUIRED'; end if;
 if not exists(select 1 from public.patient_prescription_versions v join public.patient_prescriptions p on p.clinic_id=v.clinic_id and p.id=v.prescription_id where v.clinic_id=p_clinic_id and v.prescription_id=p_prescription_id and v.id=p_version_id and v.status='issued' and p.patient_id=p_patient_id) then raise exception 'ISSUED_PRESCRIPTION_NOT_FOUND'; end if;
 if p_item_id is not null and not exists(select 1 from public.patient_prescription_items i where i.clinic_id=p_clinic_id and i.version_id=p_version_id and i.id=p_item_id) then raise exception 'PRESCRIPTION_ITEM_NOT_FOUND'; end if;
 insert into public.patient_prescription_events(clinic_id,patient_id,prescription_id,version_id,item_id,event_type,reason,actor_user_id,clinician_provider_id)
 values(p_clinic_id,p_patient_id,p_prescription_id,p_version_id,p_item_id,'discontinued',btrim(p_reason),p_actor_user_id,p_provider_id) returning id into event_id;
 return event_id;
end;
$$;

alter table public.patient_prescriptions enable row level security;
alter table public.patient_prescription_versions enable row level security;
alter table public.patient_prescription_items enable row level security;
alter table public.patient_prescription_events enable row level security;
revoke all on public.patient_prescriptions,public.patient_prescription_versions,public.patient_prescription_items,public.patient_prescription_events from public,anon,authenticated;
grant select,insert,update on public.patient_prescriptions to service_role;
grant select,insert,update on public.patient_prescription_versions to service_role;
grant select,insert,update,delete on public.patient_prescription_items to service_role;
grant select,insert on public.patient_prescription_events to service_role;
revoke all on function public.save_patient_prescription_draft(text,uuid,uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.issue_patient_prescription_version(uuid,uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
revoke all on function public.record_patient_prescription_discontinuation(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.save_patient_prescription_draft(text,uuid,uuid,uuid,uuid,uuid,jsonb) to service_role;
grant execute on function public.issue_patient_prescription_version(uuid,uuid,uuid,uuid,uuid,uuid) to service_role;
grant execute on function public.record_patient_prescription_discontinuation(uuid,uuid,uuid,uuid,uuid,uuid,uuid,text) to service_role;
