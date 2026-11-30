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

describe('public page rendering configuration', () => {
  it('uses request rendering for locale-dependent content', () => {
    expect(pageSource).toContain("export const dynamic = 'force-dynamic';");
    expect(pageSource).not.toMatch(/export const revalidate\s*=/);
  });

  it('resolves tenant readiness once in the profile and reuses its URL', () => {
    expect(clinicProfileSource.match(/resolveTenantPublicUrl\(/g)).toHaveLength(1);
    expect(activitySpaceSource).not.toMatch(/resolveTenantPublicUrl\(/);
    expect(activitySpaceSource).toContain('pageUrl: profile.pageUrl');
  });
});
