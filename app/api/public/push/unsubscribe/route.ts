import { NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const unsubscribeSchema = z.object({ endpoint: z.string().url().max(2048) });

export async function DELETE(req: Request) {
  const parsed = unsubscribeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid endpoint' }, { status: 400 });

  const { error } = await supabaseAdmin
    .from('push_subscriptions')
    .update({ is_active: false })
    .eq('endpoint', parsed.data.endpoint);
  if (error) return NextResponse.json({ error: 'Unable to disable push subscription' }, { status: 500 });
  return NextResponse.json({ data: { disabled: true } });
}
