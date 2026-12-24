create table if not exists public.ga4_purchase_outbox (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('stripe', 'lahza')),
  transaction_id text not null,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  plan_id text not null,
  value numeric(14, 4) not null check (value > 0),
  currency char(3) not null,
  client_id text,
  acquisition_source text,
  solution_slug text,
  created_at timestamptz not null default now(),
  status text not null default 'pending',
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  lease_token uuid,
  lease_expires_at timestamptz,
  last_error text,
  sent_at timestamptz,
  constraint ga4_purchase_outbox_provider_transaction_id_key unique (provider, transaction_id)
);

create table if not exists public.ga4_purchase_context (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('stripe', 'lahza')),
  transaction_id text not null,
  client_id text not null,
  created_at timestamptz not null default now(),
  constraint ga4_purchase_context_provider_transaction_id_key unique (provider, transaction_id)
);

alter table public.ga4_purchase_outbox
  add column if not exists client_id text,
  add column if not exists status text not null default 'pending',
  add column if not exists attempt_count integer not null default 0,
  add column if not exists next_attempt_at timestamptz not null default now(),
  add column if not exists last_attempt_at timestamptz,
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz,
  add column if not exists last_error text,
  add column if not exists sent_at timestamptz;

alter table public.ga4_purchase_outbox
  drop constraint if exists ga4_purchase_outbox_status_check,
  add constraint ga4_purchase_outbox_status_check
    check (status in ('pending', 'sending', 'sent', 'blocked', 'failed'));

alter table public.ga4_purchase_outbox
  drop constraint if exists ga4_purchase_outbox_transaction_id_key,
  drop constraint if exists ga4_purchase_outbox_provider_transaction_id_key,
  add constraint ga4_purchase_outbox_provider_transaction_id_key unique (provider, transaction_id);

alter table public.ga4_purchase_context
  drop constraint if exists ga4_purchase_context_transaction_id_key,
  drop constraint if exists ga4_purchase_context_provider_transaction_id_key,
  add constraint ga4_purchase_context_provider_transaction_id_key unique (provider, transaction_id);

update public.ga4_purchase_outbox
set status = 'failed',
    last_error = coalesce(last_error, 'GA4_MAX_ATTEMPTS_EXCEEDED'),
    lease_token = null,
    lease_expires_at = null
where status in ('pending', 'sending')
  and sent_at is null
  and attempt_count >= 8
  and (status = 'pending' or lease_expires_at is null or lease_expires_at <= now());

create index if not exists idx_ga4_purchase_outbox_pending
  on public.ga4_purchase_outbox (next_attempt_at, created_at)
  where status in ('pending', 'sending') and sent_at is null;

alter table public.ga4_purchase_outbox enable row level security;
alter table public.ga4_purchase_context enable row level security;
grant all on public.ga4_purchase_outbox to service_role;
grant all on public.ga4_purchase_context to service_role;

drop function if exists public.claim_ga4_purchase_outbox(text, integer);
create or replace function public.claim_ga4_purchase_outbox(
  p_provider text default null,
  p_transaction_id text default null,
  p_limit integer default 1
)
returns setof public.ga4_purchase_outbox
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  update public.ga4_purchase_outbox
  set status = 'failed',
      last_error = coalesce(last_error, 'GA4_MAX_ATTEMPTS_EXCEEDED'),
      lease_token = null,
      lease_expires_at = null
  where status in ('pending', 'sending')
    and sent_at is null
    and attempt_count >= 8
    and (status = 'pending' or lease_expires_at is null or lease_expires_at <= now());

  return query
  with candidates as (
    select id
    from public.ga4_purchase_outbox
    where (p_provider is null or provider = p_provider)
      and (p_transaction_id is null or transaction_id = p_transaction_id)
      and status in ('pending', 'sending')
      and sent_at is null
      and attempt_count < 8
      and next_attempt_at <= now()
      and (lease_expires_at is null or lease_expires_at <= now())
    order by created_at
    limit greatest(1, least(coalesce(p_limit, 1), 100))
    for update skip locked
  ),
  claimed as (
    update public.ga4_purchase_outbox as purchase
    set status = 'sending',
        attempt_count = purchase.attempt_count + 1,
        last_attempt_at = now(),
        lease_token = gen_random_uuid(),
        lease_expires_at = now() + interval '5 minutes'
    from candidates
    where purchase.id = candidates.id
    returning purchase.*
  )
  select * from claimed;
end;
$$;

revoke all on function public.claim_ga4_purchase_outbox(text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_ga4_purchase_outbox(text, text, integer) to service_role;
