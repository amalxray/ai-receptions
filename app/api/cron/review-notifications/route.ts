import { NextResponse } from 'next/server';
import { logEvent } from '@/lib/server/logging';
import { retryPendingReviewNotifications } from '@/lib/services/reviewNotificationDelivery';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    logEvent('review_notification_cron_unconfigured', { reason: 'cron_secret_missing' }, 'error');
    return NextResponse.json({ error: 'Cron authorization is not configured' }, { status: 503 });
  }
  if (request.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await retryPendingReviewNotifications();
    logEvent('review_notification_cron_finished', result);
    return NextResponse.json({ data: result });
  } catch (error) {
    logEvent('review_notification_cron_failed', {
      error: error instanceof Error ? error.message : String(error),
    }, 'error');
    return NextResponse.json({ error: 'Review notification retry failed' }, { status: 500 });
  }
}