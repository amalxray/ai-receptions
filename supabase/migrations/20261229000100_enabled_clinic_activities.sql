-- Add an explicit multi-activity capability list while preserving the legacy
-- primary activity_type field and inserts/updates that only use that field.
alter table public.clinics
  add column if not exists enabled_activities public.activity_type[];

update public.clinics
set enabled_activities = array[activity_type]::public.activity_type[]
where enabled_activities is null;

create or replace function public.sync_clinic_enabled_activities()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' and new.enabled_activities is null then
    new.enabled_activities := array[new.activity_type]::public.activity_type[];
  elsif tg_op = 'UPDATE' and new.enabled_activities is null then
    raise exception 'ENABLED_ACTIVITIES_REQUIRED';
  elsif tg_op = 'UPDATE'
    and new.activity_type is distinct from old.activity_type
    and not (new.activity_type = any(new.enabled_activities)) then
    -- Legacy callers explicitly changed the primary activity. Preserve any
    -- already enabled modules and ensure the new primary is included.
    new.enabled_activities := array_append(new.enabled_activities, new.activity_type);
  end if;
  if cardinality(new.enabled_activities) <> (
    select count(distinct activity)::integer
    from unnest(new.enabled_activities) as items(activity)
  ) then
    raise exception 'ENABLED_ACTIVITIES_MUST_BE_UNIQUE';
  end if;
  return new;
end;
$$;

drop trigger if exists clinics_sync_enabled_activities on public.clinics;
create trigger clinics_sync_enabled_activities
before insert or update of activity_type, enabled_activities on public.clinics
for each row execute function public.sync_clinic_enabled_activities();

alter table public.clinics
  alter column enabled_activities set not null;

alter table public.clinics
  add constraint clinics_enabled_activities_check
  check (
    cardinality(enabled_activities) > 0
    and activity_type = any(enabled_activities)
  );
