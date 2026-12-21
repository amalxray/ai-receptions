import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import {
  getSearchConsoleOAuthStatus,
  getMissingSearchConsoleOAuthSettings,
  isSearchConsoleOAuthConfigured,
} from '@/lib/services/googleSearchConsoleOAuth';
import { logEvent } from '@/lib/server/logging';

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  if (!isSearchConsoleOAuthConfigured()) {
    return NextResponse.json({
      configured: false,
      missing_settings: getMissingSearchConsoleOAuthSettings(),
    });
  }
  try {
    const status = await getSearchConsoleOAuthStatus();
    return NextResponse.json({ configured: true, ...status });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logEvent('search_console_oauth_status_failed', { reason: message }, 'error');
    return NextResponse.json({
      configured: false,
      error: 'SEARCH_CONSOLE_OAUTH_STATUS_FAILED',
      message: 'تعذر التحقق من حالة تفويض Search Console حالياً.',
    }, { status: 502 });
  }
}
