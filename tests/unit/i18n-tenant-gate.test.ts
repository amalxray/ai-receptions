import { describe, expect, it } from 'vitest';
import { resolveRequestLocale } from '@/lib/i18n/tenant';

describe('i18n tenant gate', () => {
  it('does not read locale preferences for Amal or other hosts', async () => {
    let cookieRead = false;
    let clinicLocaleRead = false;

    const locale = await resolveRequestLocale(
      'amal-x-ray-center.dentairec.com',
      async () => {
        cookieRead = true;
        return 'en';
      },
      async () => {
        clinicLocaleRead = true;
        return 'en';
      }
    );

    expect(locale).toBe('ar');
    expect(cookieRead).toBe(false);
    expect(clinicLocaleRead).toBe(false);
  });

  it('uses the cookie locale for Hala and falls back to clinic locale', async () => {
    await expect(
      resolveRequestLocale('hala-clinic.dentairec.com', async () => 'en', async () => 'ar')
    ).resolves.toBe('en');

    await expect(
      resolveRequestLocale('hala-clinic.dentairec.com', async () => 'fr', async () => 'en')
    ).resolves.toBe('en');
  });

  it('allows the cookie on Hala dashboard routes only', async () => {
    await expect(
      resolveRequestLocale('www.dentairec.com', async () => 'en', async () => 'ar', 'hala-clinic')
    ).resolves.toBe('en');

    let amalCookieRead = false;
    await expect(
      resolveRequestLocale('www.dentairec.com', async () => {
        amalCookieRead = true;
        return 'en';
      }, async () => 'en', 'amal-x-ray-center')
    ).resolves.toBe('ar');
    expect(amalCookieRead).toBe(false);
  });
});
