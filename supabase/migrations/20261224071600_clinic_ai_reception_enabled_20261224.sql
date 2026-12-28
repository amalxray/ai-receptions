alter table public.clinic_ai_settings
  add column if not exists ai_reception_enabled boolean not null default true;;
