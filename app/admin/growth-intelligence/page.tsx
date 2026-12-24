import Link from 'next/link';
import { redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { getAppBaseUrl } from '@/lib/communications/links';

type Opportunity = {
  id: string;
  country: string;
  language: 'ar' | 'en' | 'mixed';
  audience_type: string;
  query: string;
  intent: string;
  purchase_intent_score: number;
  platform: string;
  source_url: string | null;
  competitors: unknown;
  dentairec_page: string | null;
  visibility_gap: string | null;
  conversion_action: string | null;
  confidence: 'low' | 'medium' | 'high';
  evidence_status: 'verified' | 'partial' | 'theoretical' | 'needs_verification';
  evidence_summary: string | null;
  discovered_at: string;
  last_verified_at: string | null;
};

type ProspectFunnel = {
  total: number;
  qualified: number;
  contacted: number;
  linked_to_clinic: number;
  converted: number;
  leads: number;
  lead_requests_with_prospect_match: number;
  lifecycle_events: number;
};

type ProspectAcquisitionPath = {
  registrations: number;
  trials: number;
  paid_subscriptions: number;
  event_history_coverage: 'recorded' | 'partial' | 'missing';
};

type ActivationRetention = {
  definition: { returnedAfterDays: number; inactiveAfterDays: number; returnEligible: number; inactiveEligible: number };
  institutionSegments: {
    totalInstitutions: number;
    operationalInstitutions: number;
    trialInstitutions: number;
    payingCustomers: number;
    awaitingPayment: number;
    paymentUnverified: number;
    trialToPaidConversions: number;
    trialToPaidCohortSize: number;
    trialToPaidConversionRate: number | null;
    trialHistoryCoverage: 'recorded' | 'partial' | 'missing';
    payingCustomersWithoutRecordedTrialHistory: number;
  };

  stages: Array<{
    key: string;
    count: number;
    rate: number;
    notObserved: number;
    conversionFromPrevious: number | null;
    notObservedFromPrevious: number | null;
  }>;
  milestoneHistory: {
    totalClinicRecords: number;
    registrationsWithEvent: number;
    clinicsWithoutRegistrationEvent: number;
    milestoneClinicsWithoutRegistrationEvent: number;
  };
  retention: { returned: number; returnedRate: number; inactive: number; inactiveRate: number };
  acquisitionSources: Array<{
    source: string;
    utmSource: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
    clinics: number;
  }>;
};

const ACTIVATION_STAGE_LABELS: Record<string, string> = {
  clinic_registered: 'Clinic registered',
  clinic_setup_completed: 'Setup completed',
  ai_reception_enabled: 'AI reception enabled event',
  first_patient_conversation: 'First patient conversation',
  first_booking_created: 'First booking created',
};

const COUNTRY_LABELS: Record<string, string> = {
  PS: 'فلسطين',
  SA: 'السعودية',
  AE: 'الإمارات',
  QA: 'قطر',
  KW: 'الكويت',
  BH: 'البحرين',
  OM: 'عُمان',
};

const audienceLabels: Record<string, string> = {
  clinic_owner: 'صاحب عيادة',
  doctor: 'طبيب',
  facility_manager: 'مدير منشأة',
  patient: 'مريض',
  other: 'أخرى',
};

export default async function GrowthIntelligencePage({
  searchParams,
}: {
  searchParams?: { country?: string; language?: string };
}) {
  const gate = await requirePlatformAdmin();
  if (!gate.ok) redirect('/login?next=/admin/growth-intelligence');

  let opportunities: Opportunity[] = [];
  let activationRetention: ActivationRetention | null = null;
  let prospectFunnel: ProspectFunnel | null = null;
  let prospectAcquisitionPath: ProspectAcquisitionPath | null = null;
  let tableUnavailable = false;
  let dataError: string | null = null;
  try {
    const requestHeaders = headers();
    const response = await fetch(`${getAppBaseUrl()}/api/admin/growth-intelligence`, {
      cache: 'no-store',
      headers: {
        cookie: requestHeaders.get('cookie') ?? '',
      },
    });
    const body = await response.json() as {
      data?: {
        opportunities?: Opportunity[];
        activation_retention?: ActivationRetention | null;
        prospect_funnel?: ProspectFunnel | null;
        prospect_acquisition_path?: ProspectAcquisitionPath | null;
      };
      error?: string;
      detail?: string;
    };
    if (!response.ok) {
      tableUnavailable = true;
      dataError = body.detail ?? body.error ?? 'تعذر الوصول إلى بيانات النمو';
    } else {
      activationRetention = body.data?.activation_retention ?? null;
      prospectFunnel = body.data?.prospect_funnel ?? null;
      prospectAcquisitionPath = body.data?.prospect_acquisition_path ?? null;
      opportunities = (body.data?.opportunities ?? []).filter((item) => (
        (!searchParams?.country || item.country === searchParams.country) &&
        (!searchParams?.language || item.language === searchParams.language)
      ));
    }
  } catch (error) {
    tableUnavailable = true;
    dataError = error instanceof Error ? error.message : 'تعذر الوصول إلى بيانات النمو';
  }

  const countries = Array.from(new Set(opportunities.map((item) => item.country)));
  const evidenceCounts = opportunities.reduce<Record<string, number>>((acc, item) => {
    acc[item.evidence_status] = (acc[item.evidence_status] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div dir="rtl" className="space-y-6">
      <section className="rounded-[2rem] border border-amber-500/20 bg-slate-900/60 p-6 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-amber-300">Growth Intelligence</p>
        <h1 className="mt-2 text-2xl font-bold text-white">ذكاء النمو والاكتساب</h1>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-slate-400">
          فرص بحث أصحاب العيادات، ظهور المنصة في محركات البحث والذكاء الاصطناعي، والمنشآت التي يمكن أن تتحول إلى اشتراكات.
        </p>
      </section>

      {tableUnavailable ? (
        <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-5 text-sm text-amber-100">
          جدول اكتساب النمو غير مُطبق بعد في قاعدة البيانات المتصلة. لا توجد بيانات تجريبية ظاهرة.
          {dataError ? <span className="mt-2 block text-xs text-amber-200/70">{dataError}</span> : null}
        </section>
      ) : null}

      <section className="grid gap-3 md:grid-cols-3">
        <article className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
          <p className="font-bold text-emerald-200">بيانات قُيست فعلياً</p>
          <p className="mt-2 text-xs leading-6 text-slate-400">تم التحقق من ظهور أو نتيجة عبر محرك أو صفحة مصدر قابلة للفتح.</p>
        </article>
        <article className="rounded-2xl border border-cyan-500/20 bg-cyan-500/5 p-4">
          <p className="font-bold text-cyan-200">بيانات من مصدر خارجي</p>
          <p className="mt-2 text-xs leading-6 text-slate-400">معلومات منشورة أو قائمة عامة مرتبطة بالمصدر، من دون قياس ترتيب أو حجم بحث.</p>
        </article>
        <article className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
          <p className="font-bold text-amber-200">لم يتم التحقق بعد</p>
          <p className="mt-2 text-xs leading-6 text-slate-400">فرص نظرية أو أسئلة تحتاج Search Console أو اتصال منصة إضافياً.</p>
        </article>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['الفرص', opportunities.length, 'فرصة بحث'],
          ['الدول المقاسة', countries.length, 'سوق'],
          ['متحقق منها', evidenceCounts.verified ?? 0, 'فرصة'],
          ['تحتاج تحققاً', evidenceCounts.needs_verification ?? 0, 'فرصة'],
        ].map(([title, value, hint]) => (
          <article key={String(title)} className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
            <p className="text-sm text-slate-400">{title}</p>
            <p className="mt-2 text-3xl font-black text-white">{value}</p>
            <p className="mt-1 text-xs text-slate-500">{hint}</p>
          </article>
        ))}
      </section>

      {prospectFunnel ? (
        <section className="rounded-[2rem] border border-amber-500/20 bg-slate-900/50 p-5">
          <h2 className="text-lg font-bold text-white">مسار Prospect إلى العميل</h2>
          <p className="mt-1 text-xs text-slate-400">
            مؤشرات مرتبطة بالبيانات المسجلة؛ القيمة غير المعروفة لا تُعرض كصفر.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['إجمالي Prospects', prospectFunnel.total],
              ['تم التواصل معهم', prospectFunnel.contacted],
              ['ردود/اجتماعات مؤهلة', prospectFunnel.qualified],
              ['ربطت بعيادة مسجلة', prospectFunnel.linked_to_clinic],
              ['تحولت إلى تسجيل', prospectFunnel.converted],
              ['طلبات Leads', prospectFunnel.leads],
              ['Leads رُبطت بـProspect', prospectFunnel.lead_requests_with_prospect_match],
              ['Lifecycle events مسجلة', prospectFunnel.lifecycle_events],
            ].map(([label, value]) => (
              <article key={String(label)} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs text-slate-400">{label}</p>
                <p className="mt-2 text-2xl font-black text-white">{value}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {prospectAcquisitionPath ? (
        <section className="rounded-[2rem] border border-cyan-500/20 bg-slate-900/50 p-5">
          <h2 className="text-lg font-bold text-white">مسار الاكتساب المرتبط بـProspects</h2>
          <p className="mt-1 text-xs text-slate-400">
            الأعداد أدناه مرتبطة بأحداث acquisition event ذات prospect_id. التجارب المجانية لا تُحتسب كاشتراكات مدفوعة.
          </p>
          {prospectAcquisitionPath.event_history_coverage === 'missing' ? (
            <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-200">
              بيانات الربط التاريخية غير متاحة. لا يمكن استنتاج أن التسجيل أو التجربة أو الاشتراك المدفوع لم يحدث.
            </p>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                ['تسجيلات مرتبطة', prospectAcquisitionPath.registrations],
                ['تجارب مرتبطة', prospectAcquisitionPath.trials],
                ['اشتراكات مدفوعة مرتبطة', prospectAcquisitionPath.paid_subscriptions],
              ].map(([label, value]) => (
                <article key={String(label)} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <p className="text-xs text-slate-400">{label}</p>
                  <p className="mt-2 text-2xl font-black text-white">{value}</p>
                </article>
              ))}
            </div>
          )}
          {prospectAcquisitionPath.event_history_coverage === 'partial' && (
            <p className="mt-3 text-xs text-amber-300">تغطية الربط جزئية؛ بعض الأحداث التاريخية لا تحتوي prospect_id.</p>
          )}
        </section>
      ) : null}

      <section className="rounded-[2rem] border border-violet-500/20 bg-slate-900/50 p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white">Activation &amp; Retention</h2>
            <p className="mt-1 text-xs text-slate-400">Unique clinics with recorded Growth Milestone events. Missing historical events are unknown, not proof that a milestone was missed. No patient details are returned.</p>
          </div>
          {activationRetention ? (
            <p className="text-xs text-slate-500">Returned: activity after {activationRetention.definition.returnedAfterDays} days · Inactive: no booking or conversation activity for {activationRetention.definition.inactiveAfterDays} days</p>
          ) : null}
        </div>

        {activationRetention ? (
          <>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <article className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                <p className="text-xs text-slate-400">Operational institutions</p>
                <p className="mt-2 text-2xl font-black text-white">{activationRetention.institutionSegments.operationalInstitutions}</p>
                <p className="mt-1 text-xs text-slate-500">Matched using the verified clinic database ID</p>
              </article>
              <article className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
                <p className="text-xs text-amber-200">Trial institutions</p>
                <p className="mt-2 text-2xl font-black text-white">{activationRetention.institutionSegments.trialInstitutions}</p>
                <p className="mt-1 text-xs text-slate-500">Current free-trial subscription state only</p>
              </article>
              <article className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                <p className="text-xs text-emerald-200">Paying customers</p>
                <p className="mt-2 text-2xl font-black text-white">{activationRetention.institutionSegments.payingCustomers}</p>
                <p className="mt-1 text-xs text-slate-500">Active paid plan with Stripe subscription or verified payment event</p>
              </article>
              <article className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-4">
                <p className="text-xs text-cyan-200">Trial → paid conversion</p>
                <p className="mt-2 text-2xl font-black text-white">
                  {activationRetention.institutionSegments.trialToPaidConversionRate === null
                    ? 'Not available'
                    : `${activationRetention.institutionSegments.trialToPaidConversionRate}%`}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {activationRetention.institutionSegments.trialToPaidConversions} of {activationRetention.institutionSegments.trialToPaidCohortSize} known trial cohort institutions
                </p>
                {activationRetention.institutionSegments.trialHistoryCoverage !== 'recorded' ? (
                  <p className="mt-1 text-xs text-amber-200">Historical trial conversion coverage: {activationRetention.institutionSegments.trialHistoryCoverage}</p>
                ) : null}
                {activationRetention.institutionSegments.payingCustomersWithoutRecordedTrialHistory > 0 ? (
                  <p className="mt-1 text-xs text-amber-200">
                    Trial history not recorded for {activationRetention.institutionSegments.payingCustomersWithoutRecordedTrialHistory} paying customer(s)
                  </p>
                ) : null}
              </article>
            </div>
            {(activationRetention.institutionSegments.awaitingPayment > 0 || activationRetention.institutionSegments.paymentUnverified > 0) ? (
              <p className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                Not counted as paying: {activationRetention.institutionSegments.awaitingPayment} awaiting payment · {activationRetention.institutionSegments.paymentUnverified} active paid-plan subscription(s) without sufficient payment evidence.
              </p>
            ) : null}
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs text-slate-400">
              Recorded registration events: <strong className="text-white">{activationRetention.milestoneHistory.registrationsWithEvent}</strong> of {activationRetention.milestoneHistory.totalClinicRecords} current clinic records.
              Historical coverage is missing for {activationRetention.milestoneHistory.clinicsWithoutRegistrationEvent} clinics; their stage status is unknown.
              {activationRetention.milestoneHistory.milestoneClinicsWithoutRegistrationEvent > 0
                ? ` ${activationRetention.milestoneHistory.milestoneClinicsWithoutRegistrationEvent} clinics have milestone events without a recorded registration event.`
                : ''}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {activationRetention.stages.map((stage) => (
                <article key={stage.key} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                  <p className="text-xs text-slate-400">{ACTIVATION_STAGE_LABELS[stage.key] ?? stage.key}</p>
                  <p className="mt-2 text-2xl font-black text-white">{stage.count}</p>
                  <p className="mt-1 text-xs text-violet-200">{stage.rate}% of recorded registrations</p>
                  <p className="mt-1 text-xs text-slate-500">Event not recorded: {stage.notObserved}</p>
                  {stage.conversionFromPrevious !== null ? (
                    <p className="mt-1 text-xs text-slate-500">Ordered transition recorded: {stage.conversionFromPrevious}% · next event not recorded: {stage.notObservedFromPrevious}</p>
                  ) : null}
                </article>
              ))}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <article className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                <p className="text-xs text-emerald-200">Clinic returned</p>
                <p className="mt-1 text-xl font-bold text-white">{activationRetention.retention.returned} <span className="text-sm font-normal text-slate-400">({activationRetention.retention.returnedRate}% of {activationRetention.definition.returnEligible} eligible)</span></p>
              </article>
              <article className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
                <p className="text-xs text-amber-200">Clinic inactive</p>
                <p className="mt-1 text-xl font-bold text-white">{activationRetention.retention.inactive} <span className="text-sm font-normal text-slate-400">({activationRetention.retention.inactiveRate}% of {activationRetention.definition.inactiveEligible} eligible)</span></p>
              </article>
            </div>
            {activationRetention.acquisitionSources.length > 0 ? (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead className="text-slate-500"><tr><th className="px-2 py-2">Source</th><th className="px-2 py-2">UTM source</th><th className="px-2 py-2">UTM campaign</th><th className="px-2 py-2">Clinics</th></tr></thead>
                  <tbody>{activationRetention.acquisitionSources.map((source) => (
                    <tr key={`${source.source}:${source.utmSource}:${source.utmCampaign}:${source.utmContent}`} className="border-t border-slate-800 text-slate-300">
                      <td className="px-2 py-2">{source.source}</td><td className="px-2 py-2">{source.utmSource ?? '—'}</td><td className="px-2 py-2">{source.utmCampaign ?? '—'}</td><td className="px-2 py-2">{source.clinics}</td>
                    </tr>
                  ) )}</tbody>
                </table>
              </div>
            ) : null}
          </>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-slate-700 p-4 text-sm text-slate-400">Activation &amp; retention records are currently unavailable.</p>
        )}
      </section>

      <section className="rounded-[2rem] border border-slate-800 bg-slate-900/50 p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">فرص نية الشراء</h2>
            <p className="mt-1 text-xs text-slate-500">المصدر، الثقة، الصفحة المناسبة، وأول إجراء تحويل.</p>
          </div>
          <form method="get" className="flex flex-wrap gap-2">
            <select name="country" defaultValue={searchParams?.country ?? ''} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">كل الدول</option>
              {Object.entries(COUNTRY_LABELS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
            <select name="language" defaultValue={searchParams?.language ?? ''} className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">كل اللغات</option>
              <option value="ar">العربية</option>
              <option value="en">الإنجليزية</option>
              <option value="mixed">مختلط</option>
            </select>
            <button type="submit" className="rounded-xl border border-amber-400/40 px-4 py-2 text-sm text-amber-200">تصفية</button>
          </form>
        </div>

        {opportunities.length === 0 ? (
          <p className="mt-6 rounded-xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-500">
            لا توجد فرص مسجلة بعد.
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[980px] text-right text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="border-b border-slate-800">
                  <th className="px-3 py-3">الاستعلام</th>
                  <th className="px-3 py-3">السوق / اللغة</th>
                  <th className="px-3 py-3">الجمهور</th>
                  <th className="px-3 py-3">قوة النية</th>
                  <th className="px-3 py-3">المصدر والثقة</th>
                  <th className="px-3 py-3">الصفحة المناسبة</th>
                  <th className="px-3 py-3">الإجراء</th>
                </tr>
              </thead>
              <tbody>
                {opportunities.map((item) => (
                  <tr key={item.id} className="border-b border-slate-800/70 align-top">
                    <td className="px-3 py-4">
                      <p className="font-semibold text-white">{item.query}</p>
                      <p className="mt-1 text-xs text-slate-500">{item.intent}</p>
                    </td>
                    <td className="px-3 py-4 text-slate-300">
                      {COUNTRY_LABELS[item.country] ?? item.country} · {item.language}
                      <p className="mt-1 text-xs text-slate-500">{item.platform}</p>
                    </td>
                    <td className="px-3 py-4 text-slate-300">{audienceLabels[item.audience_type] ?? item.audience_type}</td>
                    <td className="px-3 py-4"><span className="font-bold text-amber-300">{item.purchase_intent_score}%</span></td>
                    <td className="px-3 py-4">
                      {item.source_url ? <a href={item.source_url} target="_blank" rel="noreferrer" className="text-cyan-300 underline">المصدر</a> : <span className="text-slate-500">غير متاح</span>}
                      <p className="mt-1 text-xs text-slate-500">{item.confidence} · {item.evidence_status}</p>
                    </td>
                    <td className="px-3 py-4">
                      {item.dentairec_page ? <Link href={item.dentairec_page} className="text-cyan-300 underline">{item.dentairec_page}</Link> : '—'}
                    </td>
                    <td className="px-3 py-4 text-slate-300">{item.conversion_action ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="font-bold text-white">ظهور المنصات الذكية</h2>
          <p className="mt-2 text-sm leading-7 text-slate-400">
            Google: قياسات SERP قابلة للاختبار. ChatGPT وGemini: يتطلبان جلسات مصادقة مستمرة أو اتصالات API/تجربة رسمية قبل اعتبار ظهور Dentairec مثبتاً.
          </p>
        </article>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5">
          <h2 className="font-bold text-white">مسار التحويل</h2>
          <p className="mt-2 text-sm leading-7 text-slate-400">
            زيارة تجارية ← طلب عرض/تسجيل ← تجربة ← اشتراك مدفوع. تظهر المصادر والUTM عندما يتم ربط الأحداث بالفرصة، من دون بيانات مرضى شخصية.
          </p>
        </article>
      </section>
    </div>
  );
}
