'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import DashboardSection from '@/components/dashboard/DashboardSection';
import EmptyState from '@/components/dashboard/EmptyState';
import Skeleton from '@/components/ui/Skeleton';
import { useSupabaseConfig } from '@/lib/useSupabaseConfig';
import { useClinicContext } from '@/lib/useClinicContext';

type AISettings = {
  assistant_name?: string | null;
  ai_reception_enabled?: boolean | null;
  tone?: string | null;
  language?: string | null;
  greeting?: string | null;
  lead_detection_enabled?: boolean | null;
  policies?: {
    booking?: string | null;
    cancellation?: string | null;
    rescheduling?: string | null;
    emergency?: string | null;
    payment_methods?: string | null;
  } | null;
  appointment_booking_enabled?: boolean | null;
  knowledge_retrieval_enabled?: boolean | null;
  confidence_threshold?: number | null;
  safety_controls?: Record<string, unknown> | null;
};

type AISettingsErrorKey = 'loginExpired' | 'permissionDenied' | 'invalidValues' | 'saveFailed';

function aiSettingsErrorKey(status?: number): AISettingsErrorKey {
  if (status === 401) return 'loginExpired';
  if (status === 403) return 'permissionDenied';
  if (status === 400) return 'invalidValues';
  return 'saveFailed';
}

export default function AISettingsPage() {
  const t = useTranslations('dashboard');
  const { isConfigured: isSupabaseConfigured, checkFailed } = useSupabaseConfig();
  const {
    clinicId,
    authHeaders,
    loading: clinicLoading,
    error: clinicError,
  } = useClinicContext();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [settings, setSettings] = useState<AISettings>({});
  const displayError = clinicError ?? error;

  async function loadSettings(id: string) {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/clinic/ai-settings?clinic_id=${encodeURIComponent(id)}`, { headers });
      if (!res.ok) throw new Error(t(`aiSettingsPage.${aiSettingsErrorKey(res.status)}`));
      const payload = await res.json();
      const data = payload?.data ?? {};
      setSettings({
        assistant_name: data.assistant_name ?? t('aiSettingsPage.defaultAssistantName'),
        ai_reception_enabled: data.ai_reception_enabled ?? true,
        tone: data.tone ?? 'friendly',
        language: data.language ?? 'ar',
        greeting: data.greeting ?? t('aiSettingsPage.defaultGreeting'),
        lead_detection_enabled: data.lead_detection_enabled ?? true,
        appointment_booking_enabled: data.appointment_booking_enabled ?? true,
        knowledge_retrieval_enabled: data.knowledge_retrieval_enabled ?? true,
        confidence_threshold: data.confidence_threshold ?? 0.25,
        safety_controls: data.safety_controls ?? {},
      });
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t('aiSettingsPage.loadFailed'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isSupabaseConfigured && !checkFailed) { setLoading(false); return; }
    if (clinicLoading) { setLoading(true); return; }
    if (!clinicId) {
      setError(null);
      setLoading(false);
      return;
    }
    void loadSettings(clinicId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSupabaseConfigured, clinicLoading, clinicId]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clinicId) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const headers = await authHeaders();
      const res = await fetch(`/api/clinic/ai-settings?clinic_id=${encodeURIComponent(clinicId)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error(t(`aiSettingsPage.${aiSettingsErrorKey(res.status)}`));
      const payload = await res.json();
      setSettings((current) => ({ ...current, ...(payload?.data ?? {}) }));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : t('aiSettingsPage.saveFailed'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <DashboardSection title={t('aiSettingsPage.title')} subtitle={t('aiSettingsPage.subtitle')}>
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : !isSupabaseConfigured && !checkFailed ? (
        <EmptyState title={t('aiSettingsPage.databaseTitle')} description={t('aiSettingsPage.databaseDetails')} />
      ) : displayError ? (
        <div className="space-y-4">
          <div className="rounded-[1.5rem] border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200 shadow-[0_0_20px_-10px_rgba(251,191,36,0.85)]">
            {error || t('aiSettingsPage.unavailable')}
          </div>
          <EmptyState title={t('aiSettingsPage.unavailable')} description={error || t('aiSettingsPage.unavailable')} />
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          <div className="flex items-center justify-between gap-4 rounded-[1.5rem] border border-cyan-500/20 bg-slate-950/70 p-5">
            <div>
              <p className="font-semibold text-slate-100">AI patient reception</p>
              <p className="mt-1 text-sm text-slate-400">Allow patients to start or continue AI reception chats for this clinic.</p>
            </div>
            <input
              aria-label="Enable AI patient reception"
              type="checkbox"
              checked={settings.ai_reception_enabled ?? true}
              onChange={(event) => setSettings((current) => ({ ...current, ai_reception_enabled: event.target.checked }))}
              className="h-5 w-5 accent-cyan-500"
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
              <label className="block text-sm text-slate-400">{t('aiSettingsPage.assistantName')}</label>
              <input
                value={settings.assistant_name ?? ''}
                onChange={(e) => setSettings((current) => ({ ...current, assistant_name: e.target.value }))}
                className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 outline-none focus:border-cyan-500"
              />
            </div>
            <div className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
              <label className="block text-sm text-slate-400">{t('aiSettingsPage.tone')}</label>
              <select
                value={settings.tone ?? 'friendly'}
                onChange={(e) => setSettings((current) => ({ ...current, tone: e.target.value }))}
                className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 outline-none focus:border-cyan-500"
              >
                <option value="friendly">{t('aiSettingsPage.friendly')}</option>
                <option value="professional">{t('aiSettingsPage.professional')}</option>
                <option value="warm">{t('aiSettingsPage.warm')}</option>
                <option value="concise">{t('aiSettingsPage.concise')}</option>
              </select>
            </div>
            <div className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
              <label className="block text-sm text-slate-400">{t('aiSettingsPage.language')}</label>
              <select
                value={settings.language ?? 'ar'}
                onChange={(e) => setSettings((current) => ({ ...current, language: e.target.value }))}
                className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 outline-none focus:border-cyan-500"
              >
                <option value="ar">{t('aiSettingsPage.arabic')}</option>
                <option value="en">{t('aiSettingsPage.english')}</option>
                <option value="both">{t('aiSettingsPage.bothLanguages')}</option>
              </select>
            </div>
            <div className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
              <label className="block text-sm text-slate-400">{t('aiSettingsPage.confidenceThreshold')}</label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.05}
                value={settings.confidence_threshold ?? 0.25}
                onChange={(e) => setSettings((current) => ({ ...current, confidence_threshold: Number(e.target.value) }))}
                className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
            <label className="block text-sm text-slate-400">{t('aiSettingsPage.greeting')}</label>
            <textarea
              value={settings.greeting ?? ''}
              onChange={(e) => setSettings((current) => ({ ...current, greeting: e.target.value }))}
              rows={3}
              className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 outline-none focus:border-cyan-500"
            />
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <label className="flex items-center justify-between rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5 text-sm text-slate-300">
              <span>{t('aiSettingsPage.leadDetection')}</span>
              <input
                type="checkbox"
                checked={settings.lead_detection_enabled ?? true}
                onChange={(e) => setSettings((current) => ({ ...current, lead_detection_enabled: e.target.checked }))}
                className="h-5 w-5 accent-cyan-500"
              />
            </label>
            <label className="flex items-center justify-between rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5 text-sm text-slate-300">
              <span>{t('aiSettingsPage.appointmentBooking')}</span>
              <input
                type="checkbox"
                checked={settings.appointment_booking_enabled ?? true}
                onChange={(e) => setSettings((current) => ({ ...current, appointment_booking_enabled: e.target.checked }))}
                className="h-5 w-5 accent-cyan-500"
              />
            </label>
            <label className="flex items-center justify-between rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5 text-sm text-slate-300">
              <span>{t('aiSettingsPage.knowledgeRetrieval')}</span>
              <input
                type="checkbox"
                checked={settings.knowledge_retrieval_enabled ?? true}
                onChange={(e) => setSettings((current) => ({ ...current, knowledge_retrieval_enabled: e.target.checked }))}
                className="h-5 w-5 accent-cyan-500"
              />
            </label>
          </div>

          <div className="rounded-[1.5rem] border border-slate-800 bg-slate-950/70 p-5">
            <p className="text-sm font-semibold text-slate-200">{t('aiSettingsPage.clinicPolicies')}</p>
            <p className="mt-1 text-xs text-slate-500">
              {t('aiSettingsPage.policiesDetails')}
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {([
                ['booking', 'bookingPolicy'],
                ['cancellation', 'cancellationPolicy'],
                ['rescheduling', 'reschedulingPolicy'],
                ['emergency', 'emergencyPolicy'],
                ['payment_methods', 'paymentPolicy'],
              ] as const).map(([key, label]) => (
                <div key={key}>
                  <label className="block text-sm text-slate-400">{t(`aiSettingsPage.${label}`)}</label>
                  <textarea
                    value={(settings.policies?.[key] as string) ?? ''}
                    onChange={(e) =>
                      setSettings((current) => ({
                        ...current,
                        policies: { ...(current.policies ?? {}), [key]: e.target.value || null },
                      }))
                    }
                    rows={2}
                    placeholder={t('aiSettingsPage.notSpecified')}
                    className="mt-2 w-full rounded-3xl border border-slate-800 bg-slate-900 px-4 py-3 text-slate-100 outline-none focus:border-cyan-500"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button type="submit" disabled={saving} className="rounded-full bg-cyan-500 px-6 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
              {saving ? t('aiSettingsPage.saving') : t('aiSettingsPage.save')}
            </button>
            {saved ? <span className="text-sm text-emerald-400">{t('aiSettingsPage.saved')}</span> : null}
            {error ? <span className="text-sm text-red-400">{error}</span> : null}
          </div>
        </form>
      )}
    </DashboardSection>
  );
}
