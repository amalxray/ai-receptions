import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import {
  getSearchConsoleOAuthStatus,
  getMissingSearchConsoleOAuthSettings,
  isSearchConsoleOAuthConfigured,
} from '@/lib/services/googleSearchConsoleOAuth';

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  if (!isSearchConsoleOAuthConfigured()) {
    return NextResponse.json({
      configured: false,
      missing_settings: getMissingSearchConsoleOAuthSettings(),
    });
  }
  const status = await getSearchConsoleOAuthStatus();
  return NextResponse.json({ configured: true, ...status });
}
