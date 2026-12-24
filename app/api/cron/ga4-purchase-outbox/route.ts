import { NextResponse } from 'next/server';
import { dispatchPendingVerifiedPurchases } from '@/lib/analytics/ga4MeasurementProtocol';
import { logEvent } from '@/lib/server/logging';

export const runtime = 'nodejs';

export async function GET(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    logEvent('ga4_purchase_outbox_cron_unconfigured', { reason: 'cron_secret_missing' }, 'error');
    return NextResponse.json({ error: 'Cron authentication is not configured' }, { status: 503 });
  }
  if (req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await dispatchPendingVerifiedPurchases(25);
    logEvent('ga4_purchase_outbox_cron_finished', result);
    return NextResponse.json({ data: result });
  } catch (error) {
    logEvent('ga4_purchase_outbox_cron_failed', {
      error: error instanceof Error ? error.message : 'Unknown cron error',
    }, 'error');
    return NextResponse.json({ error: 'GA4 purchase retry job failed' }, { status: 500 });
  }
}
