import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPublishedArticle } from '@/lib/services/askContent';

const mocks = vi.hoisted(() => ({
  article: null as Record<string, unknown> | null,
  filters: {} as Record<string, unknown>,
  rpc: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => {
      mocks.filters = {};
      const query: any = {};
      query.select = () => query;
      query.eq = (column: string, value: unknown) => {
        mocks.filters[column] = value;
        return query;
      };
      query.lte = (column: string, value: unknown) => {
        mocks.filters[`lte:${column}`] = value;
        return query;
      };
      query.maybeSingle = async () => {
        const article = mocks.article;
        const publishedAtLimit = Date.parse(String(mocks.filters['lte:published_at']));
        const matches = article
          && article.slug === mocks.filters.slug
          && article.status === mocks.filters.status
          && Date.parse(String(article.published_at)) <= publishedAtLimit;
        return { data: matches ? article : null, error: null };
      };
      return query;
    }),
    rpc: mocks.rpc,
  },
}));

vi.mock('@/lib/media/localStorageImages', () => ({
  localStorageImageUrl: (url: string | null | undefined) => url ?? null,
}));
vi.mock('@/lib/communications/links', () => ({
  getAppBaseUrl: () => 'https://www.dentairec.com',
}));
vi.mock('@/components/ask/ShareButtons', () => ({ default: () => null }));
vi.mock('@/components/ask/ArticleContentProse', () => ({ default: () => null }));
vi.mock('next/link', () => ({ default: () => null }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound }));

import AskArticlePage from '@/app/ask/article/[slug]/page';

const arabicSlug = 'لماذا-تختار-dentairec-لعيادات-الأسنان-ومراكز-الأشعة';

function article(overrides: Record<string, unknown> = {}) {
  return {
    id: 'article-id',
    title: 'مقال تجريبي',
    slug: arabicSlug,
    status: 'published',
    published_at: new Date(Date.now() - 60_000).toISOString(),
    content: '<p>محتوى تجريبي</p>',
    ...overrides,
  };
}

async function renderArticle(slug: string) {
  return AskArticlePage({ params: { slug } });
}

describe('/ask/article/[slug]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.article = article();
    mocks.rpc.mockResolvedValue({ error: null });
    mocks.notFound.mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND');
    });
  });

  it('finds an Arabic slug received in URL-encoded form', async () => {
    await expect(getPublishedArticle(encodeURIComponent(arabicSlug))).resolves.toMatchObject({
      slug: arabicSlug,
    });

    expect(mocks.filters.slug).toBe(arabicSlug);
    expect(mocks.filters.status).toBe('published');
    expect(mocks.filters['lte:published_at']).toBeTruthy();
  });

  it('finds an Arabic slug received decoded by Next.js', async () => {
    await expect(getPublishedArticle(arabicSlug)).resolves.toMatchObject({ slug: arabicSlug });
    expect(mocks.filters.slug).toBe(arabicSlug);
  });

  it('continues to find English slugs', async () => {
    mocks.article = article({ slug: 'dental-care-guide' });

    await expect(getPublishedArticle('dental-care-guide')).resolves.toMatchObject({
      slug: 'dental-care-guide',
    });
    expect(mocks.filters.slug).toBe('dental-care-guide');
  });

  it('calls notFound for a missing slug', async () => {
    await expect(renderArticle('missing-article')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it('calls notFound for an unpublished article', async () => {
    mocks.article = article({ status: 'draft' });

    await expect(renderArticle(arabicSlug)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });

  it('calls notFound when the publish time is in the future', async () => {
    mocks.article = article({ published_at: new Date(Date.now() + 60_000).toISOString() });

    await expect(renderArticle(arabicSlug)).rejects.toThrow('NEXT_NOT_FOUND');
    expect(mocks.notFound).toHaveBeenCalledOnce();
  });
});
