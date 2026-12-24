'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

type OverrideRow = {
  override_type: 'enabled' | 'disabled' | 'limit_value';
  value: unknown;
  reason: string;
  expires_at: string | null;
};

type FeatureRow = {
  key: string;
  label: string;
  planEnabled: boolean;
  enabled: boolean;
  override: OverrideRow | null;
  overrideActive: boolean;
};

type LimitRow = {
  key: string;
  label: string;
  planLimit: number | null;
  effectiveLimit: number | null;
  used: number | null;
  override: OverrideRow | null;
};

type ActivityRow = {
  capabilityKey: string;
  labelAr: string;
  applicable: boolean;
  entitled: boolean;
  planEntitled: boolean;
  planLimit: number | null;
  limit: number | null;
  used: number | null;
  remaining: number | null;
  unlimited: boolean;
  override: OverrideRow | null;
  overrideActive: boolean;
};

type PageData = {
  clinic: { id: string; name: string | null; activity_type: string | null };
  subscription: {
    plan_id: string;
    status: string;
    billing_status: string | null;
    current_period_end: string | null;
  } | null;
  planId: string;
  status: string | null;
  degraded: boolean;
  features: FeatureRow[];
  resources: LimitRow[];
  activities: ActivityRow[];
};

function limitLabel(value: number | null) {
  return value === null ? 'غير محدود' : String(value);
}

function overrideDescription(override: OverrideRow | null, active: boolean) {
  if (!override) return '—';
  const value = override.override_type === 'enabled'
    ? 'منح'
    : override.override_type === 'disabled'
      ? 'منع'
      : override.value === null ? 'غير محدود' : String(override.value);
  return `${active ? value : `${value} (منتهٍ)`} · ${override.reason}`;
}

function OverrideActions({
  entitlementKey,
  active,
  disabled,
  onSet,
  onRemove,
}: {
  entitlementKey: string;
  active: boolean;
  disabled: boolean;
  onSet: (key: string, type: 'enabled' | 'disabled') => void;
  onRemove: (key: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSet(entitlementKey, 'enabled')}
        className="rounded-full bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
      >
        منح
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSet(entitlementKey, 'disabled')}
        className="rounded-full bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
      >
        منع
      </button>
      {active && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onRemove(entitlementKey)}
          className="rounded-full bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-600 disabled:opacity-50"
        >
          إزالة
        </button>
      )}
    </div>
  );
}

export default function AdminSubscriptionEntitlementsPage() {
  const params = useParams<{ clinicId: string }>();
  const clinicId = Array.isArray(params.clinicId) ? params.clinicId[0] : params.clinicId;
  const [data, setData] = useState<PageData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [reason, setReason] = useState('تعديل إداري');
  const [limitValues, setLimitValues] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/subscriptions/${encodeURIComponent(clinicId)}/entitlements`, {
        cache: 'no-store',
      });
      const body = await response.json();
      if (!response.ok || !body.data) throw new Error(body.error ?? 'تعذر تحميل بيانات الاشتراك');
      setData(body.data as PageData);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل بيانات الاشتراك');
    } finally {
      setLoading(false);
    }
  }, [clinicId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function saveOverride(
    entitlementKey: string,
    overrideType: 'enabled' | 'disabled' | 'limit_value',
    value?: number | null
  ) {
    setBusy(entitlementKey);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/admin/subscriptions/${encodeURIComponent(clinicId)}/entitlements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entitlement_key: entitlementKey,
          override_type: overrideType,
          ...(overrideType === 'limit_value' ? { value } : {}),
          reason,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'تعذر حفظ Override');
      setMessage('تم حفظ التغيير وتسجيله في سجل التدقيق.');
      await refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر حفظ Override');
    } finally {
      setBusy('');
    }
  }

  async function removeOverride(entitlementKey: string) {
    setBusy(entitlementKey);
    setError('');
    setMessage('');
    try {
      const response = await fetch(
        `/api/admin/subscriptions/${encodeURIComponent(clinicId)}/entitlements/${encodeURIComponent(entitlementKey)}`,
        { method: 'DELETE' }
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'تعذر إزالة Override');
      setMessage('تمت إزالة Override وتسجيل التغيير في سجل التدقيق.');
      await refresh();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'تعذر إزالة Override');
    } finally {
      setBusy('');
    }
  }

  function setLimit(entitlementKey: string) {
    const raw = limitValues[entitlementKey] ?? '';
    const value = raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isSafeInteger(value) || value < 0)) {
      setError('أدخل حداً صحيحاً غير سالب، أو اترك الحقل فارغاً لغير محدود.');
      return;
    }
    void saveOverride(entitlementKey, 'limit_value', value);
  }

  return (
    <main className="space-y-6 p-4 text-slate-100 md:p-8" dir="rtl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/admin/subscriptions" className="text-sm text-amber-300 hover:text-amber-200">
            ← العودة إلى الاشتراكات
          </Link>
          <h1 className="mt-3 text-2xl font-bold text-white">
            استحقاقات {data?.clinic.name ?? 'العيادة'}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {data ? `الباقة الفعلية: ${data.planId} · الحالة: ${data.status ?? 'غير محددة'}` : clinicId}
            {data?.degraded ? ' · الباقة مخفّضة بسبب حالة الاشتراك' : ''}
          </p>
        </div>
        <div className="min-w-64 rounded-2xl border border-slate-800 bg-slate-900 p-4 text-sm">
          <div className="text-slate-400">الاشتراك المسجل</div>
          <div className="mt-1 font-semibold text-white">{data?.subscription?.plan_id ?? 'لا يوجد اشتراك'}</div>
          <div className="mt-1 text-slate-400">
            {data?.subscription?.status ?? '—'}
            {data?.subscription?.current_period_end
              ? ` · ينتهي ${new Date(data.subscription.current_period_end).toLocaleDateString('ar-EG')}`
              : ''}
          </div>
        </div>
      </header>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <label className="block text-sm font-medium text-slate-300" htmlFor="override-reason">
          سبب التعديل (يُسجّل في سجل التدقيق)
        </label>
        <input
          id="override-reason"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
          className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-amber-400 md:max-w-xl"
        />
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-200">{message}</div>}
      {loading && <p className="text-sm text-slate-400">جارٍ تحميل الاستحقاقات…</p>}

      {data && (
        <>
          <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
            <h2 className="border-b border-slate-800 px-5 py-4 text-lg font-semibold">الميزات</h2>
            <div className="divide-y divide-slate-800">
              {data.features.map((feature) => (
                <div key={feature.key} className="grid gap-3 p-4 lg:grid-cols-[1fr_1fr_1.5fr_auto] lg:items-center">
                  <div className="font-medium">{feature.label}</div>
                  <div className="text-sm text-slate-400">الباقة: {feature.planEnabled ? 'مفعّلة' : 'غير مفعّلة'}</div>
                  <div className="text-sm text-slate-400">
                    Override: {overrideDescription(feature.override, feature.overrideActive)} · النتيجة: {feature.enabled ? 'مفعّلة' : 'معطّلة'}
                  </div>
                  <OverrideActions
                    entitlementKey={feature.key}
                    active={Boolean(feature.override)}
                    disabled={busy === feature.key || !reason.trim()}
                    onSet={(key, type) => void saveOverride(key, type)}
                    onRemove={(key) => void removeOverride(key)}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
            <h2 className="border-b border-slate-800 px-5 py-4 text-lg font-semibold">حدود الاستخدام</h2>
            <div className="divide-y divide-slate-800">
              {data.resources.map((resource) => (
                <div key={resource.key} className="grid gap-3 p-4 lg:grid-cols-[1fr_1fr_1fr_1.5fr_auto] lg:items-center">
                  <div className="font-medium">{resource.label}</div>
                  <div className="text-sm text-slate-400">الباقة: {limitLabel(resource.planLimit)}</div>
                  <div className="text-sm text-slate-400">
                    الفعلي: {limitLabel(resource.effectiveLimit)} · الاستخدام: {resource.used ?? '—'}
                  </div>
                  <div className="text-sm text-slate-400">
                    Override: {overrideDescription(resource.override, resource.override?.expires_at === null || Boolean(
                      resource.override?.expires_at && Date.parse(resource.override.expires_at) > Date.now()
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      aria-label={`حد ${resource.label}`}
                      placeholder="غير محدود"
                      value={limitValues[resource.key] ?? ''}
                      onChange={(event) => setLimitValues((current) => ({ ...current, [resource.key]: event.target.value }))}
                      className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      disabled={busy === resource.key || !reason.trim()}
                      onClick={() => setLimit(resource.key)}
                      className="rounded-full bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
                    >
                      حفظ الحد
                    </button>
                    {resource.override && (
                      <button
                        type="button"
                        disabled={busy === resource.key}
                        onClick={() => void removeOverride(resource.key)}
                        className="rounded-full bg-slate-700 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-50"
                      >
                        إزالة
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/70">
            <h2 className="border-b border-slate-800 px-5 py-4 text-lg font-semibold">حدود الأنشطة والاستهلاك</h2>
            <div className="divide-y divide-slate-800">
              {data.activities.map((activity) => (
                <div key={activity.capabilityKey} className="grid gap-3 p-4 lg:grid-cols-[1fr_1fr_1fr_1.5fr_auto] lg:items-center">
                  <div>
                    <div className="font-medium">{activity.labelAr}</div>
                    <div className="text-xs text-slate-500">{activity.applicable ? 'ينطبق على نوع النشاط' : 'لا ينطبق على هذا النشاط'}</div>
                  </div>
                  <div className="text-sm text-slate-400">الباقة: {activity.planEntitled ? limitLabel(activity.planLimit) : 'غير متاح'}</div>
                  <div className="text-sm text-slate-400">
                    الفعلي: {activity.entitled ? limitLabel(activity.limit) : 'غير متاح'} · الاستخدام: {activity.used ?? '—'}
                  </div>
                  <div className="text-sm text-slate-400">
                    Override: {overrideDescription(activity.override, activity.overrideActive)}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="number"
                      min="0"
                      aria-label={`حد ${activity.labelAr}`}
                      placeholder="غير محدود"
                      value={limitValues[activity.capabilityKey] ?? ''}
                      onChange={(event) => setLimitValues((current) => ({ ...current, [activity.capabilityKey]: event.target.value }))}
                      className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
                    />
                    <button
                      type="button"
                      disabled={!activity.applicable || busy === activity.capabilityKey || !reason.trim()}
                      onClick={() => setLimit(activity.capabilityKey)}
                      className="rounded-full bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 disabled:opacity-50"
                    >
                      حفظ الحد
                    </button>
                    {activity.override && (
                      <button
                        type="button"
                        disabled={busy === activity.capabilityKey}
                        onClick={() => void removeOverride(activity.capabilityKey)}
                        className="rounded-full bg-slate-700 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-50"
                      >
                        إزالة
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
