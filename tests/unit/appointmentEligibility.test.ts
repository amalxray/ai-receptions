import { describe, expect, it } from 'vitest';
import { isClinicAppointmentInFuture } from '@/lib/services/appointmentEligibility';

describe('isClinicAppointmentInFuture', () => {
  const now = new Date('2030-01-01T08:00:00.000Z');

  it('compares the stored clinic-local slot with the clinic local clock', () => {
    expect(isClinicAppointmentInFuture({
      appointmentDate: '2030-01-01',
      scheduledAt: '2030-01-01T10:30:00.000Z',
      timezone: 'Asia/Hebron',
      now,
    })).toBe(true);

    expect(isClinicAppointmentInFuture({
      appointmentDate: '2030-01-01',
      scheduledAt: '2030-01-01T09:30:00.000Z',
      timezone: 'Asia/Hebron',
      now,
    })).toBe(false);
  });

  it('rejects appointments without a parseable scheduled time', () => {
    expect(isClinicAppointmentInFuture({
      appointmentDate: '2030-01-02',
      scheduledAt: null,
      timezone: 'Asia/Hebron',
      now,
    })).toBe(false);
  });
});
