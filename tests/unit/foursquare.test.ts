import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const geocodeCity = vi.hoisted(() => vi.fn());
vi.mock('@/lib/services/prospecting/openstreetmap', () => ({ geocodeCity }));

import {
  FOURSQUARE_DENTAL_CATEGORY_ID,
  isDentalFoursquareCategory,
  searchFoursquareClinics,
  searchFoursquareClinicsGrid,
} from '@/lib/services/prospecting/foursquare';

describe('searchFoursquareClinics', () => {
  beforeEach(() => {
    process.env.FOURSQUARE_API_KEY = 'test-foursquare-key';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.FOURSQUARE_API_KEY;
    geocodeCity.mockReset();
  });

  it('maps Foursquare places into prospect clinics', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      results: [{
          fsq_place_id: 'fsq-1',
          name: 'عيادة النور',
          location: { formatted_address: 'شارع الجامعة، نابلس' },
          categories: [{ fsq_category_id: FOURSQUARE_DENTAL_CATEGORY_ID, name: 'Dentist' }],
          tel: '+970 599 000 000',
          website: 'https://alnoor.example',
          email: 'info@alnoor.example',
        }],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const clinics = await searchFoursquareClinics('نابلس', 'PS');

    expect(clinics).toHaveLength(1);
    expect(clinics[0]).toMatchObject({
      clinic_name: 'عيادة النور',
      phone: '+970 599 000 000',
      email: 'info@alnoor.example',
      website: 'https://alnoor.example',
      source: 'foursquare',
      source_id: 'foursquare:fsq-1',
    });
    const requestUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestUrl.searchParams.get('fsq_category_ids')).toBe(FOURSQUARE_DENTAL_CATEGORY_ID);
    expect(requestUrl.searchParams.has('categories')).toBe(false);
    expect(requestUrl.searchParams.get('limit')).toBe('50');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer test-foursquare-key');
    expect(fetchMock.mock.calls[0][1].headers['X-Places-Api-Version']).toBe('2025-06-17');
  });

  it('recognizes current dental category IDs and names only', () => {
    expect(isDentalFoursquareCategory({ fsq_category_id: FOURSQUARE_DENTAL_CATEGORY_ID })).toBe(true);
    expect(isDentalFoursquareCategory({ name: 'Orthodontist' })).toBe(true);
    expect(isDentalFoursquareCategory({ fsq_category_id: '15014', name: 'Ophthalmologist' })).toBe(false);
  });

  it('filters non-dental results and rejects a response with no verified dental category', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      results: [
        {
          fsq_place_id: 'fsq-dental',
          name: 'Dentist',
          categories: [{ fsq_category_id: FOURSQUARE_DENTAL_CATEGORY_ID, name: 'Dentist' }],
        },
        {
          fsq_place_id: 'fsq-eye',
          name: 'Eye Clinic',
          categories: [{ fsq_category_id: 'other-id', name: 'Ophthalmologist' }],
        },
      ],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(searchFoursquareClinics('نابلس', 'PS')).resolves.toHaveLength(1);

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      results: [{
        fsq_place_id: 'fsq-eye',
        name: 'Eye Clinic',
        categories: [{ fsq_category_id: 'other-id', name: 'Ophthalmologist' }],
      }],
    }), { status: 200 }));
    await expect(searchFoursquareClinics('نابلس', 'PS'))
      .rejects.toThrow('none had a verified dental category');
  });

  it('stops the grid immediately when the quota header reaches zero', async () => {
    geocodeCity.mockResolvedValue({ lat: 32.2, lon: 35.2, display_name: 'Nablus, Palestine' });
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', {
      status: 200,
      headers: { 'x-ratelimit-remaining': '0' },
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(searchFoursquareClinicsGrid('نابلس', 'PS'))
      .rejects.toThrow('x-ratelimit-remaining: 0');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
