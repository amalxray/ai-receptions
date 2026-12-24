'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useClinicContext } from '@/lib/useClinicContext';
import { fetchClinicDashboardResource, type DashboardSubscriptionData } from '@/lib/dashboard/dashboardData';
import { tenantDashboardUrl } from '@/lib/services/dashboardPaths';

const PLAN_NAMES_AR: Record<string, string> = {
  solo_39: 'طبيب',
  clinic_69: 'عيادة',
  center_119: 'مركز',
};

const SubscriptionExpiredContext = createContext<boolean | null>(null);

export function useSubscriptionExpired(): boolean | null {
  return useContext(SubscriptionExpiredContext);
}

export default function SubscriptionBanner({ children }: { children: React.ReactNode }) {
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const { clinicId, clinicSlug, authHeaders, loading } = useClinicContext();
  const [data, setData] = useState<DashboardSubscriptionData | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (loading || !clinicId) return;
    let cancelled = false;

    void (async () => {
      try {
        const result = await fetchClinicDashboardResource<DashboardSubscriptionData>(
          clinicId,
          'subscription',
          authHeaders
        );
        if (!cancelled) setData(result);
      } catch {
        // The banner is informative; a transient read failure must not affect
        // dashboard navigation or clinic operations.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authHeaders, clinicId, loading]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const subscription = data?.subscription;
  const status = subscription?.status;
  const trialEnd = subscription?.trial_end ? new Date(subscription.trial_end).getTime() : NaN;
  const expired = status === 'expired' || (status === 'trialing' && Number.isFinite(trialEnd) && trialEnd <= now);
  const upgradeHref = clinicSlug
    ? `${tenantDashboardUrl(clinicSlug, 'subscription')}?upgrade=1`
    : '/dashboard/subscription?upgrade=1';

  const planName = locale === 'en'
    ? ({ solo_39: t('subscription.doctor'), clinic_69: t('subscription.clinic'), center_119: t('subscription.center') }[data?.plan?.id ?? ''] ?? data?.plan?.name ?? t('subscription.currentPlan'))
    : data?.plan?.name || PLAN_NAMES_AR[data?.plan?.id ?? ''] || t('subscription.currentPlan');

  return (
    <SubscriptionExpiredContext.Provider value={expired}>
      {subscription && (expired || status === 'trialing' || status === 'active') && (
        <div className="mx-auto w-full max-w-7xl px-4 pt-4" dir={locale === 'en' ? 'ltr' : 'rtl'}>
          {expired ? (
            <div role="status" className="flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-red-900 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-bold">⚠️ {t('subscription.expiredTrial')}</p>
              <a href={upgradeHref} className="inline-flex w-fit items-center justify-center rounded-full bg-red-700 px-5 py-2 text-sm font-bold text-white transition hover:bg-red-800">
                {t('subscription.upgrade')}
              </a>
            </div>
          ) : status === 'trialing' ? (
            <div role="status" className="flex flex-col gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-emerald-950 sm:flex-row sm:items-center sm:justify-between">
              <p className="font-bold">
                🎁 {t('subscription.trialEndsIn', { days: Number.isFinite(trialEnd) ? Math.max(0, Math.ceil((trialEnd - now) / 86_400_000)) : '—' })}
              </p>
              <a href={upgradeHref} className="inline-flex w-fit items-center justify-center rounded-full bg-emerald-700 px-5 py-2 text-sm font-bold text-white transition hover:bg-emerald-800">
                {t('subscription.upgrade')}
              </a>
            </div>
          ) : (
            <div role="status" className="rounded-2xl border border-sky-200 bg-sky-50 px-5 py-4 font-bold text-sky-950">
              ✓ {t('subscription.subscribedTo', { plan: planName })}
            </div>
          )}
        </div>
      )}
      {children}
    </SubscriptionExpiredContext.Provider>
  );
}
