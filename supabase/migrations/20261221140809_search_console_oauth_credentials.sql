create table if not exists public.search_console_oauth_credentials (
  id smallint primary key default 1 check (id = 1),
  encrypted_credentials jsonb not null,
  connected_email text,
  connected_at timestamptz not null,
  updated_at timestamptz not null default now()
);

alter table public.search_console_oauth_credentials enable row level security;

revoke all on table public.search_console_oauth_credentials from anon, authenticated;
grant select, insert, update on table public.search_console_oauth_credentials to service_role;;
