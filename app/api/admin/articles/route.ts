import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePlatformAdmin } from '@/lib/services/platformAdmin';
import {
  createPlatformArticle,
  listRows,
  PlatformArticleSlugConflictError,
  slugify,
} from '@/lib/services/platformContent';

const schema = z.object({
  title: z.string().min(1).max(300),
  slug: z.string().min(1).max(150).optional().nullable(),
  excerpt: z.string().max(900).optional().nullable(),
  content: z.string().min(1),
  featured_image_id: z.string().uuid().optional().nullable(),
  featured_image_url: z.string().url().max(1000).optional().nullable(),
  seo_title: z.string().max(300).optional().nullable(),
  seo_description: z.string().max(160).optional().nullable(),
  category: z.string().max(60).optional().nullable(),
  tags: z.array(z.string().max(40)).optional().nullable(),
  status: z.enum(['draft', 'pending_review', 'published', 'rejected', 'archived']).default('draft'),
  published_at: z.string().optional().nullable(),
  is_featured: z.boolean().default(false),
});

export async function GET(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  try {
    return NextResponse.json({ data: await listRows('platform_articles', 'published_at') });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const gate = await requirePlatformAdmin(req);
  if (!gate.ok) return NextResponse.json({ error: 'Unauthorized' }, { status: gate.status });
  try {
    const body = await req.json();
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Invalid payload', details: parsed.error.errors }, { status: 400 });
    const data: Record<string, unknown> = { ...parsed.data };
    data.slug = typeof data.slug === 'string' && data.slug.trim() ? data.slug.trim() : slugify(String(data.title));
    if (data.status === 'published') {
      if (!data.published_at) data.published_at = new Date().toISOString();
      data.reviewed_by = gate.admin.user_id;
      data.reviewed_at = new Date().toISOString();
    }
    const result = await createPlatformArticle(data);
    return NextResponse.json({ data: result.article, idempotent: !result.created }, { status: result.created ? 201 : 200 });
  } catch (err) {
    if (err instanceof PlatformArticleSlugConflictError) {
      return NextResponse.json({ error: 'ARTICLE_SLUG_CONFLICT', article_id: err.articleId }, { status: 409 });
    }
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error' }, { status: 500 });
  }
}
