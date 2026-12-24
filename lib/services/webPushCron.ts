import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { sendReminderToPatient } from '@/lib/services/webPush';

const DEFAULT_REMINDER_HOURS = 24;
const CRON_WINDOW_MINUTES = 15;
const ELIGIBLE_STATUSES = ['scheduled', 'confirmed', 'pending', 'tentative'];

export type WebPushCronResult = {
  clinics: number;
  appointments: number;
  skipped: number;
};

/**
 * Sends patient-specific Web Push reminders independently of Email/SMS/WhatsApp/
 * Telegram queue rows. A successful/gone/skipped audit row makes the operation
 * idempotent for the appointment; failed sends remain eligible for a later run.
 */
export async function processWebPushReminders(params: { now?: Date; limit?: number } = {}): Promise<WebPushCronResult> {
  const now = params.now ?? new Date();
  const limit = params.limit ?? 50;
  const { data: settingsRows, error: settingsError } = await supabaseAdmin
    .from('clinic_communication_settings')
    .select('clinic_id, web_push_enabled, web_push_reminder_hours_before')
    .eq('web_push_enabled', true);
  if (settingsError) throw settingsError;

  let appointments = 0;
  let skipped = 0;
  for (const settings of settingsRows ?? []) {
    const hours = Number(settings.web_push_reminder_hours_before ?? DEFAULT_REMINDER_HOURS);
    const reminderHours = Number.isFinite(hours) && hours > 0 ? hours : DEFAULT_REMINDER_HOURS;
    const target = now.getTime() + reminderHours * 60 * 60 * 1000;
    const from = new Date(target - CRON_WINDOW_MINUTES * 60 * 1000).toISOString();
    const to = new Date(target).toISOString();
    const { data: dueAppointments, error: appointmentsError } = await supabaseAdmin
      .from('appointments')
      .select('id, clinic_id, patient_id, scheduled_at, service')
      .eq('clinic_id', settings.clinic_id)
      .in('status', ELIGIBLE_STATUSES)
      .not('patient_id', 'is', null)
      .gte('scheduled_at', from)
      .lt('scheduled_at', to)
      .order('scheduled_at', { ascending: true })
      .limit(limit);
    if (appointmentsError) throw appointmentsError;

    for (const appointment of dueAppointments ?? []) {
      if (!appointment.patient_id) continue;
      const { data: prior, error: priorError } = await supabaseAdmin
        .from('web_push_delivery_log')
        .select('id')
        .eq('clinic_id', appointment.clinic_id)
        .eq('appointment_id', appointment.id)
        .eq('channel', 'web_push')
        .in('status', ['sent', 'gone', 'skipped'])
        .limit(1)
        .maybeSingle();
      if (priorError) throw priorError;
      if (prior) {
        skipped += 1;
        continue;
      }

      await sendReminderToPatient(appointment.patient_id, appointment);
      appointments += 1;
    }
  }

  const result = { clinics: settingsRows?.length ?? 0, appointments, skipped };
  logEvent('web_push_reminders_processed', result);
  return result;
}
