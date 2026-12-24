import { supabaseAdmin } from '@/lib/supabase/admin';
import { type KPI, type Period, withComparison } from './types';

type CountResult = { count: number | null; error: { message: string } | null };
type RowResult<T> = { data: T[] | null; error: { message: string } | null };

export type PlatformKpis = {
  activeClinics: KPI;
  newClinics: KPI;
  activeSubscriptions: KPI;
  trialSubscriptions: KPI;
  canceledSubscriptions: KPI;
  subscriptionConversionRate: KPI;
};

type PlatformRaw = {
  activeClinics: number;
  newClinics: number;
  activeSubscriptions: number;
  trialSubscriptions: number;
  canceledSubscriptions: number;
  conversionRate: number | null;
};

function throwOnError(result: { error: { message: string } | null }, source: string): void {
  if (result.error) throw new Error(`${source}: ${result.error.message}`);
}

export function calculateSubscriptionConversionRate(active: number, trialing: number): number | null {
  const denominator = active + trialing;
  return denominator > 0 ? Math.round((active / denominator) * 1000) / 10 : null;
}

export function buildPlatformKpis(current: PlatformRaw, previous: PlatformRaw): PlatformKpis {
  const base = (key: string, label: string, value: number | null, previousValue: number | null): KPI =>
    withComparison({ key, label, value, unit: 'count', source: 'platform' }, previousValue);

  return {
    activeClinics: base('active_clinics', 'Active clinics', current.activeClinics, previous.activeClinics),
    newClinics: base('new_clinics', 'New clinics', current.newClinics, previous.newClinics),
    activeSubscriptions: base(
      'active_subscriptions',
      'Active subscriptions',
      current.activeSubscriptions,
      previous.activeSubscriptions,
    ),
    trialSubscriptions: base(
      'trial_subscriptions',
      'Trial subscriptions',
      current.trialSubscriptions,
      previous.trialSubscriptions,
    ),
    canceledSubscriptions: base(
      'canceled_subscriptions',
      'Canceled subscriptions',
      current.canceledSubscriptions,
      previous.canceledSubscriptions,
    ),
    subscriptionConversionRate: withComparison(
      {
        key: 'subscription_conversion_rate',
        label: 'Subscription conversion proxy',
        value: current.conversionRate,
        unit: 'percent',
        source: 'platform',
      },
      previous.conversionRate,
    ),
  };
}

async function loadPlatformRaw(period: Period): Promise<PlatformRaw> {
  const [clinics, newClinics, subscriptions] = await Promise.all([
    supabaseAdmin.from('clinics').select('id', { count: 'exact', head: true }).is('deleted_at', null),
    supabaseAdmin
      .from('clinics')
      .select('id', { count: 'exact', head: true })
      .is('deleted_at', null)
      .gte('created_at', period.from)
      .lte('created_at', period.to),
    supabaseAdmin.from('subscriptions').select('status').is('deleted_at', null),
  ]);

  throwOnError(clinics, 'clinics');
  throwOnError(newClinics, 'new clinics');
  throwOnError(subscriptions, 'subscriptions');

  const statuses = ((subscriptions as RowResult<{ status: string | null }>).data ?? []).map((row) => row.status);
  const activeSubscriptions = statuses.filter((status) => status === 'active').length;
  const trialSubscriptions = statuses.filter((status) => status === 'trialing').length;
  const canceledSubscriptions = statuses.filter((status) => status === 'canceled' || status === 'expired').length;

  return {
    activeClinics: (clinics as CountResult).count ?? 0,
    newClinics: (newClinics as CountResult).count ?? 0,
    activeSubscriptions,
    trialSubscriptions,
    canceledSubscriptions,
    conversionRate: calculateSubscriptionConversionRate(activeSubscriptions, trialSubscriptions),
  };
}

export async function getPlatformKpis(period: Period, previousPeriod: Period): Promise<PlatformKpis> {
  const [current, previous] = await Promise.all([loadPlatformRaw(period), loadPlatformRaw(previousPeriod)]);
  return buildPlatformKpis(current, previous);
}
