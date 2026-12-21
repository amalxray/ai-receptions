import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { getSearchConsoleSummary } from '@/lib/services/googleSearchConsole';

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
    return NextResponse.json(
      { error: 'SEARCH_CONSOLE_READ_FAILED', message },
      { status: 502 },
    );
  }
}
