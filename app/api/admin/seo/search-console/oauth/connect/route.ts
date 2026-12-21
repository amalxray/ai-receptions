import { NextResponse } from 'next/server';
import { requirePlatformAdmin, getPlatformAdmin } from '@/lib/services/platformAdmin';
import {
  createSearchConsoleAuthorizationUrl,
  isSearchConsoleOAuthConfigured,
  getMissingSearchConsoleOAuthSettings,
} from '@/lib/services/googleSearchConsoleOAuth';

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  if (!isSearchConsoleOAuthConfigured()) {
    return NextResponse.json({
      error: 'SEARCH_CONSOLE_OAUTH_NOT_CONFIGURED',
      missing_settings: getMissingSearchConsoleOAuthSettings(),
    }, { status: 503 });
  }
  const admin = await getPlatformAdmin();
  if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.redirect(
    createSearchConsoleAuthorizationUrl(admin.id, admin.user_id),
  );
}
