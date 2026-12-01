import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const page = readFileSync(resolve(__dirname, '../../app/[slug]/page.tsx'), 'utf8');

describe('public tenant page ISR contract', () => {
  it('uses five-minute ISR without request-scoped i18n', () => {
    expect(page).toMatch(/export const revalidate\s*=\s*300/);
    expect(page).not.toContain("export const dynamic = 'force-dynamic'");
    expect(page).not.toMatch(/\bgetLocale\b|\bgetTranslations\b|\bnext-intl\b/);
    expect(page).not.toMatch(/\bheaders\s*\(|\bcookies\s*\(/);
  });
});
