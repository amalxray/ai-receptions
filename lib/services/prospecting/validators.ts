import { isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js';

export type PhoneClassification = {
  isValid: boolean;
  country: string | null;
  reason?: 'invalid_format' | 'country_mismatch' | 'israeli_mobile';
};

function isDigits(value: string): boolean {
  if (!value.length) return false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value.charAt(index);
    if (character < '0' || character > '9') return false;
  }
  return true;
}

function hasOnlyPhoneCharacters(value: string): boolean {
  if (!value.length) return false;
  for (let index = 0; index < value.length; index += 1) {
    const character = value.charAt(index);
    if (character === '+' && index === 0) continue;
    if (character < '0' || character > '9') return false;
  }
  return true;
}

function invalidPhone(): PhoneClassification {
  return { isValid: false, country: null, reason: 'invalid_format' };
}

export function classifyPhone(phone: string, prospectCountry: string): PhoneClassification {
  const cleaned = phone
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[\s\-().]/g, '');
  const countryCode = prospectCountry.trim().toUpperCase();

  if (!hasOnlyPhoneCharacters(cleaned) || !isSupportedCountry(countryCode)) return invalidPhone();

  const hasBarePalestinianCallingCode = cleaned.startsWith('970') || cleaned.startsWith('972');
  const hasInternationalPrefix = cleaned.startsWith('+') || cleaned.startsWith('00') || hasBarePalestinianCallingCode;
  if (hasInternationalPrefix) {
    const international = cleaned.startsWith('00')
      ? `+${cleaned.slice(2)}`
      : cleaned.startsWith('+')
        ? cleaned
        : `+${cleaned}`;
    const parsed = parsePhoneNumberFromString(international);
    if (!parsed?.isValid()) return invalidPhone();

    if (parsed.country === 'IL') {
      if (parsed.nationalNumber.startsWith('59') || parsed.nationalNumber.startsWith('56')) {
        return countryCode === 'PS'
          ? { isValid: true, country: 'PS' }
          : { isValid: false, country: 'PS', reason: 'country_mismatch' };
      }
      return { isValid: false, country: 'IL', reason: 'israeli_mobile' };
    }

    if (parsed.country === countryCode) return { isValid: true, country: parsed.country };
    return { isValid: false, country: parsed.country ?? null, reason: 'country_mismatch' };
  }

  // Egyptian mobile numbers without +20 overlap with the permissive PS plan.
  if (countryCode === 'PS' && cleaned.startsWith('01')) {
    const egyptianPhone = parsePhoneNumberFromString(cleaned, 'EG');
    if (egyptianPhone?.isValid()) {
      return { isValid: false, country: 'EG', reason: 'country_mismatch' };
    }
  }

  const parsedWithDefault = parsePhoneNumberFromString(cleaned, countryCode);
  if (parsedWithDefault?.isValid()) {
    const parsedCountry = parsedWithDefault.country ?? countryCode;
    return parsedCountry === countryCode
      ? { isValid: true, country: parsedCountry }
      : { isValid: false, country: parsedCountry, reason: 'country_mismatch' };
  }

  if (cleaned.length === 10 && isDigits(cleaned)) {
    const northAmericanPhone = parsePhoneNumberFromString(`+1${cleaned}`);
    if (northAmericanPhone?.isValid() && northAmericanPhone.country) {
      return { isValid: false, country: northAmericanPhone.country, reason: 'country_mismatch' };
    }
  }

  return invalidPhone();
}
