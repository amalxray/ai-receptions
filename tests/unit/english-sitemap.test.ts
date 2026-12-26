import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          lte: () => ({
            not: () => ({
              order: async () => ({ data: [] }),
            }),
          }),
        }),
      }),
    }),
  },
}));

vi.mock('@/lib/services/doctorPublicProfile', () => ({
  getPublicProfileSeoEntries: async () => [],
}));

vi.mock('@/lib/services/activityPublicSpace', () => ({
  getActivitySpaceEntries: async () => [],
}));

vi.mock('@/lib/vercel/subdomainReadiness', () => ({
  isSubdomainIn: () => false,
  readVercelProjectDomainNames: async () => [],
}));

import sitemap from '@/app/sitemap';
import robots from '@/app/robots';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('English sitemap entries', () => {
  it('includes public English pages and excludes authentication routes', async () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    const urls = (await sitemap()).map(({ url }) => url);

    expect(urls).toContain('https://www.dentairec.com/en');
    expect(urls).toContain('https://www.dentairec.com/en/solutions');
    expect(urls).toContain('https://www.dentairec.com/en/solutions/after-hours-reception');
    expect(urls).toContain('https://www.dentairec.com/en/pricing');
    expect(urls).toContain('https://www.dentairec.com/pricing');
    expect(urls).not.toContain('https://www.dentairec.com/en/register');
    expect(urls).not.toContain('https://www.dentairec.com/en/login');
    expect(urls).not.toContain('https://www.dentairec.com/register');
    expect(urls).not.toContain('https://www.dentairec.com/login');
  });

  it('advertises the official sitemap without blocking noindex auth pages from crawlers', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    const config = robots();
    const wildcardRule = config.rules[0];

    expect(config.sitemap).toBe('https://www.dentairec.com/sitemap.xml');
    expect(wildcardRule.disallow).not.toContain('/en/register');
    expect(wildcardRule.disallow).not.toContain('/en/login');
  });
});
