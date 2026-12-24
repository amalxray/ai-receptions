/** Convert a verified 24-hour clinic-local time into a readable Arabic label. */
export function formatArabicBookingTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /(\d{1,2}):([0-5]\d)/.exec(value);
  if (!match) return null;
  const hour = Number(match[1]);
  if (hour < 0 || hour > 23) return null;
  const period = hour < 12 ? 'صباحاً' : 'مساءً';
  const hour12 = hour % 12 || 12;
  return `${hour12}:${match[2]} ${period}`;
}
