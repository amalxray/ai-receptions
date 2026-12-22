import { NextResponse } from 'next/server';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { Ga4ReadError, getGa4Summary } from '@/lib/services/googleGa4';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function dateOnly(value: string | null, fallback: string): string {
  if (!value) return fallback;
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
}

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const url = new URL(req.url);
  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const from = dateOnly(url.searchParams.get('from'), monthAgo);
  const to = dateOnly(url.searchParams.get('to'), today);

  try {
    const data = await getGa4Summary(from, to);
    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json(
      {
        error: 'GA4_READ_FAILED',
        stage: error instanceof Ga4ReadError ? error.stage : 'unknown',
        message: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 502 },
    );
  }
}
