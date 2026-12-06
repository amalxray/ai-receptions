export type NoShowRiskAppointment = {
  appointment_date?: string | null;
  appointment_time?: string | null;
  scheduled_at?: string | null;
  created_at?: string | null;
};

export type NoShowPatientHistoryItem = {
  status: string | null;
  appointment_date?: string | null;
  scheduled_at?: string | null;
};

export type NoShowRisk = {
  score: number;
  level: 'low' | 'medium' | 'high';
  reasons: string[];
};

function parseDate(value?: string | null): string | null {
  if (!value) return null;
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const timestamp = Date.parse(`${date}T00:00:00.000Z`);
  return Number.isNaN(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== date
    ? null
    : date;
}

function parseTime(value?: string | null): { hour: number; minute: number } | null {
  const match = value?.match(/^([01]\d|2[0-3]):([0-5]\d)(?::|$)/);
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null;
}

function parseInstant(value?: string | null): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : timestamp;
}

function getAppointmentInstant(appointment: NoShowRiskAppointment): number | null {
  const scheduledAt = parseInstant(appointment.scheduled_at);
  if (scheduledAt !== null) return scheduledAt;

  const date = parseDate(appointment.appointment_date);
  const time = parseTime(appointment.appointment_time);
  if (!date || !time) return null;
  return Date.parse(`${date}T${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}:00.000Z`);
}

function isPriorAppointment(
  historyItem: NoShowPatientHistoryItem,
  appointmentDate: string | null,
  appointmentInstant: number | null,
): boolean {
  const historyInstant = parseInstant(historyItem.scheduled_at);
  if (historyInstant !== null && appointmentInstant !== null) {
    return historyInstant < appointmentInstant;
  }

  const historyDate = parseDate(historyItem.appointment_date) ?? parseDate(historyItem.scheduled_at);
  return Boolean(historyDate && appointmentDate && historyDate < appointmentDate);
}

/**
 * Produces a transparent heuristic score, not a calibrated probability.
 * Week boundaries follow the dashboard's Monday-first calendar.
 */
export function calculateNoShowRisk(
  appointment: NoShowRiskAppointment,
  patientHistory: readonly NoShowPatientHistoryItem[],
): NoShowRisk {
  let score = 0;
  const reasons: string[] = [];
  const appointmentDate = parseDate(appointment.appointment_date) ?? parseDate(appointment.scheduled_at);
  const appointmentInstant = getAppointmentInstant(appointment);
  const history = patientHistory.filter((item) => isPriorAppointment(item, appointmentDate, appointmentInstant));
  const noShows = history.filter((item) => item.status?.trim().toLowerCase() === 'no_show').length;
  const cancellations = history.filter((item) => ['cancelled', 'canceled'].includes(item.status?.trim().toLowerCase() ?? '')).length;

  if (noShows > 0) {
    score += Math.min(noShows, 2) * 20;
    reasons.push(`لدى المريض ${noShows} حالات عدم حضور سابقة`);
  }
  if (cancellations > 0) {
    score += Math.min(cancellations, 3) * 5;
    reasons.push(`لدى المريض ${cancellations} إلغاءات سابقة`);
  }

  const appointmentTime = parseTime(appointment.appointment_time)
    ?? (appointment.scheduled_at && appointmentInstant !== null
      ? {
          hour: new Date(appointmentInstant).getUTCHours(),
          minute: new Date(appointmentInstant).getUTCMinutes(),
        }
      : null);
  if (appointmentTime && appointmentTime.hour < 12) {
    score += 5;
    reasons.push('الموعد في الفترة الصباحية');
  } else if (appointmentTime && appointmentTime.hour >= 17) {
    score += 10;
    reasons.push('الموعد في الفترة المسائية');
  }

  if (appointmentDate) {
    const weekday = new Date(`${appointmentDate}T00:00:00.000Z`).getUTCDay();
    if (weekday === 1 || weekday === 0) {
      score += 5;
      reasons.push(weekday === 1 ? 'الموعد في بداية الأسبوع' : 'الموعد في نهاية الأسبوع');
    }
  }

  const createdAt = parseInstant(appointment.created_at);
  if (createdAt !== null && appointmentInstant !== null) {
    const daysInAdvance = (appointmentInstant - createdAt) / 86_400_000;
    if (daysInAdvance >= 14) {
      score += 10;
      reasons.push('تم حجز الموعد قبل أكثر من أسبوعين');
    } else if (daysInAdvance >= 7) {
      score += 5;
      reasons.push('تم حجز الموعد قبل أسبوع أو أكثر');
    }
  }

  const boundedScore = Math.min(100, score);
  return {
    score: boundedScore,
    level: boundedScore >= 60 ? 'high' : boundedScore >= 30 ? 'medium' : 'low',
    reasons,
  };
}
