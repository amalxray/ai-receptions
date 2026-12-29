'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarDays, Users, MessageSquare, BellRing, Clock, ArrowUpRight, CalendarCheck2 } from 'lucide-react';
import DashboardSection from '@/components/dashboard/DashboardSection';
import Skeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/dashboard/EmptyState';
import StatusPill from '@/components/dashboard/StatusPill';
import GEOStatusCard from '@/components/dashboard/GEOStatusCard';
import { useSupabaseConfig } from '@/lib/useSupabaseConfig';
import { useClinicContext } from '@/lib/useClinicContext';
import { getActivityLabels } from '@/lib/clinic/activityLabels';
import { tenantDashboardUrl } from '@/lib/services/dashboardPaths';
import { fetchClinicDashboardResource, type DashboardOverviewData } from '@/lib/dashboard/dashboardData';

function AppointmentCard({ item }: { item: DashboardOverviewData['today_appointments'][number] }) {
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const dateLabel = item.date
    ? new Date(`${item.date}T00:00:00`).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })
    : t('overviewPage.noDate');
  const statusLabels: Record<string, string> = {
    confirmed: t('appointmentsPage.confirmed'),
    pending: t('appointmentsPage.pending'),
    scheduled: t('appointmentsPage.scheduled'),
    completed: t('appointmentsPage.completed'),
    cancelled: t('appointmentsPage.cancelled'),
    no_show: t('appointmentsPage.noShow'),
  };
  const [hour, minute] = (item.time ?? '').split(':').map(Number);
  const timeLabel = item.time
    ? new Date(2000, 0, 1, hour, minute || 0).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
    : null;
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold text-white">{item.patient_name ?? t('overviewPage.patientWithoutName')}</span>
        <StatusPill tone={item.status === 'confirmed' ? 'success' : item.status === 'cancelled' ? 'danger' : 'neutral'}>
          {statusLabels[item.status] ?? item.status}
        </StatusPill>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
        <span>📅 {dateLabel}</span>
        {timeLabel ? <span>🕐 {timeLabel}</span> : null}
      </div>
    </div>
  );
}

export default function OverviewPage() {
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const { isConfigured: isSupabaseConfigured, checkFailed } = useSupabaseConfig();
  const { clinicId, clinicSlug, authHeaders, loading: clinicLoading, error: clinicError, activityType, enabledActivities } = useClinicContext();
  const labels = getActivityLabels(activityType);
  const todayAppointmentsLabel = locale === 'en' ? t('overviewPage.todayAppointments') : labels.appointmentsToday;
  const upcomingAppointmentsLabel = locale === 'en' ? t('overviewPage.upcomingAppointments') : labels.appointmentsUpcoming;
  const [data, setData] = useState<DashboardOverviewData | null>(null);
  const [googleReviewUrl, setGoogleReviewUrl] = useState<string | null>(null);
  const [googleReviewError, setGoogleReviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    if (!clinicId || !enabledActivities.includes('clinic')) {
      setGoogleReviewUrl(null);
      setGoogleReviewError(null);
      return;
    }
    setGoogleReviewError(null);
    async function loadGoogleReviewUrl() {
      try {
        const headers = await authHeaders();
        const res = await fetch(`/api/clinic/public-page?clinic_id=${encodeURIComponent(clinicId)}`, { headers });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body?.error ?? t('overviewPage.googleReviewLoadError'));
        if (mounted) setGoogleReviewUrl(body.data?.google_review_url ?? null);
      } catch (e) {
        if (mounted) {
          setGoogleReviewUrl(null);
          setGoogleReviewError(
            e instanceof Error ? e.message : t('overviewPage.googleReviewSettingsError')
          );
        }
      }
    }
    void loadGoogleReviewUrl();
    return () => { mounted = false; };
  }, [enabledActivities, authHeaders, clinicId, t]);

  useEffect(() => {
    let mounted = true;
    async function load() {
      if (!clinicId) return;
      setLoading(true);
      setError(null);
      try {
        const result = await fetchClinicDashboardResource<DashboardOverviewData>(
          clinicId,
          'overview',
          authHeaders
        );
        if (mounted) setData(result);
      } catch (e) {
        if (mounted) setError(e instanceof Error ? e.message : t('overviewPage.dashboardLoadError'));
      } finally {
        if (mounted) setLoading(false);
      }
    }
    if (!isSupabaseConfigured && !checkFailed) { setLoading(false); return; }
    if (clinicLoading) { setLoading(true); return; }
    if (!clinicId) { setError(clinicError ?? t('overviewPage.clinicNotSelected')); setLoading(false); return; }
    void load();
    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSupabaseConfigured, clinicLoading, clinicId, t]);

  const metricCards = data
    ? [
        { icon: <Users size={18} className="text-cyan-300" />, label: t('overviewPage.totalPatients'), value: String(data.patients_count), module: 'patients' },
        { icon: <CalendarDays size={18} className="text-emerald-300" />, label: todayAppointmentsLabel, value: String(data.today_appointments.length), module: 'appointments' },
        { icon: <CalendarCheck2 size={18} className="text-cyan-300" />, label: upcomingAppointmentsLabel, value: String(data.upcoming_appointments.length), module: 'appointments' },
        { icon: <MessageSquare size={18} className="text-violet-300" />, label: t('overviewPage.newConversations'), value: String(data.new_conversations_count), module: 'conversations' },
        { icon: <BellRing size={18} className="text-amber-300" />, label: t('overviewPage.teamFollowUp'), value: String(data.needs_attention_count), module: 'conversations' },
      ]
    : [];

  return (
    <DashboardSection title={locale === 'en' ? t('overviewPage.title') : labels.overviewTitle} subtitle={locale === 'en' ? t('overviewPage.subtitle') : labels.overviewSubtitle}>
      {!isSupabaseConfigured && !checkFailed ? (
        <EmptyState title={t('overviewPage.databaseNotConfigured')} description={t('overviewPage.databaseNotConfiguredDetails')} />
      ) : loading || clinicLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-32" />)}
          <Skeleton className="h-64 md:col-span-2 xl:col-span-3" />
          <Skeleton className="h-64 md:col-span-2 xl:col-span-2" />
        </div>
      ) : error ? (
        <EmptyState title={t('overviewPage.dashboardUnavailable')} description={error} />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {metricCards.map((card) => (
              <Link
                key={card.label}
                href={clinicSlug ? tenantDashboardUrl(clinicSlug, card.module) : `/dashboard/${card.module}`}
                className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5 transition hover:border-cyan-500/50"
              >
                <div className="flex items-center justify-between gap-3 text-sm text-slate-400">
                  <span>{card.label}</span>
                  {card.icon}
                </div>
                <p className="mt-3 text-3xl font-bold text-white">{card.value}</p>
              </Link>
            ))}
          </div>

          {clinicId ? <GEOStatusCard clinicId={clinicId} clinicSlug={clinicSlug} authHeaders={authHeaders} /> : null}

          <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
            <section className="rounded-[1.75rem] border border-slate-800 bg-slate-950/70 p-5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Clock size={18} className="text-cyan-300" />
                  <h2 className="text-base font-semibold text-white">{todayAppointmentsLabel}</h2>
                </div>
                {data.generated_for_day ? (
                  <span className="text-xs text-slate-500">{new Date(`${data.generated_for_day}T00:00:00`).toLocaleDateString(locale, { weekday: 'long' })}</span>
                ) : null}
              </div>
              {data.today_appointments.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">{t('overviewPage.noDataToday')}</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {data.today_appointments.map((item) => <AppointmentCard key={item.id} item={item} />)}
                </div>
              )}
            </section>

            <section className="rounded-[1.75rem] border border-slate-800 bg-slate-950/70 p-5">
              <div className="flex items-center gap-3">
                <CalendarCheck2 size={18} className="text-emerald-300" />
                <h2 className="text-base font-semibold text-white">{upcomingAppointmentsLabel}</h2>
              </div>
              {data.upcoming_appointments.length === 0 ? (
                <p className="mt-6 text-sm text-slate-500">{t('overviewPage.noDataUpcoming')}</p>
              ) : (
                <div className="mt-4 space-y-3">
                  {data.upcoming_appointments.map((item) => <AppointmentCard key={item.id} item={item} />)}
                </div>
              )}
            </section>
          </div>

          <section className="rounded-[1.75rem] border border-slate-800 bg-slate-950/70 p-5">
            <div className="flex items-center gap-3">
              <ArrowUpRight size={18} className="text-cyan-300" />
              <h2 className="text-base font-semibold text-white">{t('overviewPage.quickActions')}</h2>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-4">
              {[
                { label: t('overviewPage.reviewAppointments'), href: '/dashboard/appointments' },
                { label: t('overviewPage.openPatients'), href: '/dashboard/patients' },
                { label: t('overviewPage.aiConversations'), href: '/dashboard/conversations' },
                { label: t('overviewPage.knowledgeBase'), href: '/dashboard/knowledge-base' },
                ...(enabledActivities.includes('clinic')
                  ? [{
                      label: t('overviewPage.requestGoogleReview'),
                      href: googleReviewUrl ?? (clinicSlug ? tenantDashboardUrl(clinicSlug, 'public-page') : '/dashboard/public-page'),
                      external: !!googleReviewUrl,
                    }]
                  : []),
              ].map((action) => (
                <a key={action.href} href={action.href} {...('external' in action && action.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-3 text-sm text-slate-300 transition hover:border-cyan-500/60 hover:text-white">
                  {action.label}
                </a>
              ))}
            </div>
            {enabledActivities.includes('clinic') && googleReviewError && (
              <p role="status" className="mt-3 text-sm text-amber-300">{googleReviewError}</p>
            )}
          </section>
        </div>
      ) : null}
    </DashboardSection>
  );
}
