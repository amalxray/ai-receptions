import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  clinic: {
    id: '11111111-1111-1111-1111-111111111111',
    slug: 'amal-x-ray-center',
    name: 'Amal X-ray Center',
    activity_type: 'clinic',
    latitude: null,
    longitude: null,
    address: null,
    phone: null,
  },
  resolvePublicClinic: vi.fn(),
  resolveTenantPublicUrl: vi.fn(),
  profileQueriesSettled: 0,
  settledCountsAtUrlResolution: [] as number[],
}));

vi.mock('@/lib/services/clinics', () => ({
  resolvePublicClinic: mocks.resolvePublicClinic,
}));

vi.mock('@/lib/vercel/tenantLinks', () => ({
  resolveTenantPublicUrl: mocks.resolveTenantPublicUrl,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let columns = '';
      const builder: Record<string, (...args: unknown[]) => unknown> = {};
      for (const method of ['eq', 'is', 'or', 'order', 'limit']) {
        builder[method] = () => builder;
      }
      builder.select = (value: unknown) => {
        columns = String(value);
        return builder;
      };
      builder.maybeSingle = async () => ({
        data: table === 'clinics'
          ? columns.includes('activity_type')
            ? { activity_type: 'clinic', settings: {} }
            : {
                id: mocks.clinic.id,
                public_id: null,
                slug: mocks.clinic.slug,
                name: mocks.clinic.name,
                logo: null,
                city: null,
                area: null,
                address_detail: null,
                phone: null,
                settings: {},
                latitude: null,
                longitude: null,
                google_maps_url: null,
              }
          : null,
        error: null,
      });
      builder.then = (resolve: unknown, reject: unknown) => {
        if (['clinic_services', 'provider_schedules', 'providers', 'clinic_ads'].includes(table)) {
          mocks.profileQueriesSettled += 1;
        }
        return Promise.resolve({ data: [], error: null }).then(
          resolve as (value: unknown) => unknown,
          reject as (reason: unknown) => unknown
        );
      };
      return builder;
    },
  },
}));

import { getActivityPublicSpace } from '@/lib/services/activityPublicSpace';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.profileQueriesSettled = 0;
  mocks.settledCountsAtUrlResolution = [];
  mocks.resolvePublicClinic.mockResolvedValue(mocks.clinic);
  mocks.resolveTenantPublicUrl.mockImplementation(async (slug: string) => {
    mocks.settledCountsAtUrlResolution.push(mocks.profileQueriesSettled);
    return `https://${slug}.dentairec.com`;
  });
});

describe('public page performance', () => {
  it('renders only the hero live-hours badge', () => {
    const source = readFileSync(
      new URL('../../components/public/ActivitySpaceChrome.tsx', import.meta.url),
      'utf8'
    );
    expect(source.match(/<HoursStatusBadge\b/g)).toHaveLength(1);
  });

  it('resolves the public clinic once and starts Vercel readiness with profile reads', async () => {
    const space = await getActivityPublicSpace(mocks.clinic.slug);

    expect(space).not.toBeNull();
    expect(mocks.resolvePublicClinic).toHaveBeenCalledTimes(1);
    expect(mocks.resolveTenantPublicUrl).toHaveBeenCalledTimes(1);
    expect(mocks.settledCountsAtUrlResolution[0]).toBe(0);
  });
});
