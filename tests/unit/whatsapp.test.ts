import { describe, expect, it } from 'vitest';
import { getWhatsAppPhoneWarning, normalizePhoneForWhatsApp } from '@/lib/utils/whatsapp';

describe('getWhatsAppPhoneWarning', () => {
  it('only warns when a phone is missing or invalid', () => {
    expect(getWhatsAppPhoneWarning(null, 'JO')).toBe('no-phone');
    expect(getWhatsAppPhoneWarning('not a phone', 'JO')).toBe('invalid-phone');
  });

  it('allows valid international numbers regardless of prospect country', () => {
    expect(getWhatsAppPhoneWarning('+972 59 123 4567', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('+972 52 123 4567', 'PS')).toBeNull();
    expect(getWhatsAppPhoneWarning('+1-646-484-0197', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('+44 20 7946 0100', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('+49 30 123456', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('+33 1 23 45 67 89', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('+86 10 1234 5678', 'JO')).toBeNull();
  });

  it('allows matching international and local numbers', () => {
    expect(getWhatsAppPhoneWarning('+962 79 123 4567', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('+970 59 123 4567', 'PS')).toBeNull();
    expect(getWhatsAppPhoneWarning('+966 55 123 4567', 'SA')).toBeNull();
    expect(getWhatsAppPhoneWarning('+971 50 123 4567', 'AE')).toBeNull();
    expect(getWhatsAppPhoneWarning('+20 2 5555 0100', 'EG')).toBeNull();
    expect(getWhatsAppPhoneWarning('0791234567', 'JO')).toBeNull();
    expect(getWhatsAppPhoneWarning('0591234567', 'PS')).toBeNull();
  });

  it('normalizes valid national numbers using the prospect region', () => {
    expect(normalizePhoneForWhatsApp('519-740-3884', '1', 'CA')).toBe('15197403884');
    expect(normalizePhoneForWhatsApp('519-740-3884', '', 'PS')).toBe('15197403884');
    expect(normalizePhoneForWhatsApp('059-762-0096', '970', 'PS')).toBe('970597620096');
  });
});
