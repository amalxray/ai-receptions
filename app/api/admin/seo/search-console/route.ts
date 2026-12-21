import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { getSearchConsoleSummary } from '@/lib/services/googleSearchConsole';
import { logEvent } from '@/lib/server/logging';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function dateOnly(value: string | null, fallback: string): string {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
}

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const url = new URL(req.url);
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const startDate = dateOnly(url.searchParams.get('from'), monthAgo);
  const endDate = dateOnly(url.searchParams.get('to'), today);
  const rawLimit = url.searchParams.get('limit');
  let limit = 25;

  if (rawLimit !== null) {
    if (!/^\d+$/.test(rawLimit)) {
      return NextResponse.json({ error: 'INVALID_LIMIT' }, { status: 400 });
    }
    limit = Number(rawLimit);
  }

  try {
    const data = await getSearchConsoleSummary(startDate, endDate, limit);
    return NextResponse.json({ data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (message === 'INVALID_DATE_RANGE' || message === 'DATE_RANGE_TOO_LARGE') {
      return NextResponse.json({ error: message }, { status: 400 });
    }

    if (message === 'SEARCH_CONSOLE_OAUTH_NOT_CONNECTED') {
      logEvent('search_console_read_failed', { reason: 'oauth_not_connected' }, 'warn');
      return NextResponse.json({
        error: 'SEARCH_CONSOLE_OAUTH_NOT_CONNECTED',
        message: 'لم يتم تفويض حساب Google لقراءة Search Console بعد.',
      }, { status: 409 });
    }

    if (error instanceof Error && error.name === 'SearchConsoleReadError') {
      const details = error as Error & {
        status: number | null;
        reason: string | null;
      };
      logEvent('search_console_google_api_failed', {
        http_status: details.status,
        google_reason: details.reason,
        property: 'https://www.dentairec.com/',
      }, 'error');

      if (details.status === 403) {
        return NextResponse.json({
          error: 'SEARCH_CONSOLE_PERMISSION_DENIED',
          message: 'الحساب المفوض ليس له صلاحية قراءة على خاصية Dentairec في Search Console.',
        }, { status: 502 });
      }
      if (details.status === 401) {
        return NextResponse.json({
          error: 'SEARCH_CONSOLE_AUTH_EXPIRED',
          message: 'انتهت صلاحية تفويض Google؛ يلزم إعادة التفويض للحساب المالك.',
        }, { status: 502 });
      }
      return NextResponse.json({
        error: 'SEARCH_CONSOLE_GOOGLE_API_ERROR',
        message: 'تعذر استدعاء Google Search Console حالياً؛ راجع السجل التقني للإكمال.',
      }, { status: 502 });
    }

    logEvent('search_console_read_failed', { reason: message }, 'error');
    return NextResponse.json(
      { error: 'SEARCH_CONSOLE_READ_FAILED', message: 'تعذر قراءة بيانات Search Console حالياً.' },
      { status: 502 },
    );
  }
}
