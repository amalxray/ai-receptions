import { supabaseAdmin } from '@/lib/supabase/admin';
import { type KPI, type Period, withComparison } from './types';

type AppointmentRow = { status: string | null };
type UsageRow = { tokens_consumed: number | null };

export type UsageKpis = {
  patients: KPI;
  appointments: KPI;
  completionRate: KPI;
  cancellations: KPI;
  noShows: KPI;
  conversations: KPI;
  aiTokens: KPI;
};

type UsageRaw = {
  patients: number;
  appointments: number;
  completionRate: number | null;
  cancellations: number;
  noShows: number;
  conversations: number;
  aiTokens: number;
};

function percent(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}

export function calculateUsageRaw(
  patients: number,
  appointments: AppointmentRow[],
  conversations: number,
  aiTokens: number,
): UsageRaw {
  const completed = appointments.filter((row) => row.status === 'completed').length;
  return {
    patients,
    appointments: appointments.length,
    completionRate: percent(completed, appointments.length),
    cancellations: appointments.filter((row) => row.status === 'cancelled').length,
    noShows: appointments.filter((row) => row.status === 'no_show').length,
    conversations,
    aiTokens,
  };
}

export function buildUsageKpis(current: UsageRaw, previous: UsageRaw): UsageKpis {
  const count = (key: string, label: string, value: number, previousValue: number, unit: 'count' | 'tokens' = 'count'): KPI =>
    withComparison({ key, label, value, unit, source: 'usage' }, previousValue);

  return {
    patients: count('patients', 'New patients', current.patients, previous.patients),
    appointments: count('appointments', 'Appointments', current.appointments, previous.appointments),
    completionRate: withComparison(
      { key: 'appointment_completion_rate', label: 'Appointment completion rate', value: current.completionRate, unit: 'percent', source: 'usage' },
      previous.completionRate,
    ),
    cancellations: count('appointment_cancellations', 'Canceled appointments', current.cancellations, previous.cancellations),
    noShows: count('appointment_no_shows', 'No-show appointments', current.noShows, previous.noShows),
    conversations: count('conversations', 'Conversations', current.conversations, previous.conversations),
    aiTokens: count('ai_tokens', 'AI tokens consumed', current.aiTokens, previous.aiTokens, 'tokens'),
  };
}

async function loadUsageRaw(period: Period): Promise<UsageRaw> {
  const [patients, appointments, conversations, aiUsage] = await Promise.all([
    supabaseAdmin.from('patients').select('id', { count: 'exact', head: true }).gte('created_at', period.from).lte('created_at', period.to),
    supabaseAdmin.from('appointments').select('status').gte('appointment_date', period.from.slice(0, 10)).lte('appointment_date', period.to.slice(0, 10)),
    supabaseAdmin.from('conversations').select('id', { count: 'exact', head: true }).gte('created_at', period.from).lte('created_at', period.to),
    supabaseAdmin.from('ai_usage').select('tokens_consumed').gte('created_at', period.from).lte('created_at', period.to),
  ]);

  for (const [result, source] of [[patients, 'patients'], [appointments, 'appointments'], [conversations, 'conversations'], [aiUsage, 'ai usage']] as const) {
    if (result.error) throw new Error(`${source}: ${result.error.message}`);
  }

  const appointmentRows = (appointments.data ?? []) as AppointmentRow[];
  const tokens = ((aiUsage.data ?? []) as UsageRow[]).reduce((sum, row) => sum + Number(row.tokens_consumed ?? 0), 0);
  return calculateUsageRaw(patients.count ?? 0, appointmentRows, conversations.count ?? 0, tokens);
}

export async function getUsageKpis(period: Period, previousPeriod: Period): Promise<UsageKpis> {
  const [current, previous] = await Promise.all([loadUsageRaw(period), loadUsageRaw(previousPeriod)]);
  return buildUsageKpis(current, previous);
}
