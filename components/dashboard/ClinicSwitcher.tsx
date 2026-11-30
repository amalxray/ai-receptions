'use client';

import { useClinicContext } from '@/lib/useClinicContext';
import { useLocale, useTranslations } from 'next-intl';

export default function ClinicSwitcher() {
  const { memberships, clinicId, clinicName, clinicSlug, setActiveClinicId, loading } = useClinicContext();
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const englishHala = locale === 'en' && clinicSlug === 'hala-clinic';

  if (loading) return null;
  if (memberships.length === 0) return null;

  return (
    <div className="flex items-center gap-2 rounded-full border border-slate-800 bg-slate-950/80 px-4 py-2">
      <span className="text-xs text-slate-400">{englishHala ? t('shell.accountLabel') : 'المؤسسة'}:</span>
      <select
        value={clinicId ?? ''}
        onChange={(e) => {
          const membership = memberships.find((item) => item.clinic_id === e.target.value);
          if (!membership) return;

          void setActiveClinicId(membership.clinic_id);
          const token = membership.clinic?.slug ?? membership.clinic_id;
          if (clinicSlug) {
            const currentTenantPath = `/dashboard/${encodeURIComponent(clinicSlug)}`;
            const currentPath = window.location.pathname;
            const isCurrentTenantPath =
              currentPath === currentTenantPath || currentPath.startsWith(`${currentTenantPath}/`);
            const remainingPath = isCurrentTenantPath
              ? currentPath.slice(currentTenantPath.length)
              : '/overview';
            window.location.assign(`/dashboard/${encodeURIComponent(token)}${remainingPath || '/overview'}`);
          } else {
            window.location.assign(`/dashboard/${encodeURIComponent(token)}/overview`);
          }
        }}
        className="rounded-full border border-slate-800 bg-slate-950 px-3 py-1 text-sm text-slate-100"
      >
        {memberships.map((m) => (
          <option key={m.clinic_id} value={m.clinic_id}>
            {m.clinic?.name ?? m.clinic_id}
          </option>
        ))}
      </select>
      {clinicName && <span className="hidden text-xs text-slate-500 sm:inline">{clinicName}</span>}
    </div>
  );
}
