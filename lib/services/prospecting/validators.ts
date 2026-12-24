import { isSupportedCountry, parsePhoneNumberFromString } from 'libphonenumber-js';

export type PhoneClassification = {
  isValid: boolean;
  country: string | null;
  reason?: 'invalid_format';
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

  if (!hasOnlyPhoneCharacters(cleaned)) return invalidPhone();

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
        return { isValid: true, country: 'PS' };
      }
    }

    return { isValid: true, country: parsed.country ?? null };
  }

  if (countryCode === 'PS' && cleaned.startsWith('01')) {
    const egyptianPhone = parsePhoneNumberFromString(cleaned, 'EG');
    if (egyptianPhone?.isValid()) return { isValid: true, country: 'EG' };
  }

  const parsedWithDefault = isSupportedCountry(countryCode)
    ? parsePhoneNumberFromString(cleaned, countryCode)
    : undefined;
  if (parsedWithDefault?.isValid()) {
    const parsedCountry = parsedWithDefault.country ?? countryCode;
    return { isValid: true, country: parsedCountry };
  }

  if (cleaned.length === 10 && isDigits(cleaned)) {
    const northAmericanPhone = parsePhoneNumberFromString(`+1${cleaned}`);
    if (northAmericanPhone?.isValid() && northAmericanPhone.country) {
      return { isValid: true, country: northAmericanPhone.country };
    }
  }

  if (cleaned.length > 10 && isDigits(cleaned)) {
    const internationalPhone = parsePhoneNumberFromString(`+${cleaned}`);
    if (internationalPhone?.isValid()) {
      return { isValid: true, country: internationalPhone.country ?? null };
    }
  }

  return invalidPhone();
}
