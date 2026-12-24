import { supabaseAdmin } from '@/lib/supabase/admin';
import { getPlatformKpis } from './platformKpis';
import { getProspectingKpis } from './prospectingKpis';
import { getUsageKpis } from './usageKpis';
import {
  type AnalyticsReport,
  type DateRange,
  type KPI,
  type KpiSection,
  type Period,
  withComparison,
} from './types';

export function previousPeriod(period: Period): Period {
  const from = new Date(period.from).getTime();
  const to = new Date(period.to).getTime();
  const duration = to - from;
  return {
    from: new Date(from - duration).toISOString(),
    to: new Date(from).toISOString(),
  };
}

async function loadSupplementalKpis(period: Period, previous: Period): Promise<KPI[]> {
  const [members, payments, previousPayments] = await Promise.all([
    supabaseAdmin.from('clinic_users').select('id', { count: 'exact', head: true }).is('deleted_at', null),
    loadNetPayments(period),
    loadNetPayments(previous),
  ]);

  if (members.error) throw new Error(`members: ${members.error.message}`);

  return [
    withComparison(
      {
        key: 'members',
        label: 'Members',
        value: members.count ?? 0,
        unit: 'count',
        source: 'clinic_users',
      },
      null,
    ),
    withComparison(
      {
        key: 'net_payments',
        label: 'Net payments',
        value: payments,
        unit: 'currency',
        source: 'clinic_payments',
      },
      previousPayments,
    ),
  ];
}

async function loadNetPayments(period: Period): Promise<number> {
  const { data, error } = await supabaseAdmin
    .from('clinic_payments')
    .select('direction, amount')
    .eq('status', 'recorded')
    .is('voided_at', null)
    .gte('created_at', period.from)
    .lte('created_at', period.to);
  if (error) throw new Error(`payments: ${error.message}`);

  return ((data ?? []) as Array<{ direction: string; amount: number | string }>).reduce(
    (total, payment) => total + (payment.direction === 'refund' ? -Number(payment.amount) : Number(payment.amount)),
    0,
  );
}

export async function buildAnalyticsReport(period: DateRange): Promise<AnalyticsReport> {
  const previous = previousPeriod(period);
  const [platform, prospecting, usage, supplemental] = await Promise.all([
    getPlatformKpis(period, previous),
    getProspectingKpis(period, previous),
    getUsageKpis(period, previous),
    loadSupplementalKpis(period, previous),
  ]);
  const { errors: usageErrors, ...usageMetrics } = usage;

  const sections: KpiSection[] = [
    { key: 'platform', label: 'Platform', kpis: [...Object.values(platform), ...supplemental] },
    { key: 'prospecting', label: 'Prospecting', kpis: Object.values(prospecting) },
    { key: 'usage', label: 'Usage', kpis: Object.values(usageMetrics) },
  ];

  return {
    generatedAt: new Date().toISOString(),
    period,
    previousPeriod: previous,
    sections,
    ...(usageErrors.length > 0 ? { warnings: usageErrors } : {}),
  };
}
