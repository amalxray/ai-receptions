create or replace function public.validate_patient_treatment_session_procedure_plan_link()
returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  plan_patient uuid;
  approved boolean;
  planned_assignment jsonb;
  session_status text;
begin
  select s.status into session_status
    from public.patient_treatment_sessions s
   where s.clinic_id=new.clinic_id and s.patient_id=new.patient_id and s.id=new.session_id
   for update;
  if not found then raise exception 'TREATMENT_SESSION_NOT_FOUND'; end if;
  if session_status <> 'draft' then raise exception 'TREATMENT_SESSION_IMMUTABLE'; end if;
  if tg_op='UPDATE' and old.session_id is distinct from new.session_id then
    raise exception 'TREATMENT_SESSION_PROCEDURE_SESSION_IMMUTABLE';
  end if;

  if new.plan_item_id is null or not coalesce(public.is_valid_fdi_tooth_assignment(new.tooth_assignment),false) then
    return new;
  end if;

  if exists (
    select 1
      from public.patient_treatment_session_procedures existing
     where existing.clinic_id=new.clinic_id
       and existing.session_id=new.session_id
       and existing.plan_item_id=new.plan_item_id
       and existing.id <> new.id
       and (
         new.tooth_assignment->>'scope'='full_mouth'
         or existing.tooth_assignment->>'scope'='full_mouth'
         or exists (
           select 1
             from jsonb_array_elements(new.tooth_assignment->'tooth_numbers') new_tooth(value)
            where existing.tooth_assignment->'tooth_numbers'
              @> jsonb_build_array((new_tooth.value #>> '{}')::integer)
         )
       )
  ) then
    raise exception 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION';
  end if;

  select p.patient_id,
         exists (
           select 1 from public.patient_treatment_plan_approvals a
            where a.clinic_id=new.clinic_id and a.plan_id=new.plan_id
              and a.version_id=new.plan_version_id and a.decision='approved'
         ),
         item.tooth_assignment
    into plan_patient,approved,planned_assignment
    from public.patient_treatment_plans p
    join public.patient_treatment_plan_items item
      on item.clinic_id=p.clinic_id and item.plan_id=p.id
     and item.version_id=new.plan_version_id and item.id=new.plan_item_id
   where p.clinic_id=new.clinic_id and p.id=new.plan_id;
  if not found or plan_patient is distinct from new.patient_id then
    raise exception 'TREATMENT_PLAN_ITEM_PATIENT_SCOPE_MISMATCH';
  end if;
  if not approved then raise exception 'TREATMENT_PLAN_VERSION_NOT_APPROVED'; end if;
  if planned_assignment->>'scope'='full_mouth' and new.tooth_assignment->>'scope'<>'full_mouth' then
    raise exception 'FULL_MOUTH_PLAN_ITEM_REQUIRES_FULL_MOUTH_EXECUTION';
  end if;
  if planned_assignment->>'scope'='teeth' and (
    new.tooth_assignment->>'scope'<>'teeth'
    or exists (
      select 1 from jsonb_array_elements(new.tooth_assignment->'tooth_numbers') tooth
       where not (planned_assignment->'tooth_numbers' @> jsonb_build_array((tooth #>> '{}')::integer))
    )
  ) then
    raise exception 'EXECUTED_TEETH_OUTSIDE_APPROVED_PLAN_ITEM';
  end if;
  return new;
end;
$$;

create or replace function public.validate_patient_treatment_session_procedure_tooth()
returns trigger language plpgsql set search_path=pg_catalog,public,pg_temp as $$
declare
  session_status text;
  procedure_plan_item_id uuid;
  procedure_assignment jsonb;
  procedure_execution_status text;
begin
  select s.status,pr.plan_item_id,pr.tooth_assignment,pr.execution_status
    into session_status,procedure_plan_item_id,procedure_assignment,procedure_execution_status
    from public.patient_treatment_session_procedures pr
    join public.patient_treatment_sessions s
      on s.clinic_id=pr.clinic_id and s.patient_id=pr.patient_id and s.id=pr.session_id
   where pr.clinic_id=new.clinic_id and pr.id=new.procedure_id
   for update of s;
  if not found then raise exception 'TREATMENT_SESSION_PROCEDURE_NOT_FOUND'; end if;
  if session_status <> 'draft' then raise exception 'TREATMENT_SESSION_IMMUTABLE'; end if;
  if procedure_execution_status='not_performed' then
    raise exception 'NOT_PERFORMED_PROCEDURE_HAS_TOOTH_EXECUTION';
  end if;
  if new.plan_item_id is distinct from procedure_plan_item_id then
    raise exception 'SESSION_PROCEDURE_PLAN_ITEM_MISMATCH';
  end if;
  if procedure_assignment->>'scope' <> 'teeth'
     or not (procedure_assignment->'tooth_numbers' @> jsonb_build_array(new.tooth_number)) then
    raise exception 'EXECUTED_TOOTH_OUTSIDE_PROCEDURE_ASSIGNMENT';
  end if;
  return new;
end;
$$;

drop trigger if exists patient_treatment_session_procedure_tooth_guard
  on public.patient_treatment_session_procedure_teeth;
create trigger patient_treatment_session_procedure_tooth_guard
  before insert or update on public.patient_treatment_session_procedure_teeth
  for each row execute function public.validate_patient_treatment_session_procedure_tooth();

create or replace function public.assert_patient_treatment_session_execution_unique(
  p_clinic_id uuid,p_session_id uuid,p_corrects_session_id uuid
) returns void language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare
  plan_item_row record;
begin
  if exists (
    select 1
      from public.patient_treatment_session_procedures first_proc
      join public.patient_treatment_session_procedures second_proc
        on second_proc.clinic_id=first_proc.clinic_id
       and second_proc.session_id=first_proc.session_id
       and second_proc.plan_item_id=first_proc.plan_item_id
       and second_proc.id>first_proc.id
     where first_proc.clinic_id=p_clinic_id
       and first_proc.session_id=p_session_id
       and first_proc.plan_item_id is not null
       and (
         first_proc.tooth_assignment->>'scope'='full_mouth'
         or second_proc.tooth_assignment->>'scope'='full_mouth'
         or exists (
           select 1
             from jsonb_array_elements(first_proc.tooth_assignment->'tooth_numbers') first_tooth(value)
            where second_proc.tooth_assignment->'tooth_numbers'
              @> jsonb_build_array((first_tooth.value #>> '{}')::integer)
         )
       )
  ) then
    raise exception 'PLAN_ITEM_TOOTH_DUPLICATED_IN_SESSION';
  end if;

  for plan_item_row in
    select distinct pr.plan_item_id
      from public.patient_treatment_session_procedures pr
     where pr.clinic_id=p_clinic_id and pr.session_id=p_session_id
       and pr.plan_item_id is not null
     order by pr.plan_item_id
  loop
    perform 1
      from public.patient_treatment_plan_items item
     where item.clinic_id=p_clinic_id and item.id=plan_item_row.plan_item_id
     for update;
    if not found then raise exception 'PLAN_ITEM_LOOKUP_FAILED'; end if;
  end loop;

  if exists (
    select 1
      from public.patient_treatment_session_procedures current_proc
      join public.patient_treatment_session_procedures previous_proc
        on previous_proc.clinic_id=current_proc.clinic_id
       and previous_proc.plan_item_id=current_proc.plan_item_id
       and previous_proc.execution_status='completed'
      join public.patient_treatment_sessions previous_session
        on previous_session.clinic_id=previous_proc.clinic_id
       and previous_session.id=previous_proc.session_id
       and previous_session.status='finalized'
     where current_proc.clinic_id=p_clinic_id
       and current_proc.session_id=p_session_id
       and current_proc.plan_item_id is not null
       and current_proc.execution_status in ('partial','completed')
       and previous_session.id<>p_session_id
       and previous_session.id<>coalesce(p_corrects_session_id,p_session_id)
       and (
         current_proc.tooth_assignment->>'scope'='full_mouth'
         or previous_proc.tooth_assignment->>'scope'='full_mouth'
       )
  ) then
    raise exception 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED';
  end if;

  if exists (
    select 1
      from public.patient_treatment_session_procedure_teeth current_tooth
      join public.patient_treatment_session_procedures current_proc
        on current_proc.clinic_id=current_tooth.clinic_id
       and current_proc.id=current_tooth.procedure_id
       and current_proc.plan_item_id=current_tooth.plan_item_id
      join public.patient_treatment_session_procedure_teeth previous_tooth
        on previous_tooth.clinic_id=current_tooth.clinic_id
       and previous_tooth.plan_item_id=current_proc.plan_item_id
       and previous_tooth.tooth_number=current_tooth.tooth_number
       and previous_tooth.execution_status='completed'
      join public.patient_treatment_session_procedures previous_proc
        on previous_proc.clinic_id=previous_tooth.clinic_id
       and previous_proc.id=previous_tooth.procedure_id
      join public.patient_treatment_sessions previous_session
        on previous_session.clinic_id=previous_proc.clinic_id
       and previous_session.id=previous_proc.session_id
       and previous_session.status='finalized'
     where current_tooth.clinic_id=p_clinic_id
       and current_proc.session_id=p_session_id
       and current_proc.plan_item_id is not null
       and previous_session.id<>p_session_id
       and previous_session.id<>coalesce(p_corrects_session_id,p_session_id)
  ) then
    raise exception 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED';
  end if;

  if exists (
    select 1
      from public.patient_treatment_session_procedures current_proc
      join public.patient_treatment_session_procedures previous_proc
        on previous_proc.clinic_id=current_proc.clinic_id
       and previous_proc.plan_item_id=current_proc.plan_item_id
       and previous_proc.execution_status='completed'
      join public.patient_treatment_session_procedure_teeth previous_tooth
        on previous_tooth.clinic_id=previous_proc.clinic_id
       and previous_tooth.procedure_id=previous_proc.id
       and previous_tooth.execution_status='completed'
      join public.patient_treatment_sessions previous_session
        on previous_session.clinic_id=previous_proc.clinic_id
       and previous_session.id=previous_proc.session_id
       and previous_session.status='finalized'
     where current_proc.clinic_id=p_clinic_id
       and current_proc.session_id=p_session_id
       and current_proc.plan_item_id is not null
       and current_proc.tooth_assignment->>'scope'='full_mouth'
       and current_proc.execution_status in ('partial','completed')
       and previous_session.id<>p_session_id
       and previous_session.id<>coalesce(p_corrects_session_id,p_session_id)
  ) then
    raise exception 'PLAN_ITEM_TOOTH_ALREADY_COMPLETED';
  end if;
end;
$$;

create or replace function public.validate_patient_treatment_session_execution_unique()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if old.status='draft' and new.status='finalized' then
    perform public.assert_patient_treatment_session_execution_unique(
      new.clinic_id,new.id,new.corrects_session_id
    );
  end if;
  return new;
end;
$$;

drop trigger if exists patient_treatment_sessions_execution_unique_guard
  on public.patient_treatment_sessions;
create trigger patient_treatment_sessions_execution_unique_guard
  before update of status on public.patient_treatment_sessions
  for each row when (old.status='draft' and new.status='finalized')
  execute function public.validate_patient_treatment_session_execution_unique();

create or replace function public.finalize_patient_treatment_session(
  p_clinic_id uuid,p_patient_id uuid,p_session_id uuid,p_actor_user_id uuid
) returns boolean language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare
  session_row public.patient_treatment_sessions%rowtype;
  procedure_count integer;
begin
  select * into session_row
    from public.patient_treatment_sessions
   where clinic_id=p_clinic_id and patient_id=p_patient_id and id=p_session_id
   for update;
  if not found or session_row.status<>'draft' then return false; end if;
  if session_row.provider_id is null or session_row.occurred_at is null then
    raise exception 'TREATMENT_SESSION_PROVIDER_AND_TIME_REQUIRED';
  end if;

  select count(*) into procedure_count
    from public.patient_treatment_session_procedures
   where clinic_id=p_clinic_id and session_id=p_session_id;
  if procedure_count=0 then raise exception 'TREATMENT_SESSION_PROCEDURE_REQUIRED'; end if;

  if exists (
    select 1
      from public.patient_treatment_session_procedures pr
     where pr.clinic_id=p_clinic_id and pr.session_id=p_session_id
       and pr.tooth_assignment->>'scope'='teeth'
       and pr.execution_status in ('partial','completed')
       and not exists (
         select 1 from public.patient_treatment_session_procedure_teeth tooth
          where tooth.clinic_id=pr.clinic_id and tooth.procedure_id=pr.id
       )
  ) then
    raise exception 'TREATMENT_SESSION_EXECUTED_TEETH_REQUIRED';
  end if;

  if exists (
    select 1
      from public.patient_treatment_session_procedures pr
     where pr.clinic_id=p_clinic_id and pr.session_id=p_session_id
       and pr.tooth_assignment->>'scope'='teeth'
       and pr.execution_status='completed'
       and exists (
         select 1
           from jsonb_array_elements(pr.tooth_assignment->'tooth_numbers') planned(tooth)
          where not exists (
            select 1 from public.patient_treatment_session_procedure_teeth executed
             where executed.clinic_id=pr.clinic_id and executed.procedure_id=pr.id
               and executed.tooth_number=(planned.tooth #>> '{}')::integer
               and executed.execution_status='completed'
          )
       )
  ) then
    raise exception 'COMPLETED_PROCEDURE_HAS_INCOMPLETE_TOOTH';
  end if;

  perform public.assert_patient_treatment_session_execution_unique(
    p_clinic_id,p_session_id,session_row.corrects_session_id
  );

  if session_row.corrects_session_id is not null then
    update public.patient_treatment_sessions
       set status='superseded',updated_at=now()
     where clinic_id=p_clinic_id and patient_id=p_patient_id
       and id=session_row.corrects_session_id and status='finalized';
    if not found then raise exception 'CORRECTION_TARGET_NOT_FINALIZED'; end if;
    insert into public.patient_treatment_session_events(
      clinic_id,patient_id,session_id,event_type,actor_user_id,reason,metadata
    ) values (
      p_clinic_id,p_patient_id,session_row.corrects_session_id,'superseded',
      p_actor_user_id,session_row.correction_reason,
      jsonb_build_object('replacement_session_id',p_session_id)
    );
    insert into public.patient_treatment_session_events(
      clinic_id,patient_id,session_id,event_type,actor_user_id,reason,metadata
    ) values (
      p_clinic_id,p_patient_id,p_session_id,'corrected',p_actor_user_id,
      session_row.correction_reason,
      jsonb_build_object('corrects_session_id',session_row.corrects_session_id)
    );
  else
    insert into public.patient_treatment_session_events(
      clinic_id,patient_id,session_id,event_type,actor_user_id
    ) values (p_clinic_id,p_patient_id,p_session_id,'finalized',p_actor_user_id);
  end if;

  update public.patient_treatment_sessions
     set status='finalized',finalized_by=p_actor_user_id,finalized_at=now(),updated_at=now()
   where clinic_id=p_clinic_id and patient_id=p_patient_id
     and id=p_session_id and status='draft';
  return true;
end;
$$;

