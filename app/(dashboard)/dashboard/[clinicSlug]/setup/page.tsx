'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import DashboardSection from '@/components/dashboard/DashboardSection';
import EmptyState from '@/components/dashboard/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { useClinicContext } from '@/lib/useClinicContext';

/**
 * Clinic Setup Wizard — a progressive, non-blocking guide over the EXISTING
 * setup pages (clinic profile, team, services, providers, hours, AI, KB).
 * Each step links to its real page; completion state comes from the
 * authorized /api/clinic/setup-status endpoint (never guessed client-side).
 * The owner can complete steps in any order and come back later.
 */

type SetupStatus = {
  checks?: {
    profile?: boolean;
    providers?: boolean;
    services?: boolean;
    schedule?: boolean;
    assignment?: boolean;
  };
};

// Steps backed by /api/clinic/setup-status "checks" have tracked: set.
const STEPS = [
  { key: 'profile', label: 'profile', desc: 'profileDetails', href: '/dashboard/clinic-setup', tracked: true },
  { key: 'providers', label: 'providers', desc: 'providersDetails', href: '/dashboard/team', tracked: true },
  { key: 'services', label: 'services', desc: 'servicesDetails', href: '/dashboard/services', tracked: true },
  { key: 'assignment', label: 'assignment', desc: 'assignmentDetails', href: '/dashboard/providers', tracked: true },
  { key: 'schedule', label: 'schedule', desc: 'scheduleDetails', href: '/dashboard/providers', tracked: true },
  { key: null, label: 'ai', desc: 'aiDetails', href: '/dashboard/ai-settings', tracked: false },
  { key: null, label: 'knowledge', desc: 'knowledgeDetails', href: '/dashboard/knowledge-base', tracked: false },
] as const;

export default function SetupWizardPage() {
  const t = useTranslations('dashboard');
  const { clinicId, authHeaders, loading, error: clinicError } = useClinicContext();
  const [status, setStatus] = useState<SetupStatus | null>(null);

  useEffect(() => {
    if (loading || !clinicId) return;
    (async () => {
      const headers = await authHeaders();
      const res = await fetch(`/api/clinic/setup-status?clinic_id=${encodeURIComponent(clinicId)}`, { headers });
      if (res.ok) {
        const body = await res.json();
        setStatus(body?.data ?? body ?? {});
      }
    })();
  }, [loading, clinicId, authHeaders]);

  if (loading) return <Skeleton className="h-60" />;
  if (clinicError) return <EmptyState title={t('setupWizard.loadingError')} description={clinicError} />;
  if (!clinicId) return <EmptyState title={t('setupWizard.clinicMissing')} description={t('setupWizard.signInRequired')} />;

  const done = STEPS.filter((s) => s.tracked && status?.checks?.[s.key]).length;

  return (
    <DashboardSection
      title={t('setupWizard.title')}
      subtitle={t('setupWizard.subtitle', { done, total: STEPS.filter((s) => s.tracked).length, all: STEPS.length })}
    >
      <ol className="space-y-3">
        {STEPS.map((step, i) => {
          const complete = step.tracked ? Boolean(status?.checks?.[step.key]) : false;
          return (
            <li key={step.key ?? step.label}>
              <Link
                href={step.href}
                className={`flex items-center gap-4 rounded-2xl border p-4 transition hover:border-cyan-500/60 ${
                  complete ? 'border-emerald-700/40 bg-emerald-900/10' : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                    complete ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {complete ? '✓' : i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-white">{t(`setupWizard.${step.label}`)}</span>
                  <span className="block text-sm text-slate-400">{t(`setupWizard.${step.desc}`)}</span>
                </span>
                {!step.tracked && (
                  <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-400">{t('setupWizard.optional')}</span>
                )}
                <span className="text-cyan-300">←</span>
              </Link>
            </li>
          );
        })}
        <li>
          <div
            className={`flex items-center gap-4 rounded-2xl border p-4 ${
              done === STEPS.filter((s) => s.tracked).length ? 'border-cyan-500/60 bg-cyan-500/10' : 'border-slate-800 opacity-60'
            }`}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-800 text-sm">🚀</span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-white">{t('setupWizard.reviewPublish')}</span>
              <span className="block text-sm text-slate-400">{t('setupWizard.readyToPublish')}</span>
            </span>
            {done === STEPS.filter((s) => s.tracked).length && <span className="text-sm font-semibold text-cyan-300">{t('setupWizard.ready')} ✓</span>}
          </div>
        </li>
      </ol>
    </DashboardSection>
  );
}
