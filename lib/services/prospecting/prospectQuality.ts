import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export type ProspectQualityRow = {
  id: string;
  clinic_name: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  city: string;
  country: string;
  metadata: unknown;
};

export type ProspectQuality = {
  completenessScore: number;
  validityStatus: 'valid' | 'partial' | 'needs_review';
  duplicateStatus: 'unique' | 'duplicate_suspect';
  activityStatus: 'dental' | 'unknown';
  invalidFields: Array<'phone' | 'email' | 'website' | 'activity'>;
  priorityScore: number;
  priorityStatus: 'high' | 'medium' | 'low';
};

function metadataRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function hasText(value: string | null | undefined): boolean {
  return Boolean(value?.trim());
}

function isDentalActivity(row: ProspectQualityRow): boolean {
  const metadata = metadataRecord(row.metadata);
  const tags = metadata.tags ? JSON.stringify(metadata.tags) : '';
  const categories = metadata.categories ? JSON.stringify(metadata.categories) : '';
  return /د.?نت|أسنان|dent|dental|panorama|radiology|imaging|أشعة/i.test(
    `${row.clinic_name} ${tags} ${categories}`,
  );
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function isValidWebsite(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return (url.protocol === 'http:' || url.protocol === 'https:')
      && Boolean(url.hostname.includes('.'));
  } catch {
    return false;
  }
}

function isValidPhone(value: string, country: string): boolean {
  const countryCode = (country.trim().toUpperCase() || 'PS') as CountryCode;
  const parsed = parsePhoneNumberFromString(value.trim(), countryCode);
  return Boolean(parsed?.isValid());
}

function normalizedPhone(value: string | null, country: string): string | null {
  if (!value?.trim()) return null;
  const countryCode = (country.trim().toUpperCase() || 'PS') as CountryCode;
  const parsed = parsePhoneNumberFromString(value.trim(), countryCode);
  if (parsed?.isValid()) return parsed.number;
  const digits = value.replace(/\D/g, '');
  return digits || null;
}

function normalizedEmail(value: string | null): string | null {
  const normalized = value?.trim().toLowerCase();
  return normalized || null;
}

function normalizedWebsite(value: string | null): string | null {
  if (!value?.trim()) return null;
  try {
    const url = new URL(value.trim());
    return `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return null;
  }
}

export function findDuplicateProspectIds(rows: ProspectQualityRow[]): string[] {
  const idsByKey = new Map<string, Set<string>>();
  const register = (key: string, id: string) => {
    const ids = idsByKey.get(key) ?? new Set<string>();
    ids.add(id);
    idsByKey.set(key, ids);
  };

  for (const row of rows) {
    const phone = normalizedPhone(row.phone, row.country);
    const email = normalizedEmail(row.email);
    const website = normalizedWebsite(row.website);
    if (phone) register(`phone:${phone}`, row.id);
    if (email) register(`email:${email}`, row.id);
    if (website) register(`website:${website}`, row.id);
  }

  return Array.from(idsByKey.values())
    .filter((ids) => ids.size > 1)
    .flatMap((ids) => Array.from(ids));
}

export function evaluateProspectQuality(
  row: ProspectQualityRow,
  duplicateProspectIds: ReadonlySet<string>,
): ProspectQuality {
  const activityStatus = isDentalActivity(row) ? 'dental' : 'unknown';
  const invalidFields: ProspectQuality['invalidFields'] = [];
  if (row.phone && !isValidPhone(row.phone, row.country)) invalidFields.push('phone');
  if (row.email && !isValidEmail(row.email)) invalidFields.push('email');
  if (row.website && !isValidWebsite(row.website)) invalidFields.push('website');
  if (activityStatus === 'unknown') invalidFields.push('activity');

  const completenessScore = [
    hasText(row.clinic_name) ? 25 : 0,
    hasText(row.city) ? 15 : 0,
    hasText(row.phone) ? 20 : 0,
    hasText(row.email) ? 15 : 0,
    hasText(row.website) ? 15 : 0,
    activityStatus === 'dental' ? 10 : 0,
  ].reduce((total, value) => total + value, 0);

  const duplicateStatus = duplicateProspectIds.has(row.id)
    ? 'duplicate_suspect'
    : 'unique';
  const validityStatus = invalidFields.length > 0 || duplicateStatus === 'duplicate_suspect'
    ? 'needs_review'
    : completenessScore === 100
      ? 'valid'
      : 'partial';
  const priorityScore = Math.max(
    0,
    completenessScore
      - invalidFields.length * 15
      - (duplicateStatus === 'duplicate_suspect' ? 25 : 0),
  );
  const priorityStatus = validityStatus === 'valid' && priorityScore >= 90
    ? 'high'
    : validityStatus === 'needs_review'
      ? 'low'
      : 'medium';

  return {
    completenessScore,
    validityStatus,
    duplicateStatus,
    activityStatus,
    invalidFields,
    priorityScore,
    priorityStatus,
  };
}
