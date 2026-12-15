-- Per-clinic subscription entitlement overrides, managed only by platform admins.
begin;

create table if not exists public.clinic_entitlement_overrides (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  entitlement_key text not null,
  override_type text not null check (override_type in ('enabled', 'disabled', 'limit_value')),
  value jsonb not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint clinic_entitlement_overrides_clinic_key_unique unique (clinic_id, entitlement_key),
  constraint clinic_entitlement_overrides_value_valid check (
    (override_type = 'enabled' and value = 'true'::jsonb)
    or (override_type = 'disabled' and value = 'false'::jsonb)
    or (
      override_type = 'limit_value'
      and (
        value = 'null'::jsonb
        or (
          jsonb_typeof(value) = 'number'
          and value::text ~ '^(0|[1-9][0-9]*)$'
        )
      )
    )
  )
);

create index if not exists idx_clinic_entitlement_overrides_clinic
  on public.clinic_entitlement_overrides (clinic_id);

alter table public.clinic_entitlement_overrides enable row level security;
revoke all on public.clinic_entitlement_overrides from public, anon, authenticated;
grant all on public.clinic_entitlement_overrides to service_role;

create or replace function public.admin_set_clinic_entitlement_override(
  p_actor_user_id uuid,
  p_clinic_id uuid,
  p_entitlement_key text,
  p_override_type text,
  p_value jsonb,
  p_reason text,
  p_expires_at timestamptz
) returns public.clinic_entitlement_overrides
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.clinic_entitlement_overrides%rowtype;
  v_new public.clinic_entitlement_overrides%rowtype;
  v_had_old boolean;
begin
  if not exists (
    select 1
      from public.platform_admins
     where user_id = p_actor_user_id
       and role in ('owner', 'admin')
  ) then
    raise exception 'Unauthorized';
  end if;

  if p_entitlement_key is null or length(btrim(p_entitlement_key)) = 0 then
    raise exception 'INVALID_ENTITLEMENT_KEY';
  end if;
  if length(btrim(coalesce(p_reason, ''))) not between 1 and 500 then
    raise exception 'INVALID_REASON';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'INVALID_EXPIRATION';
  end if;

  select *
    into v_old
    from public.clinic_entitlement_overrides
   where clinic_id = p_clinic_id
     and entitlement_key = p_entitlement_key
   for update;
  v_had_old := found;

  insert into public.clinic_entitlement_overrides
    (clinic_id, entitlement_key, override_type, value, reason, expires_at, created_by)
  values
    (p_clinic_id, p_entitlement_key, p_override_type, p_value, btrim(p_reason), p_expires_at, p_actor_user_id)
  on conflict (clinic_id, entitlement_key) do update
    set override_type = excluded.override_type,
        value = excluded.value,
        reason = excluded.reason,
        expires_at = excluded.expires_at,
        created_by = excluded.created_by,
        updated_at = now()
  returning * into v_new;

  insert into public.audit_logs
    (clinic_id, actor_user_id, action, resource_type, resource_id, metadata)
  values
    (
      p_clinic_id,
      p_actor_user_id,
      'subscription_entitlement.override_set',
      'subscription_entitlement',
      p_entitlement_key,
      jsonb_build_object(
        'before', case when v_had_old then to_jsonb(v_old) else null end,
        'after', to_jsonb(v_new)
      )
    );

  return v_new;
end;
$$;

create or replace function public.admin_delete_clinic_entitlement_override(
  p_actor_user_id uuid,
  p_clinic_id uuid,
  p_entitlement_key text
) returns public.clinic_entitlement_overrides
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old public.clinic_entitlement_overrides%rowtype;
begin
  if not exists (
    select 1
      from public.platform_admins
     where user_id = p_actor_user_id
       and role in ('owner', 'admin')
  ) then
    raise exception 'Unauthorized';
  end if;

  delete from public.clinic_entitlement_overrides
   where clinic_id = p_clinic_id
     and entitlement_key = p_entitlement_key
  returning * into v_old;
  if not found then
    raise exception 'OVERRIDE_NOT_FOUND';
  end if;

  insert into public.audit_logs
    (clinic_id, actor_user_id, action, resource_type, resource_id, metadata)
  values
    (
      p_clinic_id,
      p_actor_user_id,
      'subscription_entitlement.override_removed',
      'subscription_entitlement',
      p_entitlement_key,
      jsonb_build_object('before', to_jsonb(v_old), 'after', null)
    );

  return v_old;
end;
$$;

revoke all on function public.admin_set_clinic_entitlement_override(uuid, uuid, text, text, jsonb, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.admin_delete_clinic_entitlement_override(uuid, uuid, text)
  from public, anon, authenticated;
grant execute on function public.admin_set_clinic_entitlement_override(uuid, uuid, text, text, jsonb, text, timestamptz)
  to service_role;
grant execute on function public.admin_delete_clinic_entitlement_override(uuid, uuid, text)
  to service_role;

commit;
