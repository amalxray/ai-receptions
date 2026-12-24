import { isSupportedCountry, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js';

export const WHATSAPP_COUNTRY_CALLING_CODES: Record<string, string> = {
  PS: '970',
  JO: '962',
  SA: '966',
  AE: '971',
  KW: '965',
  QA: '974',
  BH: '973',
  OM: '968',
  EG: '20',
  LB: '961',
  SY: '963',
  IQ: '964',
  YE: '967',
  SD: '249',
  LY: '218',
  TN: '216',
  DZ: '213',
  MA: '212',
  US: '1',
  CA: '1',
  GB: '44',
  UK: '44',
  DE: '49',
  FR: '33',
  CN: '86',
  RU: '7',
  TR: '90',
};

export type WhatsAppPhoneWarning = 'no-phone' | 'invalid-phone';

export function getWhatsAppPhoneWarning(
  phone: string | null | undefined,
  country: string,
): WhatsAppPhoneWarning | null {
  const trimmedPhone = phone?.trim();
  if (!trimmedPhone) return 'no-phone';

  const countryCode = country.trim().toUpperCase();
  const defaultCallingCode = WHATSAPP_COUNTRY_CALLING_CODES[countryCode] ?? '';
  return normalizePhoneForWhatsApp(trimmedPhone, defaultCallingCode, countryCode)
    ? null
    : 'invalid-phone';
}

function isCountryCode(value: string): value is CountryCode {
  return isSupportedCountry(value);
}

function defaultRegionForCallingCode(callingCode: string, country?: string): CountryCode | undefined {
  const normalizedCountry = country?.trim().toUpperCase();
  if (normalizedCountry && isCountryCode(normalizedCountry)) return normalizedCountry;

  const normalizedCallingCode = callingCode.replace(/\D/g, '');
  const region = Object.entries(WHATSAPP_COUNTRY_CALLING_CODES)
    .find(([, code]) => code === normalizedCallingCode)?.[0];
  return region && isCountryCode(region) ? region : undefined;
}

/**
 * Converts a valid phone number into wa.me-compatible digits.
 */
export function normalizePhoneForWhatsApp(
  phone?: string | null,
  defaultCountryCode = '970',
  defaultCountry?: string,
): string | null {
  const trimmedPhone = phone?.trim();
  if (!trimmedPhone) return null;

  const cleaned = trimmedPhone
    // RTL phone values can contain invisible bidi isolates around the digits.
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\s\-().]/g, '');
  if (!/^(?:\+|00)?\d+$/.test(cleaned)) return null;

  const international = cleaned.startsWith('00') ? `+${cleaned.slice(2)}` : cleaned;
  const region = international.startsWith('+')
    ? undefined
    : defaultRegionForCallingCode(defaultCountryCode, defaultCountry);
  const parsed = parsePhoneNumberFromString(international, region);
  if (parsed?.isValid()) return parsed.number.slice(1);

  if (/^\d{10}$/.test(cleaned)) {
    const northAmericanPhone = parsePhoneNumberFromString(`+1${cleaned}`);
    if (northAmericanPhone?.isValid()) return northAmericanPhone.number.slice(1);
  }

  if (cleaned.length > 10 && /^\d+$/.test(cleaned)) {
    const internationalPhone = parsePhoneNumberFromString(`+${cleaned}`);
    if (internationalPhone?.isValid()) return internationalPhone.number.slice(1);
  }

  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length >= 8 && digitsOnly.length <= 15) {
    return digitsOnly;
  }

  return null;
}

export function normalizePhoneToInternational(
  phone: string | null | undefined,
  country: string,
): string | null {
  const countryCode = WHATSAPP_COUNTRY_CALLING_CODES[country.trim().toUpperCase()] ?? '';
  const normalized = normalizePhoneForWhatsApp(phone, countryCode, country);
  return normalized ? `+${normalized}` : null;
}

export function buildWhatsAppHref(
  phone: string | null | undefined,
  message: string,
  defaultCountryCode = '970',
): string | null {
  const target = normalizePhoneForWhatsApp(phone, defaultCountryCode);
  if (!target) return null;
  const text = message.trim();
  return text ? `https://wa.me/${target}?text=${encodeURIComponent(text)}` : `https://wa.me/${target}`;
}

/** Returns a safe WhatsApp link for a saved phone number or supported URL. */
export function buildPublicWhatsAppHref(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  if (/^https:\/\/(?:wa\.me|api\.whatsapp\.com)\//i.test(trimmed)) return trimmed;

  const phone = normalizePhoneForWhatsApp(trimmed);
  return phone ? `https://wa.me/${phone}` : null;
}
