import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';

const idSchema = z.string().uuid();
const rescheduleSchema = z.object({
  scheduled_at: z.string().datetime({ offset: true }),
}).strict();

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const gate = await requirePlatformAdmin(request);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  if (!idSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: 'INVALID_SCHEDULE_ID' }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }
  const parsed = rescheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_SCHEDULE_TIME' }, { status: 400 });
  }
  if (Date.parse(parsed.data.scheduled_at) <= Date.now()) {
    return NextResponse.json({ error: 'SCHEDULE_TIME_MUST_BE_IN_THE_FUTURE' }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from('article_generation_schedule')
    .update({
      scheduled_at: parsed.data.scheduled_at,
      status: 'pending',
      locked_at: null,
      last_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.id)
    .in('status', ['pending', 'failed'])
    .is('generated_article_id', null)
    .is('locked_at', null)
    .select('id, scheduled_at, status')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'SCHEDULE_RESCHEDULE_FAILED' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'SCHEDULE_NOT_RESCHEDULABLE' }, { status: 409 });
  }
  return NextResponse.json({ data });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } },
) {
  const gate = await requirePlatformAdmin(request);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  if (!idSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: 'INVALID_SCHEDULE_ID' }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from('article_generation_schedule')
    .update({ status: 'cancelled', locked_at: null, updated_at: new Date().toISOString() })
    .eq('id', params.id)
    .eq('status', 'pending')
    .is('locked_at', null)
    .select('id, status')
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'SCHEDULE_CANCEL_FAILED' }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: 'SCHEDULE_NOT_CANCELLABLE' }, { status: 409 });
  }
  return NextResponse.json({ data });
}
