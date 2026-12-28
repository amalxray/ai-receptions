-- Growth Intelligence / Search Intent Acquisition Engine
-- Additive, platform-admin-only, no tenant data exposure.

create table if not exists public.growth_search_opportunities (
  id uuid primary key default gen_random_uuid(),
  country text not null,
  language text not null check (language in ('ar', 'en', 'mixed')),
  audience_type text not null check (audience_type in ('clinic_owner', 'doctor', 'facility_manager', 'patient', 'other')),
  query text not null,
  intent text not null,
  purchase_intent_score integer not null default 0 check (purchase_intent_score between 0 and 100),
  platform text not null check (platform in ('google', 'bing', 'chatgpt', 'gemini', 'google_maps', 'manual')),
  source_url text,
  competitors jsonb not null default '[]'::jsonb,
  dentairec_page text,
  visibility_gap text,
  conversion_action text,
  confidence text not null default 'medium' check (confidence in ('low', 'medium', 'high')),
  evidence_status text not null default 'needs_verification' check (evidence_status in ('verified', 'partial', 'theoretical', 'needs_verification')),
  evidence_summary text,
  discovered_at timestamptz not null default now(),
  last_verified_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_growth_search_opportunity
  on public.growth_search_opportunities(country, language, query, platform);

create table if not exists public.growth_visibility_checks (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid references public.growth_search_opportunities(id) on delete cascade,
  platform text not null check (platform in ('google', 'bing', 'chatgpt', 'gemini', 'google_maps')),
  query text not null,
  dentairec_visible boolean,
  measured_result text,
  source_url text,
  competitors jsonb not null default '[]'::jsonb,
  confidence text not null default 'medium' check (confidence in ('low', 'medium', 'high')),
  checked_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.growth_acquisition_runs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  scope text not null,
  status text not null default 'pending' check (status in ('pending', 'running', 'completed', 'partial', 'failed')),
  source text not null,
  markets jsonb not null default '[]'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  summary jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table if not exists public.growth_acquisition_events (
  id uuid primary key default gen_random_uuid(),
  source_key text,
  opportunity_id uuid references public.growth_search_opportunities(id) on delete set null,
  prospect_id uuid references public.prospects(id) on delete set null,
  event_type text not null check (event_type in ('commercial_visit', 'lead_request', 'registration_started', 'registration_completed', 'trial_started', 'trial_ended', 'paid_subscription')),
  country text,
  source text,
  utm_source text,
  utm_campaign text,
  utm_content text,
  session_id text,
  event_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create unique index if not exists uq_growth_acquisition_event_source_key
  on public.growth_acquisition_events(source_key)
  where source_key is not null;

create index if not exists idx_growth_search_country on public.growth_search_opportunities(country);
create index if not exists idx_growth_search_intent on public.growth_search_opportunities(purchase_intent_score desc);
create index if not exists idx_growth_visibility_opportunity on public.growth_visibility_checks(opportunity_id);
create index if not exists idx_growth_events_type on public.growth_acquisition_events(event_type);
create index if not exists idx_growth_events_at on public.growth_acquisition_events(event_at desc);

alter table public.growth_search_opportunities enable row level security;
alter table public.growth_visibility_checks enable row level security;
alter table public.growth_acquisition_runs enable row level security;
alter table public.growth_acquisition_events enable row level security;

revoke all on public.growth_search_opportunities from public, anon, authenticated;
revoke all on public.growth_visibility_checks from public, anon, authenticated;
revoke all on public.growth_acquisition_runs from public, anon, authenticated;
revoke all on public.growth_acquisition_events from public, anon, authenticated;

grant all on public.growth_search_opportunities to service_role;
grant all on public.growth_visibility_checks to service_role;
grant all on public.growth_acquisition_runs to service_role;
grant all on public.growth_acquisition_events to service_role;;
