import { describe, expect, it } from 'vitest';
import { classifyPhone } from '@/lib/services/prospecting/validators';

describe('classifyPhone', () => {
  it.each([
    ['+972 59-762-0096', true, 'PS', undefined],
    ['+972 56-123-4567', true, 'PS', undefined],
    ['+972 52-123-4567', true, 'IL', undefined],
    ['+972 54-123-4567', true, 'IL', undefined],
    ['00972597977111', true, 'PS', undefined],
    ['059-569-9641', true, 'PS', undefined],
    ['+970 59-569-9641', true, 'PS', undefined],
    ['519-740-3884', true, 'CA', undefined],
    ['01006913000', true, 'EG', undefined],
  ] as const)('classifies %s for Palestinian prospects', (phone, isValid, country, reason) => {
    expect(classifyPhone(phone, 'PS')).toEqual({
      isValid,
      country,
      ...(reason ? { reason } : {}),
    });
  });

  it('accepts a valid phone from another country for any prospect region', () => {
    expect(classifyPhone('+1 519-740-3884', 'PS')).toMatchObject({
      isValid: true,
      country: 'CA',
    });
  });

  it('continues to reject values that are not valid phone numbers', () => {
    expect(classifyPhone('not a phone', 'PS')).toEqual({
      isValid: false,
      country: null,
      reason: 'invalid_format',
    });
  });
});
