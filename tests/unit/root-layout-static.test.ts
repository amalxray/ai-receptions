import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const rootLayout = readFileSync(resolve(__dirname, '../../app/layout.tsx'), 'utf8');
const staticProvider = readFileSync(
  resolve(__dirname, '../../components/i18n/StaticArabicProvider.tsx'),
  'utf8'
);
const dashboardLayout = readFileSync(
  resolve(__dirname, '../../app/(dashboard)/layout.tsx'),
  'utf8'
);

describe('layout i18n boundaries', () => {
  it('keeps the root layout static and Arabic-only', () => {
    expect(rootLayout).not.toMatch(/\bgetLocale\b|\bgetMessages\b/);
    expect(rootLayout).not.toMatch(/\bheaders\s*\(|\bcookies\s*\(/);
    expect(rootLayout).toContain('StaticArabicProvider');
    expect(rootLayout).toContain('<html lang="ar" dir="rtl"');
    expect(staticProvider).toContain("'use client';");
    expect(staticProvider).toContain('NextIntlClientProvider');
    expect(staticProvider).toContain('locale="ar"');
    expect(staticProvider).toContain('messages={arMessages}');
  });

  it('keeps dynamic i18n in the dashboard layout', () => {
    expect(dashboardLayout).toMatch(/\bgetLocale\b/);
    expect(dashboardLayout).toMatch(/\bgetMessages\b/);
    expect(dashboardLayout).toContain('NextIntlClientProvider');
  });
});
