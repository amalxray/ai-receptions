import { normalizeTime, zonedParts } from './clinicClock';

/**
 * Booking routes currently store the clinic-local slot clock in the UTC-shaped
 * `scheduled_at` value. Compare that clock with the clinic's local current time.
 */
export function isClinicAppointmentInFuture(params: {
  appointmentDate: string;
  scheduledAt: string | null | undefined;
  timezone: string;
  now?: Date;
}): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.appointmentDate) || !params.scheduledAt) return false;

  const scheduledTime = normalizeTime(
    params.scheduledAt.includes('T') ? params.scheduledAt.slice(11, 16) : params.scheduledAt
  );
  if (!scheduledTime) return false;

  const now = zonedParts(params.now ?? new Date(), params.timezone);
  return `${params.appointmentDate}T${scheduledTime}` > `${now.date}T${now.time}`;
}
