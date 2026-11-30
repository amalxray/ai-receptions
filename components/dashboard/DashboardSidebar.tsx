'use client';

import { useClinicContext } from '@/lib/useClinicContext';
import { useLocale, useTranslations } from 'next-intl';
import { getActivityLabels } from '@/lib/clinic/activityLabels';
import ClinicSwitcher from '@/components/dashboard/ClinicSwitcher';
import DashboardNav from '@/components/dashboard/DashboardNav';

/**
 * TENANT-ISOLATED DASHBOARD — sidebar identity + navigation.
 * Titles/subtitles come from the tenant's activity_type (single source:
 * getActivityLabels) so centers/labs never see dental-clinic wording.
 */
export default function DashboardSidebar() {
  const { clinicName, activityType, clinicSlug, loading } = useClinicContext();
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const englishHala = locale === 'en' && clinicSlug === 'hala-clinic';
  const labels = getActivityLabels(activityType);

  return (
    <div>
      <div>
        <p className="text-sm uppercase tracking-[0.2em] text-cyan-300/80">{englishHala ? t('shell.dashboardLabel') : 'لوحة التحكم'}</p>
        <h1 className="mt-2 text-2xl font-semibold text-white">{englishHala ? t('shell.brandTitle') : labels.dashboardTitle}</h1>
        <p className="mt-1 text-sm leading-6 text-slate-400">{englishHala ? t('shell.brandSubtitle') : `${labels.dashboardSubtitle}.`}</p>
      </div>

      <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
        <p className="text-xs text-slate-500">{englishHala ? t('shell.accountLabel') : 'المؤسسة'}</p>
        <p className="mt-1 text-sm font-semibold text-slate-200">
          {loading ? (englishHala ? t('shell.loadingClinic') : 'جارٍ التحميل…') : clinicName ?? (englishHala ? t('shell.clinicUnknown') : 'غير محددة')}
        </p>
      </div>

      <div className="mt-4">
        <ClinicSwitcher />
      </div>

      <div className="mt-6 border-t border-slate-800 pt-6">
        <DashboardNav />
      </div>
    </div>
  );
}
