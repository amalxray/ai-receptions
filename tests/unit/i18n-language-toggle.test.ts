import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import LanguageToggle, {
  handleLanguageToggleClick,
  shouldShowLanguageToggle,
} from '@/components/public/LanguageToggle';
import { resolveRequestLocale } from '@/lib/i18n/tenant';

function renderToggle(slug: string) {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      {
        locale: 'ar',
        timeZone: 'Asia/Jerusalem',
        messages: { publicPage: { switchToArabic: 'عربي', switchToEnglish: 'English' } },
        children: createElement(LanguageToggle, { slug }),
      },
    )
  );
}

describe('Hala language toggle tenant gate', () => {
  it('renders the language toggle on Hala public pages', () => {
    expect(shouldShowLanguageToggle('hala-clinic')).toBe(true);
    expect(renderToggle('hala-clinic')).toContain('🌐 English');
  });

  it('does not render the language toggle on Amal pages', () => {
    expect(shouldShowLanguageToggle('amal-x-ray-center')).toBe(false);
    expect(renderToggle('amal-x-ray-center')).toBe('');
  });

  it('never reads NEXT_LOCALE for Amal', async () => {
    let cookieRead = false;

    const locale = await resolveRequestLocale(
      'amal-x-ray-center.dentairec.com',
      async () => {
        cookieRead = true;
        return 'en';
      },
      async () => 'en'
    );

    expect(locale).toBe('ar');
    expect(cookieRead).toBe(false);
  });
});

describe('Hala language toggle interaction', () => {
  it('writes the selected locale cookie before reloading', () => {
    const calls: string[] = [];

    handleLanguageToggleClick('en', {
      protocol: 'https:',
      writeCookie: (cookie) => calls.push(`cookie:${cookie}`),
      reload: () => calls.push('reload'),
    });

    expect(calls).toEqual([
      'cookie:NEXT_LOCALE=en; Path=/; Max-Age=31536000; SameSite=Lax; Secure',
      'reload',
    ]);
  });

  it('switches from English back to Arabic with a persistent root cookie', () => {
    const calls: string[] = [];

    handleLanguageToggleClick('ar', {
      protocol: 'http:',
      writeCookie: (cookie) => calls.push(cookie),
      reload: () => calls.push('reload'),
    });

    expect(calls).toEqual([
      'NEXT_LOCALE=ar; Path=/; Max-Age=31536000; SameSite=Lax',
      'reload',
    ]);
  });
});
