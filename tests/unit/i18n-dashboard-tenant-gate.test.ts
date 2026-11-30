import { describe, expect, it } from 'vitest';
import { shouldShowDashboardLanguageToggle, writeDashboardLocaleCookie } from '@/components/dashboard/DashboardLanguageToggle';
import { resolveRequestLocale } from '@/lib/i18n/tenant';
import dashboardAr from '@/messages/dashboard/ar.json';
import dashboardEn from '@/messages/dashboard/en.json';

function messageShape(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(messageShape);
  if (!value || typeof value !== 'object') return typeof value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, messageShape(child)])
  );
}

describe('dashboard locale tenant gate', () => {
  it('shows the dashboard language toggle only for Hala', () => {
    expect(shouldShowDashboardLanguageToggle('hala-clinic')).toBe(true);
    expect(shouldShowDashboardLanguageToggle('amal-x-ray-center')).toBe(false);
    expect(shouldShowDashboardLanguageToggle(null)).toBe(false);
  });

  it('reads NEXT_LOCALE on Hala dashboard routes', async () => {
    let cookieRead = false;
    const locale = await resolveRequestLocale(
      'www.dentairec.com',
      async () => {
        cookieRead = true;
        return 'en';
      },
      async () => 'ar',
      'hala-clinic'
    );

    expect(locale).toBe('en');
    expect(cookieRead).toBe(true);
  });

  it('does not read NEXT_LOCALE on an Amal dashboard route', async () => {
    let cookieRead = false;
    const locale = await resolveRequestLocale(
      'www.dentairec.com',
      async () => {
        cookieRead = true;
        return 'en';
      },
      async () => 'en',
      'amal-x-ray-center'
    );

    expect(locale).toBe('ar');
    expect(cookieRead).toBe(false);
  });

  it('writes the dashboard locale cookie before reloading', () => {
    const events: string[] = [];
    writeDashboardLocaleCookie(
      'en',
      'https:',
      (cookie) => events.push(`cookie:${cookie}`),
      () => events.push('reload')
    );

    expect(events).toEqual([
      'cookie:NEXT_LOCALE=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure',
      'reload',
    ]);
  });

  it('keeps matching Arabic and English dashboard message keys', () => {
    expect(messageShape(dashboardEn)).toEqual(messageShape(dashboardAr));
  });
});
