import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rootLayout = readFileSync(resolve(__dirname, '../../app/layout.tsx'), 'utf8');
const localeProvider = readFileSync(
  resolve(__dirname, '../../components/public/PublicClinicLocaleProvider.tsx'),
  'utf8'
);
const dashboardLayout = readFileSync(
  resolve(__dirname, '../../app/(dashboard)/layout.tsx'),
  'utf8'
);

describe('layout i18n boundaries', () => {
  it('keeps request-specific i18n out of the root layout and uses the client locale provider', () => {
    expect(rootLayout).not.toMatch(/\bgetLocale\b|\bgetMessages\b/);
    expect(rootLayout).not.toMatch(/\bheaders\s*\(|\bcookies\s*\(/);
    expect(rootLayout).toContain('PublicClinicLocaleProvider');
    expect(rootLayout).toContain('<html lang="ar" dir="rtl"');
    expect(localeProvider).toContain("'use client';");
    expect(localeProvider).toContain('NextIntlClientProvider');
    expect(localeProvider).toContain('NEXT_LOCALE');
  });

  it('keeps dynamic i18n in the dashboard layout', () => {
    expect(dashboardLayout).toMatch(/\bgetLocale\b/);
    expect(dashboardLayout).toMatch(/\bgetMessages\b/);
    expect(dashboardLayout).toContain('NextIntlClientProvider');
  });
});
