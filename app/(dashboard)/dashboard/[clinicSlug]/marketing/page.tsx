'use client';

import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import DashboardSection from '@/components/dashboard/DashboardSection';
import { useClinicContext } from '@/lib/useClinicContext';

type MarketingAction = 'linkedin' | 'clinic_promo_email' | 'blog_article';

const TABS: Array<{ action: MarketingAction; labelKey: 'linkedin' | 'clinicPromoEmail' | 'blogArticle' }> = [
  { action: 'linkedin', labelKey: 'linkedin' },
  { action: 'clinic_promo_email', labelKey: 'clinicPromoEmail' },
  { action: 'blog_article', labelKey: 'blogArticle' },
];

function errorMessage(status: number, code?: string): 'sessionExpired' | 'permissionDenied' | 'generationFailed' | 'checkFields' | 'generationError' {
  if (status === 401) return 'sessionExpired';
  if (status === 403) return 'permissionDenied';
  if (code === 'MARKETING_GENERATION_FAILED') return 'generationFailed';
  if (status === 400) return 'checkFields';
  return 'generationError';
}

function Field({
  id,
  label,
  value,
  onChange,
  multiline = false,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const className = 'mt-2 w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-white outline-none focus:border-cyan-500';
  const commonProps = {
    id,
    required: true,
    maxLength: 1000,
    value,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(event.target.value),
    placeholder,
    className,
  };

  return (
    <div>
      <label htmlFor={id} className="block text-sm text-slate-300">{label}</label>
      {multiline
        ? <textarea {...commonProps} rows={4} />
        : <input {...commonProps} />}
    </div>
  );
}

export default function MarketingAgentPage() {
  const locale = useLocale();
  const t = useTranslations('dashboard');
  const { clinicId, clinicSlug, authHeaders, loading: clinicLoading, error: clinicError } = useClinicContext();
  const [activeTab, setActiveTab] = useState<MarketingAction>('linkedin');
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState(() => t('marketingPage.dentists'));
  const [clinicName, setClinicName] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [offerDetails, setOfferDetails] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  function selectTab(action: MarketingAction) {
    setActiveTab(action);
    setResult('');
    setError('');
  }

  async function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clinicId || loading) return;

    const fields = activeTab === 'linkedin'
      ? { topic, audience }
      : activeTab === 'clinic_promo_email'
        ? { clinicName, doctorName, serviceName, offerDetails }
        : { topic };

    setLoading(true);
    setResult('');
    setError('');

    try {
      const headers = await authHeaders();
      const response = await fetch('/api/agents/marketing', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify({ action: activeTab, clinic_id: clinicId, ...fields }),
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(t(`marketingPage.${errorMessage(response.status, payload?.error)}`));
      }
      if (typeof payload?.data?.content !== 'string' || !payload.data.content.trim()) {
        throw new Error(t('marketingPage.invalidResponse'));
      }
      setResult(payload.data.content);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t('marketingPage.generateError'));
    } finally {
      setLoading(false);
    }
  }

  let fields: ReactNode;
  if (activeTab === 'linkedin') {
    fields = (
      <>
        <Field
          id="marketing-topic"
          label={t('marketingPage.topic')}
          value={topic}
          onChange={setTopic}
          placeholder={t('marketingPage.topicPlaceholder')}
        />
        <Field
          id="marketing-audience"
          label={t('marketingPage.audience')}
          value={audience}
          onChange={setAudience}
        />
      </>
    );
  } else if (activeTab === 'clinic_promo_email') {
    fields = (
      <>
        <Field id="marketing-clinic" label={t('marketingPage.clinicName')} value={clinicName} onChange={setClinicName} />
        <Field id="marketing-doctor" label={t('marketingPage.doctorName')} value={doctorName} onChange={setDoctorName} />
        <Field
          id="marketing-service"
          label={t('marketingPage.serviceName')}
          value={serviceName}
          onChange={setServiceName}
        />
        <Field
          id="marketing-offer"
          label={t('marketingPage.offerDetails')}
          value={offerDetails}
          onChange={setOfferDetails}
          multiline
        />
      </>
    );
  } else {
    fields = (
      <Field
        id="marketing-article-topic"
        label={t('marketingPage.articleTopic')}
        value={topic}
        onChange={setTopic}
        placeholder={t('marketingPage.articlePlaceholder')}
      />
    );
  }

  return (
    <div dir={locale === 'en' ? 'ltr' : 'rtl'} className="space-y-6">
      <DashboardSection
        title={t('marketingPage.title')}
        subtitle={t('marketingPage.subtitle')}
        action={clinicSlug ? (
          <Link
            href={`/dashboard/${encodeURIComponent(clinicSlug)}/public-page?tab=print`}
            className="inline-flex items-center rounded-full border border-cyan-400/40 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-400/20"
          >
            {t('marketingPage.customizePrint')}
          </Link>
        ) : undefined}
      >
        {clinicLoading ? (
          <p className="text-sm text-slate-400">{t('marketingPage.loadingClinic')}</p>
        ) : clinicError ? (
          <p role="alert" className="text-sm text-rose-300">{clinicError}</p>
        ) : !clinicId ? (
          <p role="alert" className="text-sm text-amber-200">{t('marketingPage.clinicUnknown')}</p>
        ) : (
          <>
            <div role="tablist" aria-label={t('marketingPage.contentType')} className="mb-5 flex flex-wrap gap-2">
              {TABS.map((tab) => (
                <button
                  key={tab.action}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.action}
                  onClick={() => selectTab(tab.action)}
                  className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                    activeTab === tab.action
                      ? 'border-cyan-400 bg-cyan-400/15 text-cyan-200'
                      : 'border-slate-700 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {t(`marketingPage.${tab.labelKey}`)}
                </button>
              ))}
            </div>

            <form onSubmit={(event) => void generate(event)} className="max-w-2xl space-y-4">
              {fields}
              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-cyan-400 px-4 py-3 font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:min-w-48"
              >
                {loading ? t('marketingPage.generating') : t('marketingPage.generate')}
              </button>
            </form>
          </>
        )}
      </DashboardSection>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          {error}
        </p>
      )}

      {result && (
        <DashboardSection title={t('marketingPage.generatedContent')} subtitle={t('marketingPage.reviewDraft')}>
          <textarea
            aria-label={t('marketingPage.resultLabel')}
            readOnly
            rows={14}
            value={result}
            dir="auto"
            className={`w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 leading-8 text-slate-100 ${locale === 'en' ? 'text-left' : 'text-right'}`}
          />
        </DashboardSection>
      )}
    </div>
  );
}
