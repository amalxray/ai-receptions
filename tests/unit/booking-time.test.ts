import { describe, expect, it } from 'vitest';
import { formatArabicBookingTime } from '@/lib/ai/bookingTime';

describe('formatArabicBookingTime', () => {
  it('formats 19:30 as evening, not morning', () => {
    expect(formatArabicBookingTime('2026-11-30T19:30:00')).toBe('7:30 مساءً');
  });

  it('formats morning, noon, and midnight correctly', () => {
    expect(formatArabicBookingTime('09:05')).toBe('9:05 صباحاً');
    expect(formatArabicBookingTime('12:00')).toBe('12:00 مساءً');
    expect(formatArabicBookingTime('00:15')).toBe('12:15 صباحاً');
  });
});
