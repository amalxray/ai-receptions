import { geocodeCity } from './openstreetmap';
import type { ProspectClinic } from './types';

const FOURSQUARE_URL = 'https://places-api.foursquare.com/places/search';
const REQUEST_TIMEOUT_MS = 30_000;
export const FOURSQUARE_DENTAL_CATEGORY_ID = '4bf58dd8d48988d178941735';
const FOURSQUARE_DENTAL_CATEGORY_NAME = /dentist|dental|dentaire|orthodont|endodont|periodont/i;
const GRID_ROWS = 2;
const GRID_COLUMNS = 3;
const GRID_HALF_LATITUDE = 0.045;
const GRID_HALF_LONGITUDE = 0.06;

export type FoursquareBounds = {
  ne: { lat: number; lon: number };
  sw: { lat: number; lon: number };
};

type FoursquareLocation = {
  formatted_address?: string;
  address?: string;
  locality?: string;
  region?: string;
};

type FoursquarePlace = {
  fsq_place_id?: string;
  name?: string;
  location?: FoursquareLocation;
  latitude?: number;
  longitude?: number;
  categories?: Array<{ fsq_category_id?: string; name?: string }>;
  tel?: string;
  website?: string;
  email?: string;
};

export function isDentalFoursquareCategory(category: {
  fsq_category_id?: string;
  name?: string;
}): boolean {
  return category.fsq_category_id === FOURSQUARE_DENTAL_CATEGORY_ID
    || FOURSQUARE_DENTAL_CATEGORY_NAME.test(category.name ?? '');
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export async function searchFoursquareClinics(
  city: string,
  country: string,
  bounds?: FoursquareBounds,
): Promise<ProspectClinic[]> {
  const apiKey = process.env.FOURSQUARE_API_KEY?.trim();
  if (!apiKey) throw new Error('FOURSQUARE_API_KEY is not configured.');

  const params = new URLSearchParams({
    fsq_category_ids: FOURSQUARE_DENTAL_CATEGORY_ID,
    limit: '50',
    fields: 'fsq_place_id,name,location,tel,website,email,latitude,longitude,categories',
  });
  if (bounds) {
    params.set('ne', `${bounds.ne.lat},${bounds.ne.lon}`);
    params.set('sw', `${bounds.sw.lat},${bounds.sw.lon}`);
  } else {
    params.set('near', `${city.trim()}, ${country.trim()}`);
  }
  const url = new URL(FOURSQUARE_URL);
  url.search = params.toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        'X-Places-Api-Version': '2025-06-17',
      },
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Foursquare request timed out.');
    throw new Error(`Foursquare request failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  } finally {
    clearTimeout(timeout);
  }

  if (response.headers.get('x-ratelimit-remaining') === '0') {
    throw new Error('Foursquare rate limit reached (x-ratelimit-remaining: 0).');
  }

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Foursquare request failed with HTTP ${response.status}: ${detail.slice(0, 240)}`);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (typeof payload !== 'object' || payload === null || !Array.isArray((payload as { results?: unknown }).results)) {
    throw new Error('Foursquare returned an invalid results payload.');
  }

  const results = (payload as { results: FoursquarePlace[] }).results;
  const dentalPlaces = results.filter((place) =>
    (place.categories ?? []).some(isDentalFoursquareCategory),
  );
  if (results.length > 0 && dentalPlaces.length === 0) {
    throw new Error('Foursquare returned results, but none had a verified dental category.');
  }

  return dentalPlaces.flatMap((place) => {
    const id = stringValue(place.fsq_place_id);
    const name = stringValue(place.name);
    if (!id || !name) return [];
    const location = place.location ?? {};
    const address = stringValue(location.formatted_address)
      ?? ([location.address, location.locality, location.region].map(stringValue).filter(Boolean).join(', ') || undefined);
    const phone = stringValue(place.tel);
    const website = stringValue(place.website);
    const email = stringValue(place.email);

    return [{
      clinic_name: name,
      ...(phone ? { phone } : {}),
      ...(website ? { website } : {}),
      ...(email ? { email } : {}),
      ...(address ? { address } : {}),
      city: city.trim(),
      country: country.trim().toUpperCase(),
      source: 'foursquare' as const,
      source_id: `foursquare:${id}`,
      metadata: {
        tags: {
          'foursquare:fsq_id': id,
          'foursquare:source': 'foursquare',
          'foursquare:categories': (place.categories ?? [])
            .map((category) => category.fsq_category_id)
            .filter((category): category is string => Boolean(category))
            .join(','),
          'foursquare:category_names': (place.categories ?? [])
            .map((category) => category.name)
            .filter((category): category is string => Boolean(category))
            .join(','),
        },
        ...(typeof place.latitude === 'number' ? { latitude: place.latitude } : {}),
        ...(typeof place.longitude === 'number' ? { longitude: place.longitude } : {}),
      },
    }];
  });
}

/** Foursquare has a 50-result limit but no offset/after cursor. Use six cells. */
export async function searchFoursquareClinicsGrid(city: string, country: string): Promise<ProspectClinic[]> {
  const location = await geocodeCity(city, country);
  if (!location) throw new Error(`City not found: ${city}, ${country}`);

  const minLat = location.lat - GRID_HALF_LATITUDE;
  const maxLat = location.lat + GRID_HALF_LATITUDE;
  const minLon = location.lon - GRID_HALF_LONGITUDE;
  const maxLon = location.lon + GRID_HALF_LONGITUDE;
  const latStep = (maxLat - minLat) / GRID_ROWS;
  const lonStep = (maxLon - minLon) / GRID_COLUMNS;
  const cells: FoursquareBounds[] = [];

  for (let row = 0; row < GRID_ROWS; row += 1) {
    for (let column = 0; column < GRID_COLUMNS; column += 1) {
      cells.push({
        sw: { lat: minLat + row * latStep, lon: minLon + column * lonStep },
        ne: { lat: minLat + (row + 1) * latStep, lon: minLon + (column + 1) * lonStep },
      });
    }
  }

  const results: ProspectClinic[] = [];
  for (const bounds of cells) {
    results.push(...await searchFoursquareClinics(city, country, bounds));
  }
  return results;
}
