begin;

alter table public.notifications
  add column if not exists source_review_id uuid
  references public.clinic_reviews(id) on delete set null;

create unique index if not exists notifications_inapp_source_review_uidx
  on public.notifications (source_review_id)
  where channel = 'inapp' and source_review_id is not null;

create table if not exists public.review_notification_outbox (
  review_id uuid primary key references public.clinic_reviews(id) on delete cascade,
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  delivered_at timestamptz
);

alter table public.review_notification_outbox
  add column if not exists lease_token uuid,
  add column if not exists lease_expires_at timestamptz;

create index if not exists review_notification_outbox_pending_idx
  on public.review_notification_outbox (next_attempt_at, lease_expires_at, created_at)
  where delivered_at is null;

alter table public.review_notification_outbox enable row level security;
revoke all on table public.review_notification_outbox from public, anon, authenticated;
grant all on table public.review_notification_outbox to service_role;

create or replace function public.claim_review_notification_outbox(
  p_review_id uuid default null,
  p_limit integer default 25
)
returns table(review_id uuid, lease_token uuid)
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  return query
  with candidates as (
    select outbox.review_id
    from public.review_notification_outbox as outbox
    where outbox.delivered_at is null
      and outbox.next_attempt_at <= now()
      and (outbox.lease_expires_at is null or outbox.lease_expires_at <= now())
      and (p_review_id is null or outbox.review_id = p_review_id)
    order by outbox.created_at
    limit greatest(1, least(coalesce(p_limit, 25), 100))
    for update skip locked
  ), claimed as (
    update public.review_notification_outbox as outbox
    set lease_token = gen_random_uuid(),
        lease_expires_at = now() + interval '5 minutes',
        updated_at = now()
    from candidates
    where outbox.review_id = candidates.review_id
    returning outbox.review_id, outbox.lease_token
  )
  select claimed.review_id, claimed.lease_token from claimed;
end;
$$;

revoke all on function public.claim_review_notification_outbox(uuid, integer) from public, anon, authenticated;
grant execute on function public.claim_review_notification_outbox(uuid, integer) to service_role;

create or replace function public.enqueue_review_notification_outbox()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Keep review persistence and its durable retry record in one transaction.
  insert into public.review_notification_outbox (review_id)
  values (new.id)
  on conflict (review_id) do nothing;
  return new;
end;
$$;

revoke all on function public.enqueue_review_notification_outbox() from public, anon, authenticated;
grant execute on function public.enqueue_review_notification_outbox() to service_role;

drop trigger if exists clinic_reviews_enqueue_notification on public.clinic_reviews;
create trigger clinic_reviews_enqueue_notification
after insert on public.clinic_reviews
for each row execute function public.enqueue_review_notification_outbox();

commit;