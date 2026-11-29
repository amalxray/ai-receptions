import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getPublicClinicProfile, publicClinicUrl, legacyClinicUrl } from '@/lib/services/clinicPublicProfile';
import { clinicQrDestination } from '@/lib/qr/clinicQr';

// STEP 15D — Public Clinic Profile projection tests (deny-by-default).

const CID = '11111111-1111-1111-1111-111111111111';

const mockState = vi.hoisted(() => ({
  results: {} as Record<string, any>,
  error: null as any,
  eqCalls: {} as Record<string, Array<[string, unknown]>>,
  isCalls: {} as Record<string, Array<[string, unknown]>>,
  orCalls: {} as Record<string, string[]>,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn((table: string) => {
      const chain: any = {};
      const resolved = () => ({ data: mockState.results[table] ?? null, error: mockState.error });
      // `or` is used by the ads query (open-ended start_date/end_date windows,
      // mirroring /api/booking/ads) — record the filters so tests can assert them.
      for (const m of ['select', 'order', 'limit', 'lte', 'gte', 'lt', 'gt']) chain[m] = () => chain;
      chain.or = (filter: string) => {
        (mockState.orCalls[table] ??= []).push(filter);
        return chain;
      };
      chain.is = (col: string, val: unknown) => {
        (mockState.isCalls[table] ??= []).push([col, val]);
        return chain;
      };
      chain.eq = (col: string, val: unknown) => {
        (mockState.eqCalls[table] ??= []).push([col, val]);
        return chain;
      };
      chain.maybeSingle = () => resolved();
      chain.single = () => resolved();
      chain.then = (res: (x: unknown) => void) => res(resolved());
      return chain;
    }),
  },
}));

function baseClinicRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CID,
    slug: 'demo-clinic',
    name: 'Demo Clinic',
    logo: null,
    city: 'عمّان',
    area: 'وسط البلد',
    address_detail: 'شارع المدينة الطبي',
    phone: '0791234567',
    settings: {},
    ...overrides,
  };
}

describe('15D — getPublicClinicProfile (public projection)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete mockState.results['clinics'];
    delete mockState.results['clinic_services'];
    delete mockState.results['provider_schedules'];
    delete mockState.results['providers'];
    delete mockState.results['clinic_ads'];
    mockState.error = null;
    mockState.eqCalls = {};
    mockState.isCalls = {};
    mockState.orCalls = {};
  });

  it('resolves a full public profile with allow-listed fields only', async () => {
    mockState.results = {
      clinics: baseClinicRow(),
      clinic_services: [
        {
          name: 'فحص شامل',
          description: 'تقييم عام',
          duration_minutes: 30,
          price: 25,
          price_min: null,
          price_max: null,
          price_visible_to_patients: true,
        },
      ],
      providers: [{ name: 'د. أحمد', title: 'طبيب', specialty: 'تقويم' }],
      clinic_ads: [],
      provider_schedules: [
        { weekday: 0, start_time: '09:00', end_time: '17:00', enabled: true },
        { weekday: 0, start_time: '10:00', end_time: '15:00', enabled: true },
        { weekday: 1, start_time: '09:00', end_time: '14:00', enabled: true },
      ],
    };

    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });
    expect(profile).not.toBeNull();
    expect(profile?.name).toBe('Demo Clinic');

    // Deny-by-default: the projection object may contain only these keys.
    const allowedProfileKeys = new Set([
      'id',
      'public_id',
      'slug',
      'name',
      'logo',
      'logoSourceUrl',
      'description',
      'city',
      'area',
      'address',
      // Public map pin: consumed by activityPublicSpace → PublicLocationMap.
      // Coordinates of the clinic itself are public information (same data a
      // visitor sees on Google Maps), so they belong to the public projection.
      'latitude',
      'longitude',
      'phone',
      'google_maps_url',
      // These clinic-managed fields are intentionally part of the public profile.
      'faq',
      'insurance',
      'services',
      'providers',
      'ads',
      'workingHours',
      'bookingUrl',
      'chatUrl',
      'pageUrl',
      'tagline',
      'about',
      'cover_url',
      'social_links',
      'sections',
      'display',
      'theme',
    ]);
    for (const key of Object.keys(profile as Record<string, unknown>)) {
      expect(allowedProfileKeys.has(key)).toBe(true);
    }

    // phone hidden by default; prices hidden by default.
    expect(profile?.phone).toBeNull();
    expect(profile?.services[0].price).toBeNull();
    expect(profile?.services[0].price_min).toBeNull();
    expect(profile?.services[0].price_max).toBeNull();

    // Working hours aggregated across providers, minimal span kept.
    expect(profile?.workingHours).toEqual([
      { weekday: 0, start_time: '09:00', end_time: '17:00' },
      { weekday: 1, start_time: '09:00', end_time: '14:00' },
    ]);

    // CTAs reuse the existing public paths with the correct param shape.
    expect(profile?.bookingUrl).toBe('/book?slug=demo-clinic');
    expect(profile?.chatUrl).toBe('/chat?clinic=demo-clinic');
  });

  it('shows phone only when settings.show_phone is true', async () => {
    mockState.results = {
      clinics: baseClinicRow({ settings: { show_phone: true } }),
      clinic_services: [],
      providers: [],
      clinic_ads: [],
      provider_schedules: [],
    };
    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });
    expect(profile?.phone).toBe('0791234567');
  });

  it('uses the owner-managed logo URL from settings ahead of the legacy clinics.logo column', async () => {
    const savedLogoUrl =
      'https://ixlsrurenboseoelwixs.supabase.co/storage/v1/object/public/clinic-public-media/clinic/14f6ad3a-f9bf-4108-a809-7e96ad3e2bf5/public-media/4e48861e-f2d4-4fbc-a42b-723d55065650.png';
    mockState.results = {
      clinics: baseClinicRow({
        logo: 'https://storage.example/clinic/amal/old-logo.png',
        settings: { public_profile: { logo: savedLogoUrl } },
      }),
      clinic_services: [],
      providers: [],
      clinic_ads: [],
      provider_schedules: [],
    };

    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });

    expect(profile?.logoSourceUrl).toBe(savedLogoUrl);
    expect(profile?.logo).not.toBeNull();
  });

  it('falls back to the legacy clinic logo only when the owner-managed logo is absent', async () => {
    const legacyLogoUrl = 'https://storage.example/clinic/legacy-logo.png';
    mockState.results = {
      clinics: baseClinicRow({ logo: legacyLogoUrl, settings: { public_profile: {} } }),
      clinic_services: [],
      providers: [],
      clinic_ads: [],
      provider_schedules: [],
    };

    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });

    expect(profile?.logoSourceUrl).toBe(legacyLogoUrl);
    expect(profile?.logo).toBe(legacyLogoUrl);
  });

  it('shows prices only when show_prices AND per-service visibility are both on', async () => {
    mockState.results = {
      clinics: baseClinicRow({ settings: { show_prices: true } }),
      clinic_services: [
        { name: 'أ', description: null, duration_minutes: 15, price: 100, price_min: null, price_max: null, price_visible_to_patients: true },
        { name: 'ب', description: null, duration_minutes: 15, price: 200, price_min: null, price_max: null, price_visible_to_patients: false },
      ],
      providers: [],
      clinic_ads: [],
      provider_schedules: [],
    };
    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });
    expect(profile?.services[0].price).toBe(100);
    expect(profile?.services[1].price).toBeNull();
  });

  it('returns null when the clinic is missing/soft-deleted', async () => {
    mockState.results = { clinics: null, clinic_services: [], provider_schedules: [] };
    const profile = await getPublicClinicProfile({ slug: 'does-not-exist' });
    expect(profile).toBeNull();
  });

  it('exposes only public service fields', async () => {
    mockState.results = {
      clinics: baseClinicRow({ settings: { show_prices: true } }),
      clinic_services: [
        { name: 'أ', description: 'x', duration_minutes: 15, price: 100, price_min: 80, price_max: 120, price_visible_to_patients: true },
      ],
      providers: [],
      clinic_ads: [],
      provider_schedules: [],
    };
    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });
    const service = profile?.services[0] as Record<string, unknown>;
    expect(Object.keys(service).sort()).toEqual([
      'duration_minutes',
      'name',
      'price',
      'price_max',
      'price_min',
      'description',
    ].sort());
  });

  it('cross-tenant guard: services/schedules are queried ONLY with the resolved clinic id', async () => {
    mockState.results = {
      // Attacker passes clinic A slug; resolver returns clinic A's row.
      clinics: { ...baseClinicRow(), slug: 'clinic-a' },
      clinic_services: [
        { name: 'أ', description: null, duration_minutes: 10, price: 10, price_min: null, price_max: null, price_visible_to_patients: false },
      ],
      providers: [],
      clinic_ads: [],
      provider_schedules: [{ weekday: 0, start_time: '09:00', end_time: '18:00', enabled: true }],
    };

    await getPublicClinicProfile({ slug: 'clinic-a' });

    // The clinic-scoped queries must be filtered by the resolved uuid (the
    // tenant resolved server-side), never by any client-supplied value.
    const servicesEq = mockState.eqCalls['clinic_services'] ?? [];
    const schedulesEq = mockState.eqCalls['provider_schedules'] ?? [];
    expect(servicesEq.some(([col, val]) => col === 'clinic_id' && val === CID)).toBe(true);
    expect(schedulesEq.some(([col, val]) => col === 'clinic_id' && val === CID)).toBe(true);

    // No query was scoped to a foreign/attacker-supplied clinic id value.
    const providersEq = mockState.eqCalls['providers'] ?? [];
    const adsEq = mockState.eqCalls['clinic_ads'] ?? [];
    const allClinicScoped = [...servicesEq, ...schedulesEq, ...providersEq, ...adsEq].filter(([col]) => col === 'clinic_id');
    expect(allClinicScoped.length).toBe(4);
    for (const [, val] of allClinicScoped) {
      expect(val).toBe(CID);
    }
  });

  it('ads query uses an open-ended date window and never filters the non-existent deleted_at column', async () => {
    mockState.results = {
      clinics: baseClinicRow(),
      clinic_services: [],
      providers: [],
      clinic_ads: [
        { title: 'عرض تنظيف', description: 'خصم', image_url: null, cta_text: 'احجز', cta_link: '/book' },
      ],
      provider_schedules: [],
    };

    const profile = await getPublicClinicProfile({ slug: 'demo-clinic' });

    // clinic_ads has no deleted_at column (20260833_clinic_ads_fix.sql): asking
    // PostgREST for it failed the WHOLE ads read, so `ads` was always empty.
    const adsIsCalls = mockState.isCalls['clinic_ads'] ?? [];
    expect(adsIsCalls.some(([col]) => col === 'deleted_at')).toBe(false);

    // The window must be open-ended (null start/end allowed) and inclusive,
    // identical to /api/booking/ads.
    const today = new Date().toISOString().slice(0, 10);
    expect(mockState.orCalls['clinic_ads']).toEqual([
      `start_date.is.null,start_date.lte.${today}`,
      `end_date.is.null,end_date.gte.${today}`,
    ]);

    // …and the ads still reach the public projection.
    expect(profile?.ads).toHaveLength(1);
    expect(profile?.ads[0].title).toBe('عرض تنظيف');
    expect(profile?.ads[0].cta_link).toBe('/book');
  });

  it('publicClinicUrl returns the canonical tenant subdomain (env-independent)', () => {
    expect(publicClinicUrl('demo-clinic')).toBe('https://demo-clinic.dentairec.com');
    // Canonical identity must never be re-pointable by a stray/preview env value.
    process.env.NEXT_PUBLIC_APP_URL = 'https://staging.example.com';
    expect(publicClinicUrl('demo-clinic')).toBe('https://demo-clinic.dentairec.com');
    delete process.env.NEXT_PUBLIC_APP_URL;
  });
  it('legacyClinicUrl keeps the compatibility /c/{slug} URL on the configured base', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://clinics.example.com';
    expect(legacyClinicUrl('demo-clinic')).toBe('https://clinics.example.com/c/demo-clinic');
    delete process.env.NEXT_PUBLIC_APP_URL;
  });
  it('clinicQrDestination encodes the stable /q/{publicId} target on the PLATFORM origin (never the tenant host or slug)', () => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://clinics.example.com';
    const dest = clinicQrDestination({ publicId: 'abc-123' });
    expect(dest).toBe('https://clinics.example.com/q/abc-123');
    // Printed codes must survive a slug rename AND a tenant-host change.
    expect(dest).not.toContain('my-clinic');
    expect(dest).not.toContain('dentairec.com');
    delete process.env.NEXT_PUBLIC_APP_URL;
  });
});