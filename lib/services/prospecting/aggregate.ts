import { searchClinics } from './openstreetmap';
import { FOURSQUARE_DENTAL_CATEGORY_ID, searchFoursquareClinicsGrid } from './foursquare';
import { searchGeoapifyClinics } from './geoapify';
import { getCountries, getCountryCallingCode, isSupportedCountry } from 'libphonenumber-js';
import type { ProspectClinic } from './types';

export type SourceReport = { name: string; count: number; error?: string; filtered?: number };

const KNOWN_CALLING_CODES = Array.from(
  new Set(getCountries().map((country) => getCountryCallingCode(country))),
).sort((a, b) => b.length - a.length);
const ARAB_COUNTRIES = new Set([
  'JO', 'PS', 'SA', 'AE', 'KW', 'QA', 'BH', 'OM', 'EG',
  'LB', 'SY', 'IQ', 'YE', 'SD', 'LY', 'TN', 'DZ', 'MA',
]);

const EXCLUDED_NAME_PATTERNS = [
  /منزل/i,
  /مستشفى/i,
  /إسعاف/i,
  /مختبر/i,
  /صيدلية/i,
  /بنك دم/i,
  /هلال أحمر/i,
  /hospital/i,
  /emergency/i,
  /\blab\b/i,
  /pharmacy/i,
  /blood/i,
  /ambulance/i,
  /red crescent/i,
  /medical lab/i,
  /testing/i,
];

const GENERIC_NAMES = new Set([
  'clinic',
  'dentist',
  'medical center',
  'health clinic',
  'medical clinic',
  'doctor',
  'عيادة',
  'مركز',
]);

const DENTAL_NAME_PATTERN = /dentist|dental|dentaire|orthodont|endodont|periodont|أسنان|اسنان/i;
const NON_DENTAL_NAME_PATTERN = /ophthalm|\beye\b|عين|عيون|dermatolog|جلدية|gyne|نساء|neurolog|أعصاب|urolog|مسالك|\bENT\b|أنف|أذن|fertility|إخصاب|physio|علاج\s+طبيعي|pharm|صيدلية/i;

export function isDentalRelevant(clinic: ProspectClinic): boolean {
  const name = clinic.clinic_name.trim();
  if (!name || /[\u0590-\u05FF]/.test(name)) return false;
  if (EXCLUDED_NAME_PATTERNS.some((pattern) => pattern.test(`${name} ${clinic.address ?? ''}`))) return false;
  if (!clinic.phone && !clinic.email && !clinic.website) return false;
  if (GENERIC_NAMES.has(name.toLocaleLowerCase('ar')) && !clinic.phone && !clinic.email && !clinic.website) return false;
  if (NON_DENTAL_NAME_PATTERN.test(name)) return false;

  const tags = clinic.metadata.tags ?? {};
  const sourceCategory = clinic.source === 'openstreetmap'
    && (tags.amenity === 'dentist' || tags['healthcare:speciality'] === 'dentistry');
  const foursquareCategories = (tags['foursquare:categories'] ?? '').split(',').map((category) => category.trim());
  const foursquareDentist = clinic.source === 'foursquare'
    && (foursquareCategories.includes(FOURSQUARE_DENTAL_CATEGORY_ID)
      || /dentist|dental|dentaire|orthodont|endodont|periodont/i.test(tags['foursquare:category_names'] ?? ''));
  const geoapifyDentist = clinic.source === 'geoapify'
    && clinic.metadata.categories?.includes('healthcare.dentist') === true;

  return sourceCategory || foursquareDentist || geoapifyDentist || DENTAL_NAME_PATTERN.test(name);
}

function normalizePhone(value: string | undefined) {
  const digits = value?.replace(/\D/g, '') ?? '';
  return digits || undefined;
}

function websiteDomain(value: string | undefined) {
  if (!value?.trim()) return undefined;
  try {
    return new URL(value.match(/^https?:\/\//i) ? value : `https://${value}`).hostname
      .toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

function normalizeName(value: string) {
  return value.normalize('NFKC').toLocaleLowerCase('ar').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[^a-z0-9\u0600-\u06ff]+/gi, '');
}

function dedupeKey(clinic: ProspectClinic) {
  const normalizedName = normalizeName(clinic.clinic_name);
  const normalizedCity = normalizeName(clinic.city);
  return normalizePhone(clinic.phone)
    || websiteDomain(clinic.website)
    || (normalizedName && normalizedCity ? `${normalizedName}:${normalizedCity}` : clinic.source_id);
}

function dedupeRejectionReason(clinic: ProspectClinic) {
  if (normalizePhone(clinic.phone)) return 'مكرر حسب الهاتف (القيمة مخفية)';
  if (websiteDomain(clinic.website)) return 'مكرر حسب نطاق الموقع';
  if (normalizeName(clinic.clinic_name) && normalizeName(clinic.city)) return 'مكرر حسب الاسم والمدينة';
  return 'مكرر حسب source_id';
}

function qualityRejectionReason(clinic: ProspectClinic) {
  const name = clinic.clinic_name.trim();
  if (!name) return 'اسم فارغ';
  if (/[\u0590-\u05FF]/.test(name)) return 'الاسم يحتوي أحرفاً عبرية';
  if (EXCLUDED_NAME_PATTERNS.some((pattern) => pattern.test(`${name} ${clinic.address ?? ''}`))) {
    return 'الاسم أو العنوان يطابق قائمة الاستبعاد العامة';
  }
  if (!clinic.phone && !clinic.email && !clinic.website) return 'لا توجد وسيلة تواصل';
  if (GENERIC_NAMES.has(name.toLocaleLowerCase('ar')) && !clinic.phone && !clinic.email && !clinic.website) {
    return 'اسم عام بلا وسيلة تواصل';
  }
  if (NON_DENTAL_NAME_PATTERN.test(name)) return 'التخصص ضمن قائمة الاستبعاد';

  const tags = clinic.metadata.tags ?? {};
  const sourceCategory = clinic.source === 'openstreetmap'
    && (tags.amenity === 'dentist' || tags['healthcare:speciality'] === 'dentistry');
  const foursquareCategories = (tags['foursquare:categories'] ?? '').split(',').map((category) => category.trim());
  const foursquareDentist = clinic.source === 'foursquare'
    && (foursquareCategories.includes(FOURSQUARE_DENTAL_CATEGORY_ID)
      || /dentist|dental|dentaire|orthodont|endodont|periodont/i.test(tags['foursquare:category_names'] ?? ''));
  const geoapifyDentist = clinic.source === 'geoapify'
    && clinic.metadata.categories?.includes('healthcare.dentist') === true;
  const hasDentalEvidence = sourceCategory || foursquareDentist || geoapifyDentist || DENTAL_NAME_PATTERN.test(name);

  return hasDentalEvidence
    ? 'رفض غير متوقع من فلتر الجودة'
    : 'لا يوجد دليل أسنان في الاسم أو فئة المصدر';
}

function ensureProvenance(clinic: ProspectClinic): ProspectClinic {
  return {
    ...clinic,
    source: clinic.source,
    source_id: clinic.source_id || `${clinic.source}:${normalizeName(clinic.clinic_name)}:${normalizeName(clinic.city)}`,
  };
}

function richnessScore(clinic: ProspectClinic) {
  return (clinic.phone ? 2 : 0)
    + (clinic.email ? 1 : 0)
    + (clinic.website ? 1 : 0)
    + (clinic.address ? 1 : 0)
    + (clinic.doctor_name ? 1 : 0);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown source error';
}

export function countryMatchesPhone(country: string, phone: string | null): boolean {
  if (!phone?.trim()) return true;

  const countryCode = country.trim().toUpperCase();
  const trimmedPhone = phone.trim();
  const isInternational = trimmedPhone.startsWith('+') || trimmedPhone.startsWith('00');
  const phoneDigits = trimmedPhone.replace(/\D/g, '');
  const internationalDigits = trimmedPhone.startsWith('+')
    ? phoneDigits
    : trimmedPhone.startsWith('00')
      ? phoneDigits.slice(2)
      : phoneDigits;

  // Palestinian mobile numbers are commonly published with +972/972 even
  // though libphonenumber-js identifies Palestine's canonical calling code as
  // +970. Preserve these numbers instead of treating the shared prefix as a
  // country mismatch.
  if (internationalDigits.startsWith('972') || (!isInternational && phoneDigits.startsWith('972'))) {
    return true;
  }

  if (ARAB_COUNTRIES.has(countryCode)
    && ((isInternational && internationalDigits.startsWith('1'))
      || (!isInternational && phoneDigits.length === 11 && phoneDigits.startsWith('1')))) {
    return false;
  }

  if (!isInternational) {
    const isNorthAmericanNationalFormat = /^\(?[2-9]\d{2}\)?[\s.-]*[2-9]\d{2}[\s.-]*\d{4}$/.test(trimmedPhone);
    if (isNorthAmericanNationalFormat && countryCode !== 'US' && countryCode !== 'CA') {
      return false;
    }
    return true;
  }

  const digits = trimmedPhone
    .replace(/^\+/, '')
    .replace(/^00/, '')
    .replace(/\D/g, '');
  const callingCode = KNOWN_CALLING_CODES.find((code) => digits.startsWith(code));
  if (!callingCode) return true;

  if (callingCode === '1') return countryCode === 'US' || countryCode === 'CA';
  if (callingCode === '44') return countryCode === 'UK' || countryCode === 'GB';

  const supportedCountry = countryCode === 'UK' ? 'GB' : countryCode;
  if (!isSupportedCountry(supportedCountry)) return false;
  return getCountryCallingCode(supportedCountry) === callingCode;
}

export async function fetchAllClinics(city: string, country: string): Promise<{
  clinics: ProspectClinic[];
  sources: SourceReport[];
}> {
  const jobs = [
    { name: 'Nominatim', run: () => searchClinics(city, country) as Promise<ProspectClinic[]> },
    { name: 'Foursquare', run: () => searchFoursquareClinicsGrid(city, country) },
    { name: 'Geoapify', run: () => searchGeoapifyClinics(city, country) },
  ];
  const settled = await Promise.allSettled(jobs.map((job) => job.run()));
  const rawSourceCounts = settled.map((result, index) => ({
    name: jobs[index].name,
    count: result.status === 'fulfilled' ? result.value.length : 0,
  }));
  const rawClinicCount = rawSourceCounts.reduce((total, source) => total + source.count, 0);
  console.log(
    `[ProspectDiagnostics] النتائج الخام قبل فلاتر التجميع: ${rawSourceCounts.map((source) => `${source.name}=${source.count}`).join(' | ')} | الإجمالي=${rawClinicCount}`,
  );

  const byKey = new Map<string, ProspectClinic>();
  const sources: SourceReport[] = [];
  const rejected: Array<{ clinic: ProspectClinic; reason: string }> = [];

  settled.forEach((result, index) => {
    const source = jobs[index];
    if (result.status === 'rejected') {
      sources.push({ name: source.name, count: 0, error: errorMessage(result.reason) });
      return;
    }
    sources.push({ name: source.name, count: result.value.length });
    for (const rawClinic of result.value) {
      const clinic = ensureProvenance(rawClinic);
      const key = dedupeKey(clinic);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, clinic);
      } else if (richnessScore(clinic) > richnessScore(existing)) {
        rejected.push({ clinic: existing, reason: dedupeRejectionReason(existing) });
        byKey.set(key, clinic);
      } else {
        rejected.push({ clinic, reason: dedupeRejectionReason(clinic) });
      }
    }
  });

  const deduplicatedClinics = Array.from(byKey.values());
  const phoneRejectedClinics = deduplicatedClinics.filter(
    (clinic) => !countryMatchesPhone(clinic.country, clinic.phone ?? null),
  );
  rejected.push(...phoneRejectedClinics.map((clinic) => ({
    clinic,
    reason: 'رقم الهاتف لا يطابق بلد العيادة',
  })));
  const phoneFilteredClinics = deduplicatedClinics.filter(
    (clinic) => countryMatchesPhone(clinic.country, clinic.phone ?? null),
  );
  sources.push({
    name: 'PhoneFilter',
    count: 0,
    filtered: deduplicatedClinics.length - phoneFilteredClinics.length,
  });

  const qualityRejectedClinics = phoneFilteredClinics.filter((clinic) => !isDentalRelevant(clinic));
  rejected.push(...qualityRejectedClinics.map((clinic) => ({
    clinic,
    reason: qualityRejectionReason(clinic),
  })));
  const relevantClinics = phoneFilteredClinics.filter(isDentalRelevant);
  sources.push({
    name: 'QualityFilter',
    count: 0,
    filtered: phoneFilteredClinics.length - relevantClinics.length,
  });

  const rejectionCounts = new Map<string, number>();
  for (const { clinic, reason } of rejected) {
    console.log(`[ProspectDiagnostics] ${clinic.clinic_name} | ${clinic.source} | ${reason}`);
    rejectionCounts.set(reason, (rejectionCounts.get(reason) ?? 0) + 1);
  }
  const rejectionSummary = Array.from(rejectionCounts, ([reason, count]) => `${reason}=${count}`).join(' | ');
  console.log(
    `[ProspectDiagnostics] الملخص: مقبول=${relevantClinics.length} | مرفوض=${rejected.length} | ${rejectionSummary || 'لا توجد حالات رفض'}`,
  );

  return { clinics: relevantClinics, sources };
}
