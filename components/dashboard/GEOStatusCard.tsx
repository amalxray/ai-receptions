'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, ExternalLink, Globe2, MessageSquareText, Star, Stethoscope } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Skeleton from '@/components/ui/Skeleton';

type GeoStatus = {
  slug: string;
  publicPageAvailable: boolean;
  schemaType: string;
  faqCount: number;
  reviews: { total: number; average: number } | null;
};

type GEOStatusCardProps = {
  clinicId: string;
  clinicSlug: string | null;
  authHeaders: () => Promise<Record<string, string>>;
};

function StatusItem({
  icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail?: string;
  tone: 'success' | 'pending' | 'warning';
}) {
  const toneClass = {
    success: 'text-emerald-300',
    pending: 'text-amber-300',
    warning: 'text-rose-300',
  }[tone];

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex items-center gap-2 text-sm text-slate-400">
        {icon}
        <span>{label}</span>
      </div>
      <div className={`mt-3 flex items-center gap-2 font-semibold ${toneClass}`}>
        {tone === 'success' ? <CheckCircle2 size={17} /> : null}
        {tone === 'pending' ? <Clock3 size={17} /> : null}
        {tone === 'warning' ? <AlertTriangle size={17} /> : null}
        <span>{value}</span>
      </div>
      {detail ? <p className="mt-1 text-xs text-slate-500">{detail}</p> : null}
    </div>
  );
}

export default function GEOStatusCard({ clinicId, clinicSlug, authHeaders }: GEOStatusCardProps) {
  const t = useTranslations('dashboard.geoStatus');
  const [status, setStatus] = useState<GeoStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const headers = await authHeaders();
        const response = await fetch(`/api/clinic/geo-status?clinic_id=${encodeURIComponent(clinicId)}`, { headers });
        if (!response.ok) throw new Error(t('loadError'));
        const body = await response.json().catch(() => ({}));
        if (mounted) setStatus(body.data as GeoStatus);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : t('loadError'));
      } finally {
        if (mounted) setLoading(false);
      }
    }

    if (clinicId) void load();
    return () => { mounted = false; };
  }, [clinicId, authHeaders, t]);

  const publicUrl = clinicSlug ? `https://${clinicSlug}.dentairec.com` : null;

  return (
    <section className="rounded-[1.75rem] border border-slate-800 bg-slate-950/70 p-5">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">{t('title')}</h2>
          <p className="mt-1 text-sm text-slate-400">{t('description')}</p>
        </div>
        {publicUrl ? (
          <a
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-sm font-medium text-cyan-200 transition hover:border-cyan-400/60"
          >
            {t('checkPublicPage')}
            <ExternalLink size={15} />
          </a>
        ) : null}
      </header>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[...Array(4)].map((_, index) => <Skeleton key={index} className="h-28" />)}
        </div>
      ) : error || !status ? (
        <div className="rounded-xl border border-rose-900/60 bg-rose-950/30 p-4 text-sm text-rose-200" role="status">
          <AlertTriangle className="mr-2 inline-block h-4 w-4" />
          {error ?? t('verifyError')}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatusItem
            icon={<Globe2 size={16} className="text-cyan-300" />}
            label={t('publicLink')}
            value={status.publicPageAvailable ? t('configured') : t('notConfigured')}
            tone={status.publicPageAvailable ? 'success' : 'pending'}
          />
          <StatusItem
            icon={<Stethoscope size={16} className="text-cyan-300" />}
            label={t('medicalSchema')}
            value={status.schemaType || t('notEnabled')}
            tone={status.schemaType ? 'success' : 'pending'}
            detail={status.schemaType === 'MedicalBusiness' ? t('medicalBusinessDetail') : undefined}
          />
          <StatusItem
            icon={<MessageSquareText size={16} className="text-cyan-300" />}
            label={t('faqPage')}
            value={status.faqCount > 0 ? t('customQuestions', { count: status.faqCount }) : t('noCustomQuestions')}
            tone={status.faqCount > 0 ? 'success' : 'pending'}
            detail={status.faqCount === 0 ? t('autoGeneratedQuestions') : undefined}
          />
          {status.reviews ? (
            <StatusItem
              icon={<Star size={16} className="text-amber-300" />}
              label={t('publishedReviews')}
              value={status.reviews.total > 0 ? `⭐ ${status.reviews.average.toFixed(1)} (${status.reviews.total})` : t('noPublishedReviews')}
              tone={status.reviews.total > 0 ? 'success' : 'pending'}
            />
          ) : (
            <StatusItem
              icon={<Star size={16} className="text-amber-300" />}
              label={t('publishedReviews')}
              value={t('couldNotVerify')}
              tone="warning"
            />
          )}
        </div>
      )}
    </section>
  );
}
