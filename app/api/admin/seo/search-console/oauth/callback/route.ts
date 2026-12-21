import { NextResponse } from 'next/server';
import { requirePlatformAdmin, getPlatformAdmin } from '@/lib/services/platformAdmin';
import {
  finishSearchConsoleAuthorization,
  verifySearchConsoleOAuthState,
} from '@/lib/services/googleSearchConsoleOAuth';

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  const url = new URL(req.url);
  const stateValue = url.searchParams.get('state');
  const state = stateValue ? verifySearchConsoleOAuthState(stateValue) : null;
  if (!state) return NextResponse.json({ error: 'INVALID_OAUTH_STATE' }, { status: 400 });

  const admin = await getPlatformAdmin();
  if (!admin || admin.id !== state.admin_id || admin.user_id !== state.user_id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const providerError = url.searchParams.get('error');
  if (providerError) {
    return NextResponse.redirect(new URL('/admin/seo?search_console=denied', url.origin));
  }
  const code = url.searchParams.get('code');
  if (!code) return NextResponse.json({ error: 'GOOGLE_OAUTH_CODE_MISSING' }, { status: 400 });
  try {
    await finishSearchConsoleAuthorization(code);
    return NextResponse.redirect(new URL('/admin/seo?search_console=connected', url.origin));
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ error: 'SEARCH_CONSOLE_OAUTH_FAILED', message }, { status: 502 });
  }
}
