-- Phase 1: versioned, consent-audited treatment plans.
-- Additive only. This file is intentionally NOT applied by the implementation agent.

create unique index if not exists medical_files_clinic_id_id_key
  on public.medical_files (clinic_id, id);
create unique index if not exists medical_files_clinic_patient_id_key
  on public.medical_files (clinic_id, patient_id, id);

create table if not exists public.patient_treatment_plans (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null,
  title text not null check (length(btrim(title)) between 1 and 200),
  lifecycle_status text not null default 'active'
    check (lifecycle_status in ('active', 'cancelled')),
  current_approved_version_id uuid,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (clinic_id, id),
  unique (clinic_id, patient_id, id),
  foreign key (clinic_id, patient_id)
    references public.patients(clinic_id, id) on delete cascade
);

create index if not exists idx_patient_treatment_plans_patient
  on public.patient_treatment_plans (clinic_id, patient_id, created_at desc);

create table if not exists public.patient_treatment_plan_versions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  plan_id uuid not null,
  version_number integer not null check (version_number > 0),
  status text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'approved', 'declined', 'superseded')),
  title text not null check (length(btrim(title)) between 1 and 200),
  change_summary text not null default '',
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount_amount numeric(12,2) not null default 0 check (discount_amount >= 0),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  total numeric(12,2) not null check (total >= 0),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz,
  unique (clinic_id, id),
  unique (clinic_id, plan_id, id),
  unique (clinic_id, plan_id, version_number),
  foreign key (clinic_id, plan_id)
    references public.patient_treatment_plans(clinic_id, id) on delete cascade,
  check (total = subtotal - discount_amount + tax_amount),
  check (discount_amount <= subtotal)
);

alter table public.patient_treatment_plans
  drop constraint if exists patient_treatment_plans_current_version_key;
alter table public.patient_treatment_plans
  add constraint patient_treatment_plans_current_version_key
  unique (clinic_id, id, current_approved_version_id);

alter table public.patient_treatment_plans
  drop constraint if exists patient_treatment_plans_current_version_fkey;
alter table public.patient_treatment_plans
  add constraint patient_treatment_plans_current_version_fkey
  foreign key (clinic_id, id, current_approved_version_id)
  references public.patient_treatment_plan_versions(clinic_id, plan_id, id)
  deferrable initially deferred;

create index if not exists idx_patient_treatment_plan_versions_plan
  on public.patient_treatment_plan_versions (clinic_id, plan_id, version_number desc);

create or replace function public.is_valid_fdi_tooth_assignment(value jsonb)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog
as $$
declare
  scope_value text;
  teeth_value jsonb;
  tooth_value jsonb;
  tooth_number integer;
  quadrant integer;
  position integer;
  seen integer[] := '{}';
begin
  if jsonb_typeof(value) <> 'object' or value->>'system' <> 'FDI' then
    return false;
  end if;

  scope_value := value->>'scope';
  teeth_value := value->'tooth_numbers';
  if jsonb_typeof(teeth_value) <> 'array' then return false; end if;

  if scope_value = 'full_mouth' then
    return jsonb_array_length(teeth_value) = 0;
  end if;
  if scope_value <> 'teeth' or jsonb_array_length(teeth_value) = 0 then return false; end if;

  for tooth_value in select jsonb_array_elements(teeth_value) loop
    if jsonb_typeof(tooth_value) <> 'number' then return false; end if;
    tooth_number := (tooth_value #>> '{}')::integer;
    quadrant := tooth_number / 10;
    position := tooth_number % 10;
    if not (
      (quadrant between 1 and 4 and position between 1 and 8)
      or (quadrant between 5 and 8 and position between 1 and 5)
    ) then return false; end if;
    if tooth_number = any(seen) then return false; end if;
    seen := array_append(seen, tooth_number);
  end loop;
  return true;
exception when others then
  return false;
end;
$$;

create table if not exists public.patient_treatment_plan_items (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  plan_id uuid not null,
  version_id uuid not null,
  item_key uuid not null,
  service_id uuid,
  service_name_snapshot text not null check (length(btrim(service_name_snapshot)) between 1 and 200),
  description text not null default '',
  diagnosis text not null default '',
  clinical_note text not null default '',
  treatment_type text,
  stage_number integer not null default 1 check (stage_number between 1 and 50),
  sort_order integer not null default 0,
  quantity numeric(12,2) not null default 1 check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  line_subtotal numeric(12,2) not null check (line_subtotal >= 0),
  pricing_source text not null check (pricing_source in ('clinic_service', 'manual_estimate')),
  tooth_assignment jsonb not null check (public.is_valid_fdi_tooth_assignment(tooth_assignment)),
  status text not null default 'required'
    check (status in ('required', 'in_progress', 'completed', 'deferred', 'cancelled')),
  created_at timestamptz not null default now(),
  unique (clinic_id, id),
  unique (clinic_id, version_id, item_key),
  foreign key (clinic_id, plan_id, version_id)
    references public.patient_treatment_plan_versions(clinic_id, plan_id, id) on delete cascade,
  foreign key (clinic_id, service_id)
    references public.clinic_services(clinic_id, id) on delete restrict,
  check (line_subtotal = round(quantity * unit_price, 2))
);

alter table public.patient_treatment_plan_items
  add column if not exists diagnosis text not null default '',
  add column if not exists clinical_note text not null default '';

create index if not exists idx_patient_treatment_plan_items_version
  on public.patient_treatment_plan_items (clinic_id, plan_id, version_id, stage_number, sort_order);

create table if not exists public.patient_treatment_plan_approvals (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null,
  patient_id uuid not null,
  plan_id uuid not null,
  version_id uuid not null,
  decision text not null check (decision in ('approved', 'declined')),
  patient_name_snapshot text not null check (length(btrim(patient_name_snapshot)) between 1 and 200),
  consent_method text not null
    check (consent_method in ('electronic_signature', 'signed_document', 'verbal_recorded')),
  consent_document_file_id uuid,
  signature_file_id uuid,
  accepted_currency text not null check (accepted_currency ~ '^[A-Z]{3}$'),
  accepted_total numeric(12,2) not null check (accepted_total >= 0),
  note text not null default '',
  recorded_by uuid not null,
  recorded_at timestamptz not null default now(),
  unique (clinic_id, version_id),
  foreign key (clinic_id, patient_id, plan_id)
    references public.patient_treatment_plans(clinic_id, patient_id, id) on delete cascade,
  foreign key (clinic_id, plan_id, version_id)
    references public.patient_treatment_plan_versions(clinic_id, plan_id, id) on delete cascade,
  foreign key (clinic_id, patient_id, consent_document_file_id)
    references public.medical_files(clinic_id, patient_id, id) on delete restrict,
  foreign key (clinic_id, patient_id, signature_file_id)
    references public.medical_files(clinic_id, patient_id, id) on delete restrict
);

create index if not exists idx_patient_treatment_plan_approvals_patient
  on public.patient_treatment_plan_approvals (clinic_id, patient_id, recorded_at desc);

-- A draft is editable; all other version contents are immutable.
create or replace function public.guard_patient_treatment_plan_item_mutation()
returns trigger language plpgsql as $$
declare
  target_clinic_id uuid;
  target_version_id uuid;
  target_status text;
begin
  target_clinic_id := case when tg_op = 'DELETE' then old.clinic_id else new.clinic_id end;
  target_version_id := case when tg_op = 'DELETE' then old.version_id else new.version_id end;
  select status into target_status
    from public.patient_treatment_plan_versions
    where clinic_id = target_clinic_id and id = target_version_id;
  if target_status is distinct from 'draft' then
    raise exception 'TREATMENT_PLAN_VERSION_IMMUTABLE';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists patient_treatment_plan_items_draft_only on public.patient_treatment_plan_items;
create trigger patient_treatment_plan_items_draft_only
  before insert or update or delete on public.patient_treatment_plan_items
  for each row execute function public.guard_patient_treatment_plan_item_mutation();

create or replace function public.guard_patient_treatment_plan_version_update()
returns trigger language plpgsql as $$
begin
  if old.status = 'draft' then
    if new.status not in ('draft', 'pending_approval') then
      raise exception 'INVALID_TREATMENT_PLAN_VERSION_TRANSITION';
    end if;
    return new;
  end if;
  if old.status = 'pending_approval' then
    if new.status not in ('pending_approval', 'approved', 'declined') then
      raise exception 'INVALID_TREATMENT_PLAN_VERSION_TRANSITION';
    end if;
    if new.title is distinct from old.title
       or new.change_summary is distinct from old.change_summary
       or new.currency is distinct from old.currency
       or new.subtotal is distinct from old.subtotal
       or new.discount_amount is distinct from old.discount_amount
       or new.tax_amount is distinct from old.tax_amount
       or new.total is distinct from old.total then
      raise exception 'TREATMENT_PLAN_VERSION_IMMUTABLE';
    end if;
    return new;
  end if;
  if old.status = 'approved' and new.status = 'superseded'
     and new.title is not distinct from old.title
     and new.change_summary is not distinct from old.change_summary
     and new.currency is not distinct from old.currency
     and new.subtotal is not distinct from old.subtotal
     and new.discount_amount is not distinct from old.discount_amount
     and new.tax_amount is not distinct from old.tax_amount
     and new.total is not distinct from old.total then
    return new;
  end if;
  raise exception 'TREATMENT_PLAN_VERSION_IMMUTABLE';
end;
$$;

drop trigger if exists patient_treatment_plan_versions_guard on public.patient_treatment_plan_versions;
create trigger patient_treatment_plan_versions_guard
  before update on public.patient_treatment_plan_versions
  for each row execute function public.guard_patient_treatment_plan_version_update();

create or replace function public.save_patient_treatment_plan_draft(
  p_mode text,
  p_clinic_id uuid,
  p_patient_id uuid,
  p_actor_user_id uuid,
  p_plan_id uuid,
  p_version_id uuid,
  p_title text,
  p_change_summary text,
  p_currency text,
  p_subtotal numeric,
  p_discount_amount numeric,
  p_tax_amount numeric,
  p_total numeric,
  p_items jsonb
)
returns table(plan_id uuid, version_id uuid, version_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  selected_plan_id uuid;
  selected_version_id uuid;
  next_version_number integer;
  latest_status text;
  item_row record;
  item_order integer := 0;
begin
  if p_mode not in ('create', 'update', 'revise') then raise exception 'INVALID_PLAN_DRAFT_MODE'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'PLAN_ITEMS_REQUIRED';
  end if;
  if p_currency !~ '^[A-Z]{3}$' then raise exception 'INVALID_PLAN_CURRENCY'; end if;
  if p_discount_amount < 0 or p_tax_amount < 0 or p_subtotal < 0
     or p_total <> p_subtotal - p_discount_amount + p_tax_amount
     or p_discount_amount > p_subtotal then
    raise exception 'INVALID_PLAN_TOTALS';
  end if;

  if p_mode = 'create' then
    if p_plan_id is not null or p_version_id is not null then raise exception 'INVALID_PLAN_DRAFT_MODE'; end if;
    insert into public.patient_treatment_plans(clinic_id, patient_id, title, created_by)
      values (p_clinic_id, p_patient_id, btrim(p_title), p_actor_user_id)
      returning id into selected_plan_id;
    next_version_number := 1;
    insert into public.patient_treatment_plan_versions(
      clinic_id, plan_id, version_number, title, change_summary, currency,
      subtotal, discount_amount, tax_amount, total, created_by
    ) values (
      p_clinic_id, selected_plan_id, next_version_number, btrim(p_title), coalesce(p_change_summary, ''), p_currency,
      p_subtotal, p_discount_amount, p_tax_amount, p_total, p_actor_user_id
    ) returning id into selected_version_id;
  elsif p_mode = 'update' then
    if p_plan_id is null or p_version_id is null then raise exception 'PLAN_DRAFT_NOT_FOUND'; end if;
    perform 1 from public.patient_treatment_plans
      where clinic_id = p_clinic_id and patient_id = p_patient_id and id = p_plan_id for update;
    if not found then raise exception 'PLAN_NOT_FOUND'; end if;
    select v.id, v.version_number into selected_version_id, next_version_number
      from public.patient_treatment_plan_versions v
      where v.clinic_id = p_clinic_id and v.plan_id = p_plan_id and v.id = p_version_id and v.status = 'draft'
      for update;
    if not found then raise exception 'PLAN_DRAFT_NOT_FOUND'; end if;
    update public.patient_treatment_plan_versions set
      title = btrim(p_title), change_summary = coalesce(p_change_summary, ''), currency = p_currency,
      subtotal = p_subtotal, discount_amount = p_discount_amount, tax_amount = p_tax_amount,
      total = p_total
      where clinic_id = p_clinic_id and id = selected_version_id;
    delete from public.patient_treatment_plan_items item
      where item.clinic_id = p_clinic_id and item.version_id = selected_version_id;
    selected_plan_id := p_plan_id;
  else
    if p_plan_id is null or p_version_id is not null then raise exception 'PLAN_NOT_FOUND'; end if;
    perform 1 from public.patient_treatment_plans
      where clinic_id = p_clinic_id and patient_id = p_patient_id and id = p_plan_id for update;
    if not found then raise exception 'PLAN_NOT_FOUND'; end if;
    select v.version_number, v.status into next_version_number, latest_status
      from public.patient_treatment_plan_versions v
      where v.clinic_id = p_clinic_id and v.plan_id = p_plan_id
      order by v.version_number desc limit 1 for update;
    if latest_status = 'draft' or latest_status = 'pending_approval' then raise exception 'PLAN_VERSION_ALREADY_OPEN'; end if;
    next_version_number := coalesce(next_version_number, 0) + 1;
    insert into public.patient_treatment_plan_versions(
      clinic_id, plan_id, version_number, title, change_summary, currency,
      subtotal, discount_amount, tax_amount, total, created_by
    ) values (
      p_clinic_id, p_plan_id, next_version_number, btrim(p_title), coalesce(p_change_summary, ''), p_currency,
      p_subtotal, p_discount_amount, p_tax_amount, p_total, p_actor_user_id
    ) returning id into selected_version_id;
    selected_plan_id := p_plan_id;
  end if;

  for item_row in select * from jsonb_to_recordset(p_items) as x(
    item_key uuid, service_id uuid, service_name_snapshot text, description text, diagnosis text, clinical_note text,
    treatment_type text, stage_number integer, quantity numeric, unit_price numeric,
    line_subtotal numeric, pricing_source text, tooth_assignment jsonb
  ) loop
    item_order := item_order + 1;
    insert into public.patient_treatment_plan_items(
      clinic_id, plan_id, version_id, item_key, service_id, service_name_snapshot,
      description, diagnosis, clinical_note, treatment_type, stage_number, sort_order, quantity, unit_price,
      line_subtotal, pricing_source, tooth_assignment, status
    ) values (
      p_clinic_id, selected_plan_id, selected_version_id, coalesce(item_row.item_key, gen_random_uuid()),
      item_row.service_id, btrim(item_row.service_name_snapshot), coalesce(item_row.description, ''),
      coalesce(item_row.diagnosis, ''), coalesce(item_row.clinical_note, ''), item_row.treatment_type,
      coalesce(item_row.stage_number, 1), item_order, item_row.quantity,
      item_row.unit_price, item_row.line_subtotal, item_row.pricing_source, item_row.tooth_assignment, 'required'
    );
  end loop;

  update public.patient_treatment_plans set title = btrim(p_title), updated_at = now()
    where clinic_id = p_clinic_id and id = selected_plan_id;
  return query select selected_plan_id, selected_version_id, next_version_number;
end;
$$;

create or replace function public.submit_patient_treatment_plan_version(
  p_clinic_id uuid, p_patient_id uuid, p_plan_id uuid, p_version_id uuid
)
returns boolean language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare updated_count integer;
begin
  update public.patient_treatment_plan_versions v
    set status = 'pending_approval', submitted_at = now()
    from public.patient_treatment_plans p
    where v.clinic_id = p_clinic_id and v.plan_id = p_plan_id and v.id = p_version_id
      and v.status = 'draft' and p.clinic_id = p_clinic_id and p.id = p_plan_id and p.patient_id = p_patient_id;
  get diagnostics updated_count = row_count;
  return updated_count = 1;
end;
$$;

create or replace function public.decide_patient_treatment_plan_version(
  p_clinic_id uuid, p_patient_id uuid, p_plan_id uuid, p_version_id uuid,
  p_actor_user_id uuid, p_decision text, p_patient_name text, p_consent_method text,
  p_consent_document_file_id uuid, p_signature_file_id uuid, p_note text
)
returns uuid language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  version_row public.patient_treatment_plan_versions%rowtype;
  approval_id uuid;
begin
  if p_decision not in ('approved', 'declined') then raise exception 'INVALID_PLAN_DECISION'; end if;
  select v.* into version_row
    from public.patient_treatment_plan_versions v
    join public.patient_treatment_plans p on p.clinic_id = v.clinic_id and p.id = v.plan_id
    where v.clinic_id = p_clinic_id and p.patient_id = p_patient_id and v.plan_id = p_plan_id and v.id = p_version_id
    for update of v;
  if not found then raise exception 'PLAN_VERSION_NOT_FOUND'; end if;
  if version_row.status <> 'pending_approval' then raise exception 'PLAN_VERSION_NOT_PENDING'; end if;

  insert into public.patient_treatment_plan_approvals(
    clinic_id, patient_id, plan_id, version_id, decision, patient_name_snapshot,
    consent_method, consent_document_file_id, signature_file_id, accepted_currency,
    accepted_total, note, recorded_by
  ) values (
    p_clinic_id, p_patient_id, p_plan_id, p_version_id, p_decision, btrim(p_patient_name),
    p_consent_method, p_consent_document_file_id, p_signature_file_id, version_row.currency,
    version_row.total, coalesce(p_note, ''), p_actor_user_id
  ) returning id into approval_id;

  update public.patient_treatment_plan_versions set status = p_decision, decided_at = now()
    where clinic_id = p_clinic_id and id = p_version_id;
  if p_decision = 'approved' then
    update public.patient_treatment_plan_versions set status = 'superseded'
      where clinic_id = p_clinic_id and plan_id = p_plan_id and status = 'approved' and id <> p_version_id;
    update public.patient_treatment_plans set
      title = version_row.title,
      current_approved_version_id = p_version_id,
      updated_at = now()
      where clinic_id = p_clinic_id and id = p_plan_id and patient_id = p_patient_id;
  end if;
  return approval_id;
end;
$$;

alter table public.patient_treatment_plans enable row level security;
alter table public.patient_treatment_plan_versions enable row level security;
alter table public.patient_treatment_plan_items enable row level security;
alter table public.patient_treatment_plan_approvals enable row level security;

revoke all on public.patient_treatment_plans from public, anon, authenticated;
revoke all on public.patient_treatment_plan_versions from public, anon, authenticated;
revoke all on public.patient_treatment_plan_items from public, anon, authenticated;
revoke all on public.patient_treatment_plan_approvals from public, anon, authenticated;
grant select, insert, update, delete on public.patient_treatment_plans to service_role;
grant select, insert, update, delete on public.patient_treatment_plan_versions to service_role;
grant select, insert, update, delete on public.patient_treatment_plan_items to service_role;
grant select, insert on public.patient_treatment_plan_approvals to service_role;

revoke all on function public.save_patient_treatment_plan_draft(text, uuid, uuid, uuid, uuid, uuid, text, text, text, numeric, numeric, numeric, numeric, jsonb) from public, anon, authenticated;
revoke all on function public.submit_patient_treatment_plan_version(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.decide_patient_treatment_plan_version(uuid, uuid, uuid, uuid, uuid, text, text, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.save_patient_treatment_plan_draft(text, uuid, uuid, uuid, uuid, uuid, text, text, text, numeric, numeric, numeric, numeric, jsonb) to service_role;
grant execute on function public.submit_patient_treatment_plan_version(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.decide_patient_treatment_plan_version(uuid, uuid, uuid, uuid, uuid, text, text, text, uuid, uuid, text) to service_role;

