import { describe, expect, it } from 'vitest';
import { classifyPhone } from '@/lib/services/prospecting/validators';

describe('classifyPhone', () => {
  it.each([
    ['+972 59-762-0096', true, 'PS', undefined],
    ['+972 56-123-4567', true, 'PS', undefined],
    ['+972 52-123-4567', false, 'IL', 'israeli_mobile'],
    ['+972 54-123-4567', false, 'IL', 'israeli_mobile'],
    ['00972597977111', true, 'PS', undefined],
    ['059-569-9641', true, 'PS', undefined],
    ['+970 59-569-9641', true, 'PS', undefined],
    ['519-740-3884', false, 'CA', 'country_mismatch'],
    ['01006913000', false, 'EG', 'country_mismatch'],
  ] as const)('classifies %s for Palestinian prospects', (phone, isValid, country, reason) => {
    expect(classifyPhone(phone, 'PS')).toEqual({
      isValid,
      country,
      ...(reason ? { reason } : {}),
    });
  });
});
