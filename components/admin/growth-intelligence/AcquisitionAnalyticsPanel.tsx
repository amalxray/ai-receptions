'use client';

import { useEffect, useState } from 'react';

type SearchConsoleSummary = {
  totals: { clicks: number; impressions: number; ctr: number; position: number };
  period: { from: string; to: string };
  lastSuccessfulFetchAt: string;
};

type Ga4Summary = {
  propertyId: string;
  activeUsers: number;
  sessions: number;
  screenPageViews: number;
  period: { from: string; to: string; timezone: string };
  lastSuccessfulFetchAt: string;
  events: Array<{ name: string; count: number }>;
  trafficSources: Array<{ source: string; sessions: number }>;
  landingPages: Array<{ path: string; sessions: number }>;
  clinicFunnel: Record<string, number>;
  patientFunnel: Record<string, number>;
  purchaseMeasurementStatus: 'configured' | 'not_configured' | 'awaiting_attribution';
};

type SearchConsoleStatus = {
  configured?: boolean;
  connected?: boolean;
};

const EVENT_LABELS: Record<string, string> = {
  buyer_solution_view: 'مشاهدة صفحة حل',
  buyer_intent_cta_click: 'ضغط CTA تجاري',
  pricing_plan_click: 'اختيار باقة',
  registration_started: 'بدء التسجيل',
  registration_completed: 'إكمال التسجيل',
  trial_started: 'بدء التجربة',
  contact_request_submitted: 'إرسال طلب تواصل',
  begin_checkout: 'بدء الدفع',
  purchase: 'اشتراك مدفوع مؤكد',
  patient_discovery_view: 'فتح دليل المرضى',
  patient_clinic_view: 'فتح صفحة منشأة',
  patient_booking_view: 'فتح صفحة الحجز',
  patient_booking_request_submitted: 'إرسال طلب حجز',
  patient_appointment_confirmed: 'تأكيد الحجز',
  commercial_article_cta_click: 'ضغط CTA من مقال',
  patient_discovery_cta_click: 'ضغط CTA لاكتشاف منشأة',
};

function formatDateTime(value: string | undefined): string {
  if (!value) return 'لم تنجح قراءة بعد';
  return new Intl.DateTimeFormat('ar', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

function Status({
  label,
  connected,
  detail,
}: {
  label: string;
  connected: boolean | null;
  detail: string;
}) {
  const styles = connected === true
    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
    : connected === false
      ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
      : 'border-slate-700 bg-slate-800/60 text-slate-300';
  return (
    <div className={`rounded-xl border p-4 ${styles}`}>
      <p className="font-bold">{label}: {connected === true ? 'متصل' : connected === false ? 'غير متصل' : 'جارٍ التحقق'}</p>
      <p className="mt-1 text-xs opacity-80">{detail}</p>
    </div>
  );
}

function Funnel({
  title,
  values,
}: {
  title: string;
  values: Record<string, number> | null;
}) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <h3 className="font-bold text-white">{title}</h3>
      {values ? (
        <ul className="mt-3 space-y-2 text-sm text-slate-300">
          {Object.entries(EVENT_LABELS)
            .filter(([name]) => name in values)
            .map(([name, label]) => (
              <li key={name} className="flex justify-between gap-4">
                <span>{label}</span><strong className="text-white">{values[name]}</strong>
              </li>
            ))}
          {Object.keys(values).length === 0 ? (
            <li className="text-slate-500">لا توجد أحداث مسجلة خلال الفترة المحددة.</li>
          ) : null}
        </ul>
      ) : <p className="mt-3 text-sm text-slate-500">البيانات غير متاحة بسبب تعذر قراءة GA4.</p>}
    </section>
  );
}

export default function AcquisitionAnalyticsPanel() {
  const [ga4, setGa4] = useState<Ga4Summary | null>(null);
  const [ga4Error, setGa4Error] = useState<string | null>(null);
  const [searchData, setSearchData] = useState<SearchConsoleSummary | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchStatus, setSearchStatus] = useState<SearchConsoleStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    const to = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    Promise.all([
      fetch('/api/admin/seo/search-console/oauth/status'),
      fetch(`/api/admin/seo/search-console?from=${from}&to=${to}&limit=1`),
      fetch(`/api/admin/analytics/ga4?from=${from}&to=${to}`),
    ]).then(async ([statusResponse, searchResponse, ga4Response]) => {
      const [statusBody, searchBody, ga4Body] = await Promise.all([
        statusResponse.json(),
        searchResponse.json(),
        ga4Response.json(),
      ]);
      if (cancelled) return;
      setSearchStatus(statusBody);
      if (searchResponse.ok) setSearchData(searchBody.data);
      else setSearchError(searchBody.error ?? 'SEARCH_CONSOLE_READ_FAILED');
      if (ga4Response.ok) setGa4(ga4Body.data);
      else setGa4Error(ga4Body.error ?? 'GA4_READ_FAILED');
    }).catch((error: unknown) => {
      if (cancelled) return;
      const message = error instanceof Error ? error.message : 'تعذر تحميل بيانات الاكتساب';
      setSearchError(message);
      setGa4Error(message);
    });

    return () => { cancelled = true; };
  }, []);

  const searchConnected = searchData !== null || searchStatus?.connected === true;
  const searchHasStatus = searchStatus !== null;

  return (
    <section className="space-y-4 rounded-[2rem] border border-slate-800 bg-slate-900/50 p-5 sm:p-6">
      <div>
        <h2 className="text-xl font-bold text-white">نتائج الاكتساب المقاسة</h2>
        <p className="mt-1 text-sm text-slate-400">
          بيانات فعلية من GA4 وSearch Console؛ لا تمثل فرص الكلمات المفتاحية تقديراً لحجم الزيارات.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Status
          label="Search Console"
          connected={searchHasStatus ? searchConnected : null}
          detail={searchData
            ? `الفترة ${searchData.period.from} إلى ${searchData.period.to} · آخر جلب ناجح ${formatDateTime(searchData.lastSuccessfulFetchAt)}`
            : searchError ?? (searchStatus?.configured ? 'لم تُقرأ البيانات بعد' : 'التفويض أو الإعداد غير متاح')}
        />
        <Status
          label="GA4"
          connected={ga4 ? true : ga4Error ? false : null}
          detail={ga4
            ? `Property ${ga4.propertyId} · ${ga4.period.from} إلى ${ga4.period.to} (${ga4.period.timezone}) · آخر جلب ناجح ${formatDateTime(ga4.lastSuccessfulFetchAt)}`
            : ga4Error ?? 'جارٍ التحقق من الاتصال'}
        />
      </div>

      {searchData ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric title="نقرات Google" value={searchData.totals.clicks} />
          <Metric title="ظهور Google" value={searchData.totals.impressions} />
          <Metric title="مستخدمون نشطون" value={ga4?.activeUsers} />
          <Metric title="جلسات GA4" value={ga4?.sessions} />
        </div>
      ) : null}
      {ga4 ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Metric title="مشاهدات الصفحات" value={ga4.screenPageViews} />
            <Metric title="أحداث التحويل المسجلة" value={ga4.events.reduce((sum, event) => sum + event.count, 0)} />
            <Metric
              title="اشتراكات مدفوعة مؤكدة"
              value={ga4.purchaseMeasurementStatus === 'configured'
                ? ga4.clinicFunnel.purchase ?? 0
                : 'غير متاح'}
            />
          </div>
          {ga4.purchaseMeasurementStatus !== 'configured' ? (
            <p className="text-xs text-amber-200">
              {ga4.purchaseMeasurementStatus === 'not_configured'
                ? 'قراءة GA4 تعمل، لكن إرسال الشراء المؤكد من Webhook غير مهيأ.'
                : 'لم نربط بعد معرّف جلسة GA4 المجهّل بحدث Webhook؛ لذلك لا نرسل شراءً غير منسوب ولا نعرض الصفر كأنه عدم وجود اشتراكات.'}
            </p>
          ) : null}
          <div className="grid gap-4 lg:grid-cols-2">
            <Funnel title="مسار أصحاب العيادات" values={ga4.clinicFunnel} />
            <Funnel title="مسار المرضى" values={ga4.patientFunnel} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <DataList title="مصادر الجلسات" rows={ga4.trafficSources.map(({ source, sessions }) => `${source} · ${sessions}`)} />
            <DataList title="صفحات الدخول" rows={ga4.landingPages.map(({ path, sessions }) => `${path} · ${sessions}`)} />
          </div>
        </>
      ) : null}
      {(searchError || ga4Error) ? (
        <p className="text-xs text-amber-200">
          {[
            searchError ? `Search Console: ${searchError}` : null,
            ga4Error ? `GA4: ${ga4Error}` : null,
          ].filter(Boolean).join(' · ')}
        </p>
      ) : null}
    </section>
  );
}

function Metric({ title, value }: { title: string; value: number | string | undefined }) {
  return (
    <article className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <p className="text-xs text-slate-400">{title}</p>
      <p className="mt-2 text-2xl font-black text-white">{value === undefined ? '—' : value}</p>
    </article>
  );
}

function DataList({ title, rows }: { title: string; rows: string[] }) {
  return (
    <section className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <h3 className="font-bold text-white">{title}</h3>
      {rows.length ? (
        <ul className="mt-3 space-y-2 text-sm text-slate-300">
          {rows.map((row) => <li key={row}>{row}</li>)}
        </ul>
      ) : <p className="mt-3 text-sm text-slate-500">لا توجد بيانات متاحة للفترة.</p>}
    </section>
  );
}
