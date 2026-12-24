import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';

const idSchema = z.string().uuid();
const rescheduleSchema = z.object({
  scheduled_at: z.string().datetime({ offset: true }),
  slug: z.string().trim().min(1).max(150).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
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

  const { data: current, error: currentError } = await supabaseAdmin
    .from('article_generation_schedule')
    .select('id, slug, status, locked_at, generated_article_id, generated_draft')
    .eq('id', params.id)
    .maybeSingle();
  if (currentError) return NextResponse.json({ error: 'SCHEDULE_RESCHEDULE_FAILED' }, { status: 500 });
  if (!current || !['pending', 'failed'].includes(current.status) || current.locked_at || current.generated_article_id) {
    return NextResponse.json({ error: 'SCHEDULE_NOT_RESCHEDULABLE' }, { status: 409 });
  }

  const slug = parsed.data.slug ?? current.slug;
  if (slug !== current.slug) {
    const { data: existingArticle, error: articleLookupError } = await supabaseAdmin
      .from('platform_articles')
      .select('id')
      .eq('slug', slug)
      .maybeSingle();
    if (articleLookupError) return NextResponse.json({ error: 'ARTICLE_SLUG_CHECK_FAILED' }, { status: 500 });
    if (existingArticle) return NextResponse.json({ error: 'ARTICLE_SLUG_ALREADY_EXISTS' }, { status: 409 });
  }

  const update: Record<string, unknown> = {
    scheduled_at: parsed.data.scheduled_at,
    slug,
    status: 'pending',
    locked_at: null,
    last_error: null,
    updated_at: new Date().toISOString(),
  };
  if (current.generated_draft && typeof current.generated_draft === 'object' && !Array.isArray(current.generated_draft)) {
    update.generated_draft = { ...(current.generated_draft as Record<string, unknown>), slug };
  }

  const { data, error } = await supabaseAdmin
    .from('article_generation_schedule')
    .update(update)
    .eq('id', params.id)
    .in('status', ['pending', 'failed'])
    .is('generated_article_id', null)
    .is('locked_at', null)
    .select('id, scheduled_at, status')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'SCHEDULE_SLUG_ALREADY_EXISTS' }, { status: 409 });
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
