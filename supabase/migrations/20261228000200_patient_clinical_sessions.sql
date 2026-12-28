-- Structured treatment sessions and execution. Legacy patients.metadata.sessions is preserved untouched.
create unique index if not exists patient_treatment_plan_items_clinic_version_id_key
  on public.patient_treatment_plan_items (clinic_id, version_id, id);

create table if not exists public.patient_treatment_sessions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  session_group_id uuid not null default gen_random_uuid(),
  revision_number integer not null default 1 check (revision_number > 0),
  corrects_session_id uuid,
  correction_reason text,
  appointment_id uuid,
  provider_id uuid,
  occurred_at timestamptz,
  complaint text not null default '',
  visit_reason text not null default '',
  examination text not null default '',
  diagnosis text not null default '',
  clinical_note text not null default '',
  follow_up_at timestamptz,
  follow_up_note text not null default '',
  status text not null default 'draft' check (status in ('draft', 'finalized', 'superseded', 'voided')),
  created_by uuid not null,
  finalized_by uuid,
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, id),
  unique (clinic_id, patient_id, id),
  unique (clinic_id, session_group_id, revision_number),
  foreign key (clinic_id, patient_id) references public.patients (clinic_id, id) on delete cascade,
  foreign key (clinic_id, provider_id) references public.providers (clinic_id, id) on delete restrict,
  foreign key (clinic_id, patient_id, corrects_session_id)
    references public.patient_treatment_sessions (clinic_id, patient_id, id) on delete restrict,
  check ((status <> 'finalized') or (occurred_at is not null and provider_id is not null and finalized_by is not null and finalized_at is not null)),
  check ((corrects_session_id is null and correction_reason is null) or (corrects_session_id is not null and length(btrim(coalesce(correction_reason, ''))) > 0))
);
create index if not exists idx_patient_treatment_sessions_patient_time
  on public.patient_treatment_sessions (clinic_id, patient_id, occurred_at desc, created_at desc);
create index if not exists idx_patient_treatment_sessions_provider_time
  on public.patient_treatment_sessions (clinic_id, provider_id, occurred_at desc);

create or replace function public.validate_patient_treatment_session_correction()
returns trigger language plpgsql as $$
declare prior_row public.patient_treatment_sessions%rowtype;
begin
  if new.corrects_session_id is null then
    if new.revision_number <> 1 then raise exception 'SESSION_REVISION_ONE_REQUIRED'; end if;
    return new;
  end if;
  select * into prior_row from public.patient_treatment_sessions
   where clinic_id = new.clinic_id and patient_id = new.patient_id and id = new.corrects_session_id;
  if not found or prior_row.status <> 'finalized' then raise exception 'CORRECTION_TARGET_NOT_FINALIZED'; end if;
  if new.session_group_id <> prior_row.session_group_id or new.revision_number <> prior_row.revision_number + 1 then
    raise exception 'SESSION_CORRECTION_REVISION_MISMATCH';
  end if;
  return new;
end;
$$;
drop trigger if exists patient_treatment_sessions_correction_guard on public.patient_treatment_sessions;
create trigger patient_treatment_sessions_correction_guard before insert on public.patient_treatment_sessions
  for each row execute function public.validate_patient_treatment_session_correction();

create table if not exists public.patient_treatment_session_procedures (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  session_id uuid not null,
  sort_order integer not null default 0,
  plan_id uuid,
  plan_version_id uuid,
  plan_item_id uuid,
  service_id uuid,
  service_name_snapshot text not null check (length(btrim(service_name_snapshot)) between 1 and 200),
  description text not null check (length(btrim(description)) > 0),
  diagnosis_snapshot text not null default '',
  completion_criterion text not null default '',
  tooth_assignment jsonb not null check (public.is_valid_fdi_tooth_assignment(tooth_assignment)),
  execution_status text not null default 'partial' check (execution_status in ('partial', 'completed', 'not_performed')),
  performed_quantity numeric(12,2) not null default 0 check (performed_quantity >= 0),
  clinical_note text not null default '',
  materials_used jsonb not null default '[]'::jsonb check (jsonb_typeof(materials_used) = 'array'),
  created_at timestamptz not null default now(),
  check (tooth_assignment->>'scope' <> 'full_mouth' or execution_status <> 'completed' or length(btrim(completion_criterion)) > 0),
  unique (clinic_id, id),
  foreign key (clinic_id, patient_id, session_id)
    references public.patient_treatment_sessions (clinic_id, patient_id, id) on delete cascade,
  foreign key (clinic_id, plan_id) references public.patient_treatment_plans (clinic_id, id) on delete restrict,
  foreign key (clinic_id, plan_id, plan_version_id)
    references public.patient_treatment_plan_versions (clinic_id, plan_id, id) on delete restrict,
  foreign key (clinic_id, plan_version_id, plan_item_id)
    references public.patient_treatment_plan_items (clinic_id, version_id, id) on delete restrict,
  foreign key (clinic_id, service_id) references public.clinic_services (clinic_id, id) on delete restrict,
  check ((plan_id is null and plan_version_id is null and plan_item_id is null) or (plan_id is not null and plan_version_id is not null and plan_item_id is not null))
);
create index if not exists idx_patient_treatment_session_procedures_session
  on public.patient_treatment_session_procedures (clinic_id, session_id, sort_order);
create index if not exists idx_patient_treatment_session_procedures_plan_item
  on public.patient_treatment_session_procedures (clinic_id, plan_item_id) where plan_item_id is not null;

create or replace function public.validate_patient_treatment_session_procedure_plan_link()
returns trigger language plpgsql as $$
declare plan_patient uuid; approved boolean; planned_assignment jsonb;
begin
  if new.plan_item_id is null then return new; end if;
  select p.patient_id,
         exists (select 1 from public.patient_treatment_plan_approvals a where a.clinic_id=new.clinic_id and a.plan_id=new.plan_id and a.version_id=new.plan_version_id and a.decision='approved'),
         item.tooth_assignment
    into plan_patient,approved,planned_assignment
    from public.patient_treatment_plans p
    join public.patient_treatment_plan_items item on item.clinic_id=p.clinic_id and item.plan_id=p.id and item.version_id=new.plan_version_id and item.id=new.plan_item_id
   where p.clinic_id=new.clinic_id and p.id=new.plan_id;
  if not found or plan_patient is distinct from new.patient_id then raise exception 'TREATMENT_PLAN_ITEM_PATIENT_SCOPE_MISMATCH'; end if;
  if not approved then raise exception 'TREATMENT_PLAN_VERSION_NOT_APPROVED'; end if;
  if planned_assignment->>'scope'='full_mouth' and new.tooth_assignment->>'scope'<>'full_mouth' then raise exception 'FULL_MOUTH_PLAN_ITEM_REQUIRES_FULL_MOUTH_EXECUTION'; end if;
  if planned_assignment->>'scope'='teeth' and (new.tooth_assignment->>'scope'<>'teeth' or exists (
    select 1 from jsonb_array_elements(new.tooth_assignment->'tooth_numbers') t
    where not (planned_assignment->'tooth_numbers' @> jsonb_build_array((t #>> '{}')::integer))
  )) then raise exception 'EXECUTED_TEETH_OUTSIDE_APPROVED_PLAN_ITEM'; end if;
  return new;
end;
$$;
drop trigger if exists patient_treatment_session_procedure_plan_guard on public.patient_treatment_session_procedures;
create trigger patient_treatment_session_procedure_plan_guard before insert or update on public.patient_treatment_session_procedures
  for each row execute function public.validate_patient_treatment_session_procedure_plan_link();

create or replace function public.save_patient_treatment_session_draft(
  p_mode text,p_clinic_id uuid,p_patient_id uuid,p_actor_user_id uuid,p_session_id uuid,p_target_session_id uuid,p_payload jsonb
) returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare out_id uuid; out_group_id uuid; next_revision integer; procedure_row record; procedure_id uuid; tooth_row record;
begin
  if p_mode not in ('create','update','correction') then raise exception 'INVALID_TREATMENT_SESSION_MODE'; end if;
  if p_payload is null or jsonb_typeof(p_payload->'procedures')<>'array' then raise exception 'INVALID_TREATMENT_SESSION_PROCEDURES'; end if;
  if p_mode='create' then
    if p_session_id is not null or p_target_session_id is not null then raise exception 'INVALID_TREATMENT_SESSION_MODE'; end if;
    insert into public.patient_treatment_sessions(clinic_id,patient_id,provider_id,appointment_id,occurred_at,complaint,visit_reason,examination,diagnosis,clinical_note,follow_up_at,follow_up_note,created_by)
    values(p_clinic_id,p_patient_id,nullif(p_payload->>'provider_id','')::uuid,nullif(p_payload->>'appointment_id','')::uuid,nullif(p_payload->>'occurred_at','')::timestamptz,
      coalesce(p_payload->>'complaint',''),coalesce(p_payload->>'visit_reason',''),coalesce(p_payload->>'examination',''),coalesce(p_payload->>'diagnosis',''),coalesce(p_payload->>'clinical_note',''),
      nullif(p_payload->>'follow_up_at','')::timestamptz,coalesce(p_payload->>'follow_up_note',''),p_actor_user_id)
    returning id,session_group_id into out_id,out_group_id;
  elsif p_mode='update' then
    if p_session_id is null or p_target_session_id is not null then raise exception 'SESSION_DRAFT_NOT_FOUND'; end if;
    update public.patient_treatment_sessions set provider_id=nullif(p_payload->>'provider_id','')::uuid,appointment_id=nullif(p_payload->>'appointment_id','')::uuid,
      occurred_at=nullif(p_payload->>'occurred_at','')::timestamptz,complaint=coalesce(p_payload->>'complaint',''),visit_reason=coalesce(p_payload->>'visit_reason',''),
      examination=coalesce(p_payload->>'examination',''),diagnosis=coalesce(p_payload->>'diagnosis',''),clinical_note=coalesce(p_payload->>'clinical_note',''),
      follow_up_at=nullif(p_payload->>'follow_up_at','')::timestamptz,follow_up_note=coalesce(p_payload->>'follow_up_note',''),updated_at=now()
     where clinic_id=p_clinic_id and patient_id=p_patient_id and id=p_session_id and status='draft'
     returning id,session_group_id into out_id,out_group_id;
    if not found then raise exception 'SESSION_DRAFT_NOT_FOUND'; end if;
    delete from public.patient_treatment_session_procedures proc where proc.clinic_id=p_clinic_id and proc.session_id=out_id;
  else
    if p_session_id is not null or p_target_session_id is null then raise exception 'SESSION_CORRECTION_TARGET_REQUIRED'; end if;
    select s.session_group_id,s.revision_number+1 into out_group_id,next_revision from public.patient_treatment_sessions s
     where s.clinic_id=p_clinic_id and s.patient_id=p_patient_id and s.id=p_target_session_id and s.status='finalized' for update;
    if not found then raise exception 'CORRECTION_TARGET_NOT_FINALIZED'; end if;
    if length(btrim(coalesce(p_payload->>'correction_reason','')))=0 then raise exception 'SESSION_CORRECTION_REASON_REQUIRED'; end if;
    insert into public.patient_treatment_sessions(clinic_id,patient_id,session_group_id,revision_number,corrects_session_id,correction_reason,
      provider_id,appointment_id,occurred_at,complaint,visit_reason,examination,diagnosis,clinical_note,follow_up_at,follow_up_note,created_by)
    values(p_clinic_id,p_patient_id,out_group_id,next_revision,p_target_session_id,btrim(p_payload->>'correction_reason'),
      nullif(p_payload->>'provider_id','')::uuid,nullif(p_payload->>'appointment_id','')::uuid,nullif(p_payload->>'occurred_at','')::timestamptz,
      coalesce(p_payload->>'complaint',''),coalesce(p_payload->>'visit_reason',''),coalesce(p_payload->>'examination',''),coalesce(p_payload->>'diagnosis',''),
      coalesce(p_payload->>'clinical_note',''),nullif(p_payload->>'follow_up_at','')::timestamptz,coalesce(p_payload->>'follow_up_note',''),p_actor_user_id)
    returning id into out_id;
  end if;

  for procedure_row in select * from jsonb_to_recordset(p_payload->'procedures') as x(
    sort_order integer,plan_id uuid,plan_version_id uuid,plan_item_id uuid,service_id uuid,service_name_snapshot text,description text,
    diagnosis_snapshot text,completion_criterion text,tooth_assignment jsonb,execution_status text,performed_quantity numeric,clinical_note text,materials_used jsonb,tooth_executions jsonb
  ) loop
    insert into public.patient_treatment_session_procedures(clinic_id,patient_id,session_id,sort_order,plan_id,plan_version_id,plan_item_id,service_id,
      service_name_snapshot,description,diagnosis_snapshot,completion_criterion,tooth_assignment,execution_status,performed_quantity,clinical_note,materials_used)
    values(p_clinic_id,p_patient_id,out_id,coalesce(procedure_row.sort_order,0),procedure_row.plan_id,procedure_row.plan_version_id,procedure_row.plan_item_id,procedure_row.service_id,
      btrim(procedure_row.service_name_snapshot),btrim(procedure_row.description),coalesce(procedure_row.diagnosis_snapshot,''),coalesce(procedure_row.completion_criterion,''),procedure_row.tooth_assignment,
      procedure_row.execution_status,coalesce(procedure_row.performed_quantity,0),coalesce(procedure_row.clinical_note,''),coalesce(procedure_row.materials_used,'[]'::jsonb)) returning id into procedure_id;
    if procedure_row.tooth_executions is not null and jsonb_typeof(procedure_row.tooth_executions)='array' then
      for tooth_row in select * from jsonb_to_recordset(procedure_row.tooth_executions) as t(tooth_number integer,execution_status text,performed_at timestamptz,note text) loop
        insert into public.patient_treatment_session_procedure_teeth(clinic_id,procedure_id,plan_item_id,tooth_number,execution_status,performed_at,note)
        values(p_clinic_id,procedure_id,procedure_row.plan_item_id,tooth_row.tooth_number,tooth_row.execution_status,coalesce(tooth_row.performed_at,now()),coalesce(tooth_row.note,''));
      end loop;
    end if;
  end loop;
  return out_id;
end;
$$;

create table if not exists public.patient_treatment_session_procedure_teeth (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  procedure_id uuid not null,
  plan_item_id uuid,
  tooth_number integer not null check (public.is_valid_fdi_tooth_assignment(jsonb_build_object('system','FDI','scope','teeth','tooth_numbers',jsonb_build_array(tooth_number)))),
  execution_status text not null check (execution_status in ('partial', 'completed')),
  performed_at timestamptz not null default now(),
  note text not null default '',
  created_at timestamptz not null default now(),
  unique (clinic_id, procedure_id, tooth_number),
  foreign key (clinic_id, procedure_id) references public.patient_treatment_session_procedures (clinic_id, id) on delete cascade,
  foreign key (clinic_id, plan_item_id) references public.patient_treatment_plan_items (clinic_id, id) on delete restrict
);
create index if not exists idx_session_procedure_teeth_procedure
  on public.patient_treatment_session_procedure_teeth (clinic_id, procedure_id, tooth_number);
create index if not exists idx_session_procedure_teeth_plan_tooth
  on public.patient_treatment_session_procedure_teeth (clinic_id, plan_item_id, tooth_number, execution_status) where plan_item_id is not null;

create table if not exists public.patient_treatment_session_events (
  id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid not null, session_id uuid not null,
  event_type text not null check (event_type in ('finalized', 'corrected', 'superseded', 'voided')),
  actor_user_id uuid not null, reason text not null default '', occurred_at timestamptz not null default now(), metadata jsonb not null default '{}'::jsonb,
  foreign key (clinic_id, patient_id, session_id) references public.patient_treatment_sessions (clinic_id, patient_id, id) on delete cascade
);
create index if not exists idx_patient_treatment_session_events_session on public.patient_treatment_session_events (clinic_id, session_id, occurred_at desc);

create table if not exists public.patient_treatment_session_files (
  id uuid primary key default gen_random_uuid(), clinic_id uuid not null, patient_id uuid not null, session_id uuid not null, medical_file_id uuid not null,
  attachment_note text not null default '', attached_by uuid not null, attached_at timestamptz not null default now(),
  unique (clinic_id, session_id, medical_file_id),
  foreign key (clinic_id, patient_id, session_id) references public.patient_treatment_sessions (clinic_id, patient_id, id) on delete cascade,
  foreign key (clinic_id, patient_id, medical_file_id) references public.medical_files (clinic_id, patient_id, id) on delete restrict
);
create index if not exists idx_patient_treatment_session_files_session on public.patient_treatment_session_files (clinic_id, session_id, attached_at);

create or replace function public.guard_patient_treatment_session_update()
returns trigger language plpgsql as $$
begin
  if old.status='draft' then
    if new.status not in ('draft','finalized') then raise exception 'INVALID_TREATMENT_SESSION_TRANSITION'; end if;
    if new.status='finalized' and (new.occurred_at is null or new.provider_id is null or new.finalized_by is null or new.finalized_at is null) then raise exception 'TREATMENT_SESSION_FINALIZATION_INCOMPLETE'; end if;
    return new;
  end if;
  if old.status='finalized' and new.status in ('superseded','voided')
     and new.clinic_id is not distinct from old.clinic_id and new.patient_id is not distinct from old.patient_id
     and new.session_group_id is not distinct from old.session_group_id and new.revision_number is not distinct from old.revision_number
     and new.occurred_at is not distinct from old.occurred_at and new.provider_id is not distinct from old.provider_id
     and new.complaint is not distinct from old.complaint and new.diagnosis is not distinct from old.diagnosis
     and new.clinical_note is not distinct from old.clinical_note then return new; end if;
  raise exception 'TREATMENT_SESSION_IMMUTABLE';
end;
$$;
drop trigger if exists patient_treatment_sessions_guard on public.patient_treatment_sessions;
create trigger patient_treatment_sessions_guard before update on public.patient_treatment_sessions for each row execute function public.guard_patient_treatment_session_update();

create or replace function public.finalize_patient_treatment_session(p_clinic_id uuid,p_patient_id uuid,p_session_id uuid,p_actor_user_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.patient_treatment_sessions%rowtype; procedure_count integer; row_tooth record;
begin
  select * into s from public.patient_treatment_sessions where clinic_id=p_clinic_id and patient_id=p_patient_id and id=p_session_id for update;
  if not found or s.status<>'draft' then return false; end if;
  if s.provider_id is null or s.occurred_at is null then raise exception 'TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED'; end if;
  select count(*) into procedure_count from public.patient_treatment_session_procedures where clinic_id=p_clinic_id and session_id=p_session_id;
  if procedure_count=0 then raise exception 'TREATMENT_SESSION_PROCEDURE_REQUIRED'; end if;
  if exists (select 1 from public.patient_treatment_session_procedures pr where pr.clinic_id=p_clinic_id and pr.session_id=p_session_id and pr.tooth_assignment->>'scope'='teeth' and pr.execution_status in ('partial','completed') and not exists (select 1 from public.patient_treatment_session_procedure_teeth t where t.clinic_id=pr.clinic_id and t.procedure_id=pr.id)) then raise exception 'TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED'; end if;
  if exists (
    select 1 from public.patient_treatment_session_procedures pr
    where pr.clinic_id=p_clinic_id and pr.session_id=p_session_id and pr.tooth_assignment->>'scope'='teeth' and pr.execution_status='completed'
      and exists (select 1 from jsonb_array_elements(pr.tooth_assignment->'tooth_numbers') planned(tooth)
        where not exists (select 1 from public.patient_treatment_session_procedure_teeth executed
          where executed.clinic_id=pr.clinic_id and executed.procedure_id=pr.id and executed.tooth_number=(planned.tooth #>> '{}')::integer and executed.execution_status='completed'))
  ) then raise exception 'COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH'; end if;
  for row_tooth in
    select pt.plan_item_id,pt.tooth_number from public.patient_treatment_session_procedure_teeth pt
    join public.patient_treatment_session_procedures pr on pr.clinic_id=pt.clinic_id and pr.id=pt.procedure_id
    where pt.clinic_id=p_clinic_id and pr.session_id=p_session_id and pt.plan_item_id is not null and pt.execution_status='completed'
  loop
    perform 1 from public.patient_treatment_plan_items i where i.clinic_id=p_clinic_id and i.id=row_tooth.plan_item_id for update;
    if exists (
      select 1 from public.patient_treatment_session_procedure_teeth old_t
      join public.patient_treatment_session_procedures old_p on old_p.clinic_id=old_t.clinic_id and old_p.id=old_t.procedure_id
      join public.patient_treatment_sessions old_s on old_s.clinic_id=old_p.clinic_id and old_s.id=old_p.session_id
      where old_t.clinic_id=p_clinic_id and old_t.plan_item_id=row_tooth.plan_item_id and old_t.tooth_number=row_tooth.tooth_number
        and old_t.execution_status='completed' and old_s.status='finalized' and old_s.id<>p_session_id
        and old_s.id<>coalesce(s.corrects_session_id,p_session_id)
    ) then raise exception 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED'; end if;
  end loop;
  if s.corrects_session_id is not null then
    update public.patient_treatment_sessions set status='superseded',updated_at=now() where clinic_id=p_clinic_id and patient_id=p_patient_id and id=s.corrects_session_id and status='finalized';
    if not found then raise exception 'CORRECTION_TARGET_NOT_FINALIZED'; end if;
    insert into public.patient_treatment_session_events(clinic_id,patient_id,session_id,event_type,actor_user_id,reason,metadata)
      values (p_clinic_id,p_patient_id,s.corrects_session_id,'superseded',p_actor_user_id,s.correction_reason,jsonb_build_object('replacement_session_id',p_session_id));
    insert into public.patient_treatment_session_events(clinic_id,patient_id,session_id,event_type,actor_user_id,reason,metadata)
      values (p_clinic_id,p_patient_id,p_session_id,'corrected',p_actor_user_id,s.correction_reason,jsonb_build_object('corrects_session_id',s.corrects_session_id));
  else
    insert into public.patient_treatment_session_events(clinic_id,patient_id,session_id,event_type,actor_user_id)
      values (p_clinic_id,p_patient_id,p_session_id,'finalized',p_actor_user_id);
  end if;
  update public.patient_treatment_sessions set status='finalized',finalized_by=p_actor_user_id,finalized_at=now(),updated_at=now() where clinic_id=p_clinic_id and id=p_session_id and status='draft';
  return true;
end;
$$;

create or replace view public.patient_treatment_plan_execution_progress as
with target as (
 select i.clinic_id,i.plan_id,i.version_id,i.id plan_item_id,i.tooth_assignment,
   case when i.tooth_assignment->>'scope'='teeth' then jsonb_array_length(i.tooth_assignment->'tooth_numbers') else 0 end target_teeth
 from public.patient_treatment_plan_items i
), used as (
 select pr.clinic_id,pr.plan_id,pr.plan_version_id version_id,pr.plan_item_id,
   count(distinct pt.tooth_number) filter(where pt.execution_status='completed') completed_teeth,
   count(distinct pt.tooth_number) filter(where pt.execution_status in ('partial','completed')) started_teeth,
   bool_or(pr.execution_status='completed') filter(where pr.tooth_assignment->>'scope'='full_mouth') full_completed,
   bool_or(pr.execution_status='partial') filter(where pr.tooth_assignment->>'scope'='full_mouth') full_partial
 from public.patient_treatment_session_procedures pr
 join public.patient_treatment_sessions s on s.clinic_id=pr.clinic_id and s.id=pr.session_id and s.status='finalized'
 left join public.patient_treatment_session_procedure_teeth pt on pt.clinic_id=pr.clinic_id and pt.procedure_id=pr.id
 where pr.plan_item_id is not null group by pr.clinic_id,pr.plan_id,pr.plan_version_id,pr.plan_item_id
)
select t.clinic_id,t.plan_id,t.version_id,t.plan_item_id,
 case when t.tooth_assignment->>'scope'='full_mouth' and coalesce(u.full_completed,false) then 'completed'
      when t.tooth_assignment->>'scope'='full_mouth' and (coalesce(u.full_partial,false) or coalesce(u.started_teeth,0)>0) then 'in_progress'
      when t.tooth_assignment->>'scope'='teeth' and coalesce(u.completed_teeth,0)>=t.target_teeth then 'completed'
      when coalesce(u.started_teeth,0)>0 then 'in_progress' else 'required' end execution_status,
 coalesce(u.completed_teeth,0)::integer completed_teeth,
 greatest(t.target_teeth-coalesce(u.completed_teeth,0),0)::integer remaining_teeth
from target t left join used u on u.clinic_id=t.clinic_id and u.plan_id=t.plan_id and u.version_id=t.version_id and u.plan_item_id=t.plan_item_id;

alter table public.patient_treatment_sessions enable row level security;
alter table public.patient_treatment_session_procedures enable row level security;
alter table public.patient_treatment_session_procedure_teeth enable row level security;
alter table public.patient_treatment_session_events enable row level security;
alter table public.patient_treatment_session_files enable row level security;
revoke all on public.patient_treatment_sessions,public.patient_treatment_session_procedures,public.patient_treatment_session_procedure_teeth,public.patient_treatment_session_events,public.patient_treatment_session_files from public,anon,authenticated;
grant select,insert,update on public.patient_treatment_sessions to service_role;
grant select,insert,update,delete on public.patient_treatment_session_procedures to service_role;
grant select,insert on public.patient_treatment_session_procedure_teeth,public.patient_treatment_session_events,public.patient_treatment_session_files to service_role;
grant select on public.patient_treatment_plan_execution_progress to service_role;
revoke all on function public.finalize_patient_treatment_session(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.finalize_patient_treatment_session(uuid,uuid,uuid,uuid) to service_role;
