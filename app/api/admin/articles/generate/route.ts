import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import { createPlatformArticle, PlatformArticleSlugConflictError } from '@/lib/services/platformContent';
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
    const requestKey = createHash('sha256').update(JSON.stringify({
      topic: parsed.data.topic.trim(),
      keywords: parsed.data.keywords ?? [],
      targetAudience: parsed.data.targetAudience?.trim() ?? null,
    })).digest('hex').slice(0, 24);
    const { article: savedArticle, created } = await createPlatformArticle({
      ...draft,
      // Stable request identity and slug make a retry after a lost response
      // converge on the same article row, including concurrent retry races.
      slug: `generated-article-${requestKey}`,
      ai_generated: true,
      generation_prompt: JSON.stringify({
        request_key: requestKey,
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
      slug: `generated-article-${requestKey}`,
      title: draft.title,
      idempotent: !created,
    }, { status: created ? 201 : 200 });
  } catch (error) {
    if (error instanceof PlatformArticleSlugConflictError) {
      return NextResponse.json({ error: 'ARTICLE_SLUG_CONFLICT', article_id: error.articleId }, { status: 409 });
    }
    logEvent('platform_article_persistence_failed', {
      error: error instanceof Error ? error.message : 'Unknown persistence error',
    }, 'error');
    return NextResponse.json({ error: 'ARTICLE_SAVE_FAILED' }, { status: 500 });
  }
}
