import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSource = readFileSync(
  new URL('../../app/[slug]/page.tsx', import.meta.url),
  'utf8'
);
const activitySpaceSource = readFileSync(
  new URL('../../lib/services/activityPublicSpace.ts', import.meta.url),
  'utf8'
);
const clinicProfileSource = readFileSync(
  new URL('../../lib/services/clinicPublicProfile.ts', import.meta.url),
  'utf8'
);

describe('public page ISR configuration', () => {
  it('uses a five-minute revalidation interval without request-dependent locale APIs', () => {
    expect(pageSource).not.toContain("dynamic = 'force-dynamic'");
    expect(pageSource).toMatch(/export const revalidate = 300;/);
    expect(pageSource).not.toMatch(/getLocale|getTranslations|headers\(|cookies\(/);
  });

  it('resolves tenant readiness once in the profile and reuses its URL', () => {
    expect(clinicProfileSource.match(/resolveTenantPublicUrl\(/g)).toHaveLength(1);
    expect(activitySpaceSource).not.toMatch(/resolveTenantPublicUrl\(/);
    expect(activitySpaceSource).toContain('pageUrl: profile.pageUrl');
  });
});
