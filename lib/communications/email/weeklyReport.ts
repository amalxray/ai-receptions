import type { AnalyticsReport, KPI } from '@/lib/services/analytics/types';

export type WeeklyReportEmail = {
  text: string;
  html: string;
};

const SECTION_LABELS: Record<string, string> = {
  platform: 'نمو المنصة والماليات',
  prospecting: 'التسويق والاستقطاب',
  usage: 'الاستخدام',
};

const KPI_LABELS: Record<string, string> = {
  active_clinics: 'العيادات النشطة',
  new_clinics: 'العيادات الجديدة',
  members: 'الأعضاء',
  active_subscriptions: 'الاشتراكات النشطة',
  trial_subscriptions: 'الاشتراكات التجريبية',
  canceled_subscriptions: 'الاشتراكات الملغاة',
  net_payments: 'صافي المدفوعات',
  emails_sent: 'البريد المرسل',
  emails_delivered: 'البريد المسلم',
  emails_opened: 'البريد المفتوح',
  emails_clicked: 'النقرات',
  prospect_reply_rate: 'معدل رد prospects',
  patients: 'المرضى الجدد',
  appointments: 'الحجوزات',
  appointment_completion_rate: 'معدل إكمال الحجوزات',
  cancellations: 'الإلغاءات',
  noShows: 'عدم الحضور',
  conversations: 'المحادثات',
  ai_tokens: 'استهلاك AI',
};

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatValue(kpi: KPI): string {
  if (kpi.value === null) return 'غير متاح';
  if (kpi.unit === 'percent') return `${kpi.value}%`;
  if (kpi.unit === 'currency') return `${Math.round(kpi.value).toLocaleString('ar-EG')} ₪`;
  return Math.round(kpi.value).toLocaleString('ar-EG');
}

function formatChange(kpi: KPI): string {
  if (kpi.changePercent === null || kpi.changePercent === undefined) return '';
  const sign = kpi.changePercent > 0 ? '+' : '';
  return ` (${sign}${kpi.changePercent}% عن الفترة السابقة)`;
}

function labelFor(kpi: KPI): string {
  return KPI_LABELS[kpi.key] ?? kpi.label;
}

export function formatWeeklyReport(report: AnalyticsReport): WeeklyReportEmail {
  const periodLabel = `${new Date(report.period.from).toLocaleDateString('ar-EG')} — ${new Date(report.period.to).toLocaleDateString('ar-EG')}`;
  const textSections = report.sections.map((section) => {
    const lines = section.kpis.map((kpi) => `- ${labelFor(kpi)}: ${formatValue(kpi)}${formatChange(kpi)}`);
    return `${SECTION_LABELS[section.key] ?? section.label}\n${lines.join('\n')}`;
  });
  const text = [`تقرير Analytics الأسبوعي`, `الفترة: ${periodLabel}`, '', ...textSections].join('\n\n');

  const htmlSections = report.sections.map((section) => {
    const items = section.kpis
      .map((kpi) => `<li><strong>${escapeHtml(labelFor(kpi))}</strong>: ${escapeHtml(formatValue(kpi))}${escapeHtml(formatChange(kpi))}</li>`)
      .join('');
    return `<section><h2>${escapeHtml(SECTION_LABELS[section.key] ?? section.label)}</h2><ul>${items}</ul></section>`;
  }).join('');
  const html = `<!doctype html><html lang="ar" dir="rtl"><body style="font-family:Arial,sans-serif;color:#172033;line-height:1.7"><h1>تقرير Analytics الأسبوعي</h1><p>الفترة: ${escapeHtml(periodLabel)}</p>${htmlSections}<hr><p style="color:#667085;font-size:12px">الأرقام محسوبة حتمياً من قاعدة البيانات.</p></body></html>`;

  return { text, html };
}
