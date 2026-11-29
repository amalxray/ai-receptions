import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  permissionDenied: vi.fn(),
  localStorageImageUrl: vi.fn(),
  readClinicPrintConfig: vi.fn(),
  maybeSingle: vi.fn(),
  selectedColumns: '' as string,
}));

vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: mocks.permissionDenied,
}));
vi.mock('@/lib/media/localStorageImages', () => ({
  localStorageImageUrl: mocks.localStorageImageUrl,
}));
vi.mock('@/lib/services/clinicPrintConfig', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/services/clinicPrintConfig')>();
  return { ...actual, readClinicPrintConfig: mocks.readClinicPrintConfig };
});
vi.mock('@/lib/server/logging', () => ({
  logEvent: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => {
      const chain: any = {};
      chain.select = vi.fn((columns: string) => {
        mocks.selectedColumns = columns;
        return chain;
      });
      chain.eq = vi.fn(() => chain);
      chain.is = vi.fn(() => chain);
      chain.maybeSingle = mocks.maybeSingle;
      return chain;
    }),
  },
}));

import { GET } from '@/app/api/clinic/print-profile/route';
import { resolvePrintLogoUrl } from '@/lib/services/clinicPrintConfig';

describe('GET /api/clinic/print-profile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.maybeSingle.mockResolvedValue({
      data: {
        phone: '0790000000',
        address: 'عمّان',
        address_detail: null,
        logo: 'https://assets.example/legacy-logo.png',
        settings: {
          public_profile: { logo: 'https://assets.example/owner-logo.png' },
          print_config: { header_color: '#8a6d1e' },
        },
      },
      error: null,
    });
    mocks.localStorageImageUrl.mockReturnValue('/images/logo.webp');
    mocks.readClinicPrintConfig.mockReturnValue({ header_color: '#8a6d1e' });
    mocks.selectedColumns = '';
  });

  it('returns the public logo, print config, and uncached profile', async () => {
    const response = await GET(new Request(
      'http://localhost/api/clinic/print-profile?clinic_id=11111111-1111-1111-1111-111111111111'
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.selectedColumns).toContain('logo');
    expect(mocks.localStorageImageUrl).toHaveBeenCalledWith('https://assets.example/owner-logo.png');
    expect(await response.json()).toMatchObject({
      data: {
        logo_url: '/images/logo.webp',
        phone: '0790000000',
        address: 'عمّان',
        print_config: { header_color: '#8a6d1e' },
      },
    });
    expect(resolvePrintLogoUrl('/images/logo.webp', 'https://hala-clinic.dentairec.com'))
      .toBe('https://hala-clinic.dentairec.com/images/logo.webp');
  });

  it('falls back to the legacy clinics.logo when settings.public_profile.logo is missing', async () => {
    const legacyLogo = 'https://assets.example/legacy-logo.png';
    const settings = { public_profile: {}, print_config: { header_color: '#8a6d1e' } };
    mocks.maybeSingle.mockResolvedValue({
      data: {
        phone: '0790000000',
        address: 'عمّان',
        address_detail: null,
        logo: legacyLogo,
        settings,
      },
      error: null,
    });
    mocks.localStorageImageUrl.mockReturnValueOnce(legacyLogo);

    const response = await GET(new Request(
      'http://localhost/api/clinic/print-profile?clinic_id=11111111-1111-1111-1111-111111111111'
    ));

    expect(response.status).toBe(200);
    expect(mocks.localStorageImageUrl).toHaveBeenCalledWith(legacyLogo);
    expect(await response.json()).toMatchObject({ data: { logo_url: legacyLogo } });
  });
});
