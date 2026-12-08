import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { createRow } from '@/lib/services/platformContent';
import { generateArticleDraft } from '@/lib/services/marketing/articleWorkflow';
import { logEvent } from '@/lib/server/logging';

const requestSchema = z.object({
  topic: z.string().trim().min(1).max(500),
  keywords: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  targetAudience: z.string().trim().max(160).optional(),
}).strict();

export async function POST(request: Request) {
  const authorization = await requirePlatformAdmin(request);
  if (!authorization.ok) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: authorization.status });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'INVALID_JSON' }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'INVALID_ARTICLE_REQUEST', details: parsed.error.issues }, { status: 400 });
  }
  if (!parsed.data.topic) {
    return NextResponse.json({ error: 'INVALID_ARTICLE_REQUEST' }, { status: 400 });
  }

  let draft: Awaited<ReturnType<typeof generateArticleDraft>>;
  try {
    draft = await generateArticleDraft({
      topic: parsed.data.topic,
      keywords: parsed.data.keywords,
      targetAudience: parsed.data.targetAudience,
      destination: 'platform',
    });
  } catch (error) {
    logEvent('platform_article_generation_failed', {
      error: error instanceof Error ? error.message : 'Unknown generation error',
    }, 'error');
    return NextResponse.json({ error: 'ARTICLE_GENERATION_FAILED' }, { status: 502 });
  }

  try {
    const savedArticle = await createRow('platform_articles', {
      ...draft,
      ai_generated: true,
      generation_prompt: JSON.stringify({
        topic: parsed.data.topic,
        keywords: parsed.data.keywords ?? [],
        targetAudience: parsed.data.targetAudience ?? null,
      }),
      published_at: null,
      is_featured: false,
    });
    if (
      typeof savedArticle !== 'object'
      || savedArticle === null
      || !('id' in savedArticle)
      || typeof savedArticle.id !== 'string'
    ) {
      throw new Error('Article persistence returned no id');
    }

    return NextResponse.json({
      articleId: savedArticle.id,
      slug: draft.slug,
      title: draft.title,
    }, { status: 201 });
  } catch (error) {
    logEvent('platform_article_persistence_failed', {
      error: error instanceof Error ? error.message : 'Unknown persistence error',
    }, 'error');
    return NextResponse.json({ error: 'ARTICLE_SAVE_FAILED' }, { status: 500 });
  }
}
