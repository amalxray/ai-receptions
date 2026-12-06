import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { type KPI, type Period, withComparison } from './types';

type AppointmentRow = { status: string | null };
type UsageRow = { total_tokens: number | null };
type UsageQueryResponse<T> = {
  data: T | null;
  count?: number | null;
  error: { message: string } | null;
};
type LoadedUsageQuery<T> = {
  data: T | null;
  count: number | null;
  failed: boolean;
};

export type UsageKpis = {
  patients: KPI;
  appointments: KPI;
  completionRate: KPI;
  cancellations: KPI;
  noShows: KPI;
  conversations: KPI;
  aiTokens: KPI;
  errors: string[];
};

type UsageRaw = {
  patients: number | null;
  appointments: number | null;
  completionRate: number | null;
  cancellations: number | null;
  noShows: number | null;
  conversations: number | null;
  aiTokens: number | null;
};

function percent(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}

export function calculateUsageRaw(
  patients: number | null,
  appointments: AppointmentRow[] | null,
  conversations: number | null,
  aiTokens: number | null,
): UsageRaw {
  const completed = appointments?.filter((row) => row.status === 'completed').length ?? 0;
  return {
    patients,
    appointments: appointments?.length ?? null,
    completionRate: appointments ? percent(completed, appointments.length) : null,
    cancellations: appointments?.filter((row) => row.status === 'cancelled').length ?? null,
    noShows: appointments?.filter((row) => row.status === 'no_show').length ?? null,
    conversations,
    aiTokens,
  };
}

export function buildUsageKpis(current: UsageRaw, previous: UsageRaw): UsageKpis {
  const count = (key: string, label: string, value: number | null, previousValue: number | null, unit: 'count' | 'tokens' = 'count'): KPI =>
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
    errors: [],
  };
}

async function loadUsageQuery<T>(
  source: string,
  query: PromiseLike<UsageQueryResponse<T>>,
): Promise<LoadedUsageQuery<T>> {
  try {
    const result = await query;
    if (result.error) {
      logEvent('admin_analytics_usage_query_failed', { source, error: result.error.message }, 'error');
      return { data: null, count: null, failed: true };
    }
    return { data: result.data, count: result.count ?? null, failed: false };
  } catch (error) {
    logEvent('admin_analytics_usage_query_failed', {
      source,
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    return { data: null, count: null, failed: true };
  }
}

async function loadUsageRaw(period: Period): Promise<{ raw: UsageRaw; errors: string[] }> {
  const [patients, appointments, conversations, aiUsage] = await Promise.all([
    loadUsageQuery('patients', supabaseAdmin.from('patients').select('id', { count: 'exact', head: true }).gte('created_at', period.from).lte('created_at', period.to)),
    loadUsageQuery('appointments', supabaseAdmin.from('appointments').select('status').gte('appointment_date', period.from.slice(0, 10)).lte('appointment_date', period.to.slice(0, 10))),
    loadUsageQuery('conversations', supabaseAdmin.from('conversations').select('id', { count: 'exact', head: true }).gte('created_at', period.from).lte('created_at', period.to)),
    loadUsageQuery('ai usage', supabaseAdmin.from('ai_usage').select('total_tokens').gte('created_at', period.from).lte('created_at', period.to)),
  ]);

  const appointmentRows = appointments.failed ? null : (appointments.data ?? []) as AppointmentRow[];
  const usageRows = aiUsage.failed ? null : (aiUsage.data ?? []) as UsageRow[];
  return {
    raw: calculateUsageRaw(
      patients.failed ? null : patients.count ?? 0,
      appointmentRows,
      conversations.failed ? null : conversations.count ?? 0,
      usageRows ? usageRows.reduce((sum, row) => sum + Number(row.total_tokens ?? 0), 0) : aiUsage.failed ? null : 0,
    ),
    errors: [
      ...(patients.failed ? ['patients'] : []),
      ...(appointments.failed ? ['appointments'] : []),
      ...(conversations.failed ? ['conversations'] : []),
      ...(aiUsage.failed ? ['ai usage'] : []),
    ],
  };
}

export async function getUsageKpis(period: Period, previousPeriod: Period): Promise<UsageKpis> {
  const [current, previous] = await Promise.all([loadUsageRaw(period), loadUsageRaw(previousPeriod)]);
  return {
    ...buildUsageKpis(current.raw, previous.raw),
    errors: Array.from(new Set([...current.errors, ...previous.errors])),
  };
}
