import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchClinics } from '@/lib/services/prospecting/openstreetmap';

describe('OpenStreetMap dental search', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('queries only dentist amenities and dentistry specialties, never imaging', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify([{
        lat: '31.95',
        lon: '35.91',
        display_name: 'Amman, Jordan',
      }]), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ elements: [] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await searchClinics('Amman', 'JO');

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = fetchMock.mock.calls[1][1].body;
    const query = new URLSearchParams(String(body)).get('data') ?? '';
    expect(query).toContain('["amenity"="dentist"]');
    expect(query).toContain('["healthcare:speciality"="dentistry"]');
    expect(query).not.toContain('imaging');
    expect(query).not.toContain('["healthcare"="dentist"]');
  });
});
