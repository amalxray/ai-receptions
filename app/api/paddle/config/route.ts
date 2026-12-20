import { NextResponse } from 'next/server';
import { PADDLE_CLIENT_TOKEN, PADDLE_ENV } from '@/lib/config/paddle';

export const dynamic = 'force-dynamic';

export async function GET() {
  if (!PADDLE_CLIENT_TOKEN) {
    return NextResponse.json({ error: 'PADDLE_CLIENT_TOKEN_NOT_CONFIGURED' }, { status: 503 });
  }

  return NextResponse.json({
    env: PADDLE_ENV,
    clientToken: PADDLE_CLIENT_TOKEN,
  });
}
