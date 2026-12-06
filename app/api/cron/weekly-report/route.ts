import { NextResponse } from 'next/server';
import { getEmailProvider } from '@/lib/communications/email/provider';
import { formatWeeklyReport } from '@/lib/communications/email/weeklyReport';
import { logEvent } from '@/lib/server/logging';
import { buildAnalyticsReport } from '@/lib/services/analytics/reportBuilder';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function weeklyPeriod(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000);
  return { from: from.toISOString(), to: to.toISOString() };
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    logEvent('weekly_report_cron_secret_missing', {}, 'error');
    return NextResponse.json({ error: 'Cron secret is not configured' }, { status: 503 });
  }

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token !== cronSecret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const recipient = process.env.ANALYTICS_REPORT_EMAIL?.trim();
  if (!recipient) {
    logEvent('weekly_report_recipient_missing', {}, 'error');
    return NextResponse.json({ error: 'Analytics report recipient is not configured' }, { status: 500 });
  }

  try {
    const report = await buildAnalyticsReport(weeklyPeriod());
    const content = formatWeeklyReport(report);
    const provider = getEmailProvider();
    if (provider.name !== 'resend') {
      logEvent('weekly_report_delivery_unavailable', { provider: provider.name }, 'error');
      return NextResponse.json({ error: 'Resend email provider is not configured' }, { status: 500 });
    }

    const result = await provider.send({
      to: recipient,
      subject: 'تقرير Analytics الأسبوعي',
      text: content.text,
      html: content.html,
    });
    logEvent('weekly_report_sent', { recipient, resend_id: result.id, period: report.period });
    return NextResponse.json({ data: { sent: true, email_id: result.id, period: report.period } });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logEvent('weekly_report_send_failed', { error: message }, 'error');
    return NextResponse.json({ error: 'Weekly report delivery failed' }, { status: 500 });
  }
}
