import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return NextResponse.json({ error: 'Web Push is not configured' }, { status: 503 });
  return NextResponse.json({ data: { public_key: key } }, { headers: { 'Cache-Control': 'private, max-age=300' } });
}
