import Link from 'next/link';
import { BarChart3, ChevronLeft, Clock3 } from 'lucide-react';
import type { ReactNode } from 'react';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { buildAnalyticsReport } from '@/lib/services/analytics/reportBuilder';
import type { AnalyticsReport, KPI, Period } from '@/lib/services/analytics/types';

type RangeDays = 7 | 30 | 90;
type SupplementalMetrics = { members: number; netPayments: number };

const RANGE_OPTIONS: Array<{ value: RangeDays; label: string }> = [
  { value: 7, label: '7 أيام' },
  { value: 30, label: '30 يوماً' },
  { value: 90, label: '90 يوماً' },
];

const KPI_LABELS: Record<string, string> = {
  active_clinics: 'العيادات النشطة',
  new_clinics: 'العيادات الجديدة',
  active_subscriptions: 'الاشتراكات النشطة',
  trial_subscriptions: 'الاشتراكات التجريبية',
  canceled_subscriptions: 'الاشتراكات الملغاة',
  subscription_conversion_rate: 'معدل تحويل الاشتراك',
  emails_sent: 'البريد المرسل',
  emails_opened: 'البريد المفتوح',
  prospect_reply_rate: 'معدل الرد',
  patients: 'المرضى الجدد',
  appointments: 'الحجوزات',
  appointment_completion_rate: 'معدل إكمال الحجوزات',
  conversations: 'المحادثات',
};

const USAGE_ERROR_LABELS: Record<string, string> = {
  patients: 'المرضى',
  appointments: 'المواعيد',
  conversations: 'المحادثات',
  'ai usage': 'استهلاك الذكاء الاصطناعي',
};

function makePeriod(days: RangeDays): Period {
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

function parseRange(value: string | string[] | undefined): RangeDays {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (candidate === '7') return 7;
  if (candidate === '90') return 90;
  return 30;
}

async function loadSupplementalMetrics(period: Period): Promise<SupplementalMetrics> {
  const [members, payments] = await Promise.all([
    supabaseAdmin.from('clinic_users').select('id', { count: 'exact', head: true }).is('deleted_at', null),
    supabaseAdmin
      .from('clinic_payments')
      .select('direction, amount')
      .eq('status', 'recorded')
      .is('voided_at', null)
      .gte('created_at', period.from)
      .lte('created_at', period.to),
  ]);

  if (members.error) throw new Error(`members: ${members.error.message}`);
  if (payments.error) throw new Error(`payments: ${payments.error.message}`);

  const netPayments = ((payments.data ?? []) as Array<{ direction: string; amount: number | string }>).reduce(
    (total, payment) => total + (payment.direction === 'refund' ? -Number(payment.amount) : Number(payment.amount)),
    0,
  );
  return { members: members.count ?? 0, netPayments };
}

function findKpi(report: AnalyticsReport, key: string): KPI | undefined {
  return report.sections.flatMap((section) => section.kpis).find((kpi) => kpi.key === key);
}

function displayValue(kpi: KPI | undefined, fallback?: number): string {
  if (!kpi && fallback === undefined) return '—';
  const value = kpi?.value ?? fallback;
  if (value === null || value === undefined) return 'غير متاح';
  if (kpi?.unit === 'percent') return `${value}%`;
  if (kpi?.unit === 'currency') return `${Math.round(value).toLocaleString('ar-EG')} ₪`;
  return Math.round(value).toLocaleString('ar-EG');
}

function changeLabel(kpi: KPI | undefined): string | null {
  if (!kpi || kpi.changePercent === null || kpi.changePercent === undefined) return null;
  const sign = kpi.changePercent > 0 ? '+' : '';
  return `${sign}${kpi.changePercent}% مقارنة بالفترة السابقة`;
}

function KpiCard({ kpi, fallback, title }: { kpi?: KPI; fallback?: number; title?: string }) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
      <p className="text-xs text-slate-400">{title ?? (kpi ? KPI_LABELS[kpi.key] ?? kpi.label : 'المؤشر')}</p>
      <p className="mt-2 text-2xl font-bold tabular-nums text-white">{displayValue(kpi, fallback)}</p>
      {changeLabel(kpi) && <p className="mt-2 text-xs text-amber-200/80">{changeLabel(kpi)}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-[2rem] border border-slate-800 bg-slate-900/50 p-5 sm:p-6">
      <h2 className="mb-4 text-lg font-semibold text-white">{title}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

export default async function AdminAnalyticsPage({
  searchParams,
}: {
  searchParams?: { range?: string | string[] };
}) {
  const range = parseRange(searchParams?.range);
  const period = makePeriod(range);
  let report: AnalyticsReport;
  let supplemental: SupplementalMetrics;
  try {
    [report, supplemental] = await Promise.all([
      buildAnalyticsReport(period),
      loadSupplementalMetrics(period),
    ]);
  } catch (error) {
    logEvent('admin_analytics_load_failed', {
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    return (
      <div className="space-y-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-6 text-right text-slate-200" dir="rtl" role="alert">
        <h1 className="text-xl font-bold text-white">تعذر تحميل التحليلات</h1>
        <p className="text-sm leading-6 text-slate-300">حدث خطأ أثناء قراءة بيانات التقرير. أعد تحميل الصفحة، وإذا استمر الخطأ فراجع سجل الخادم.</p>
        <Link href="/admin" className="inline-flex text-sm font-semibold text-amber-300 hover:text-amber-200">العودة إلى لوحة المالك</Link>
      </div>
    );
  }

  const activeClinics = findKpi(report, 'active_clinics');
  const newClinics = findKpi(report, 'new_clinics');
  const activeSubscriptions = findKpi(report, 'active_subscriptions');
  const trialSubscriptions = findKpi(report, 'trial_subscriptions');
  const canceledSubscriptions = findKpi(report, 'canceled_subscriptions');
  const conversion = findKpi(report, 'subscription_conversion_rate');
  const sent = findKpi(report, 'emails_sent');
  const opened = findKpi(report, 'emails_opened');
  const replyRate = findKpi(report, 'prospect_reply_rate');
  const patients = findKpi(report, 'patients');
  const appointments = findKpi(report, 'appointments');
  const completion = findKpi(report, 'appointment_completion_rate');
  const conversations = findKpi(report, 'conversations');

  return (
    <div className="space-y-6" dir="rtl">
      <div className="flex flex-col gap-4 rounded-[2rem] border border-amber-500/20 bg-gradient-to-l from-amber-500/10 to-slate-900/50 p-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-3"><BarChart3 className="h-6 w-6 text-amber-300" /><h1 className="text-2xl font-bold text-white">تحليلات المنصة</h1></div>
          <p className="mt-2 text-sm text-slate-400">مؤشرات حتمية محسوبة من قاعدة البيانات مع مقارنة بالفترة السابقة.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {RANGE_OPTIONS.map((option) => (
            <Link key={option.value} href={`/admin/analytics?range=${option.value}`} className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${range === option.value ? 'bg-amber-400 text-slate-950' : 'border border-slate-700 text-slate-300 hover:border-amber-400/60 hover:text-white'}`}>
              {option.label}
            </Link>
          ))}
        </div>
      </div>

      <Section title="نمو المنصة">
        <KpiCard kpi={activeClinics} /><KpiCard kpi={newClinics} /><KpiCard fallback={supplemental.members} title="الأعضاء" />
      </Section>
      <Section title="الاشتراكات والإيرادات">
        <KpiCard kpi={activeSubscriptions} /><KpiCard kpi={trialSubscriptions} /><KpiCard kpi={canceledSubscriptions} /><KpiCard fallback={supplemental.netPayments} title="صافي المدفوعات" />
      </Section>
      <Section title="الاستخدام">
        <KpiCard kpi={patients} /><KpiCard kpi={appointments} /><KpiCard kpi={completion} /><KpiCard kpi={conversations} />
      </Section>
      {report.warnings && report.warnings.length > 0 && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100" role="status">
          تعذر تحميل بعض المؤشرات: {report.warnings.map((source) => USAGE_ERROR_LABELS[source] ?? source).join('، ')}. عُرضت بقية المؤشرات، والقيم المتأثرة تظهر كغير متاحة.
        </div>
      )}
      <Section title="التسويق">
        <KpiCard kpi={sent} title="البريد المرسل" /><KpiCard kpi={opened} title="البريد المفتوح" /><KpiCard kpi={replyRate} title="معدل الرد" /><KpiCard kpi={conversion} title="تحويل الاشتراك" />
      </Section>

      <div className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-950/40 p-4 text-xs leading-6 text-slate-400">
        <Clock3 className="mt-1 h-4 w-4 shrink-0 text-amber-300" />
        <p>الفترة: {new Date(report.period.from).toLocaleDateString('ar-EG')} — {new Date(report.period.to).toLocaleDateString('ar-EG')}. معدل تحويل الاشتراك مؤشر حالي تقريبي، لأن سجل دورة حياة الاشتراكات التاريخي غير متاح بعد.</p>
      </div>
      <Link href="/admin" className="inline-flex items-center gap-1 text-sm text-amber-300 hover:text-amber-200">العودة إلى لوحة المالك <ChevronLeft className="h-4 w-4" /></Link>
    </div>
  );
}
