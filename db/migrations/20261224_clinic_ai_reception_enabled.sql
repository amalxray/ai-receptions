-- Per-clinic patient AI reception switch. Existing clinics remain enabled to
-- preserve the behavior they had before the switch was introduced.
alter table public.clinic_ai_settings
  add column if not exists ai_reception_enabled boolean not null default true;
