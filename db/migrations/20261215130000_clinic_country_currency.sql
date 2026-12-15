-- Keep clinic localization currency aligned with the clinic's country.
-- Existing invoice currency snapshots are intentionally not rewritten.

create or replace function public.clinic_currency_for_country(p_country text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case upper(btrim(coalesce(p_country, '')))
    when 'PS' then 'ILS'
    when 'PALESTINE' then 'ILS'
    when 'فلسطين' then 'ILS'
    when 'SA' then 'SAR'
    when 'SAUDI ARABIA' then 'SAR'
    when 'السعودية' then 'SAR'
    when 'AE' then 'AED'
    when 'UAE' then 'AED'
    when 'UNITED ARAB EMIRATES' then 'AED'
    when 'الإمارات' then 'AED'
    when 'الإمارات العربية المتحدة' then 'AED'
    when 'JO' then 'JOD'
    when 'JORDAN' then 'JOD'
    when 'الأردن' then 'JOD'
    when 'KW' then 'KWD'
    when 'KUWAIT' then 'KWD'
    when 'الكويت' then 'KWD'
    else null
  end;
$$;

create or replace function public.initialize_clinic_country_currency()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_country text;
  v_currency text;
begin
  v_country := coalesce(
    nullif(btrim(new.country), ''),
    nullif(btrim(new.settings->>'country'), '')
  );
  v_currency := public.clinic_currency_for_country(v_country);

  if v_currency is not null then
    insert into public.clinic_settings (clinic_id, currency)
    values (new.id, v_currency)
    on conflict (clinic_id) do update
      set currency = excluded.currency,
          updated_at = now();
  elsif tg_op = 'INSERT' then
    insert into public.clinic_settings (clinic_id, currency)
    values (new.id, 'ILS')
    on conflict (clinic_id) do nothing;
  end if;
  return new;
end;
$$;

-- Repair existing settings and seed missing settings rows from the direct
-- clinics.country column (falling back to the legacy JSON setting).
insert into public.clinic_settings (clinic_id, currency)
select
  c.id,
  public.clinic_currency_for_country(
    coalesce(nullif(btrim(c.country), ''), nullif(btrim(c.settings->>'country'), ''))
  )
from public.clinics c
where c.deleted_at is null
  and public.clinic_currency_for_country(
    coalesce(nullif(btrim(c.country), ''), nullif(btrim(c.settings->>'country'), ''))
  ) is not null
on conflict (clinic_id) do update
  set currency = excluded.currency,
      updated_at = now();

-- Ensure clinics in unsupported markets still have the documented safe
-- default, so invoice issuance never produces a NULL currency snapshot.
insert into public.clinic_settings (clinic_id, currency)
select c.id, 'ILS'
from public.clinics c
where c.deleted_at is null
on conflict (clinic_id) do nothing;

drop trigger if exists clinics_initialize_country_currency on public.clinics;
create trigger clinics_initialize_country_currency
after insert or update of country on public.clinics
for each row
execute function public.initialize_clinic_country_currency();
