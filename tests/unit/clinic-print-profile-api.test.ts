import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  permissionDenied: vi.fn(),
  readPublicProfileLogo: vi.fn(),
  readClinicPrintConfig: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock('@/lib/services/permissionGate', () => ({
  permissionDenied: mocks.permissionDenied,
}));
vi.mock('@/lib/services/clinicPublicProfile', () => ({
  readPublicProfileLogo: mocks.readPublicProfileLogo,
}));
vi.mock('@/lib/services/clinicPrintConfig', () => ({
  readClinicPrintConfig: mocks.readClinicPrintConfig,
}));
vi.mock('@/lib/server/logging', () => ({
  logEvent: vi.fn(),
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      maybeSingle: mocks.maybeSingle,
    })),
  },
}));

import { GET } from '@/app/api/clinic/print-profile/route';

describe('GET /api/clinic/print-profile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.permissionDenied.mockResolvedValue(null);
    mocks.maybeSingle.mockResolvedValue({
      data: {
        phone: '0790000000',
        address: 'عمّان',
        address_detail: null,
        settings: { print_config: { header_color: '#8a6d1e' } },
      },
      error: null,
    });
    mocks.readPublicProfileLogo.mockReturnValue('https://assets.example/logo.png');
    mocks.readClinicPrintConfig.mockReturnValue({ header_color: '#8a6d1e' });
  });

  it('returns the clinic print config without allowing cached profiles', async () => {
    const response = await GET(new Request(
      'http://localhost/api/clinic/print-profile?clinic_id=11111111-1111-1111-1111-111111111111'
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({
      data: {
        logo_url: 'https://assets.example/logo.png',
        phone: '0790000000',
        address: 'عمّان',
        print_config: { header_color: '#8a6d1e' },
      },
    });
  });
});
