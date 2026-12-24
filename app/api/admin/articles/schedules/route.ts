import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { supabaseAdmin } from '@/lib/supabase/admin';

const createScheduleSchema = z.object({
  topic: z.string().trim().min(1).max(500),
  category: z.string().trim().min(1).max(60),
  slug: z.string().trim().min(1).max(150).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  scheduled_at: z.string().datetime({ offset: true }),
  keywords: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  target_audience: z.string().trim().max(160).optional().nullable(),
}).strict();

export async function GET(request: Request) {
  const gate = await requirePlatformAdmin(request);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  const { data, error } = await supabaseAdmin
    .from('article_generation_schedule')
    .select('id, topic, category, slug, keywords, target_audience, scheduled_at, status, generated_article_id, locked_at, last_error, notification_sent_at, notification_error, created_at')
    .order('scheduled_at', { ascending: true })
    .limit(100);

  if (error) {
    return NextResponse.json({ error: 'SCHEDULE_LIST_FAILED' }, { status: 500 });
  }
  const schedules = data ?? [];
  const articleIds = schedules
    .map((schedule) => schedule.generated_article_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);

  if (articleIds.length === 0) {
    return NextResponse.json({ data: schedules });
  }

  const { data: articles, error: articleError } = await supabaseAdmin
    .from('platform_articles')
    .select('id, status, published_at')
    .in('id', Array.from(new Set(articleIds)));

  if (articleError) {
    return NextResponse.json({ error: 'SCHEDULE_ARTICLE_STATUS_FAILED' }, { status: 500 });
  }

  const articleById = new Map(
    (articles ?? []).map((article) => [article.id, {
      article_status: article.status,
      article_published_at: article.published_at,
    }]),
  );

  return NextResponse.json({
    data: schedules.map((schedule) => ({
      ...schedule,
      ...(typeof schedule.generated_article_id === 'string'
        ? articleById.get(schedule.generated_article_id) ?? {}
        : {}),
    })),
  });
}

export async function POST(request: Request) {
  const gate = await requirePlatformAdmin(request);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  const parsed = createScheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_SCHEDULE', details: parsed.error.issues }, { status: 400 });
  }
  if (Date.parse(parsed.data.scheduled_at) <= Date.now()) {
    return NextResponse.json({ error: 'SCHEDULE_TIME_MUST_BE_IN_THE_FUTURE' }, { status: 400 });
  }

  const { data: existingArticle, error: articleLookupError } = await supabaseAdmin
    .from('platform_articles')
    .select('id')
    .eq('slug', parsed.data.slug)
    .maybeSingle();
  if (articleLookupError) {
    return NextResponse.json({ error: 'ARTICLE_SLUG_CHECK_FAILED' }, { status: 500 });
  }
  if (existingArticle) {
    return NextResponse.json({ error: 'ARTICLE_SLUG_ALREADY_EXISTS' }, { status: 409 });
  }

  const { data, error } = await supabaseAdmin
    .from('article_generation_schedule')
    .insert({
      ...parsed.data,
      target_audience: parsed.data.target_audience?.trim() || null,
    })
    .select('id, topic, category, slug, keywords, target_audience, scheduled_at, status, created_at')
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json({ error: 'SCHEDULE_SLUG_ALREADY_EXISTS' }, { status: 409 });
    }
    return NextResponse.json({ error: 'SCHEDULE_CREATE_FAILED' }, { status: 500 });
  }
  return NextResponse.json({ data }, { status: 201 });
}
