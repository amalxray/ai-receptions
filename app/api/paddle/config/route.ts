import { NextResponse } from 'next/server';
import { PADDLE_CLIENT_TOKEN, PADDLE_ENV } from '@/lib/config/paddle';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    environment: PADDLE_ENV,
    clientToken: PADDLE_CLIENT_TOKEN,
  });
}
