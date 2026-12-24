import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  maybeSingle: vi.fn(),
  single: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  state: {
    maybeRows: [],
    singleResult: { data: null, error: null },
  },
}));

vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: { from: mocks.from } }));

import { createPlatformArticle, PlatformArticleSlugConflictError, updatePlatformArticle } from '@/lib/services/platformContent';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.maybeRows = [];
  mocks.state.singleResult = { data: null, error: null };
  mocks.from.mockImplementation(() => {
    const query: Record<string, any> = {};
    for (const method of ['select', 'eq', 'insert', 'update']) query[method] = vi.fn(() => query);
    query.maybeSingle = vi.fn(async () => mocks.state.maybeRows.shift() ?? { data: null, error: null });
    query.single = vi.fn(async () => mocks.state.singleResult);
    return query;
  });
});

const payload = {
  title: 'Dental care guide',
  slug: 'dental-care-guide',
  content: '<p>Review-ready content</p>',
  status: 'draft',
};

describe('platform article idempotent persistence', () => {
  it('returns the existing same article on a repeated request without inserting a copy', async () => {
    const existing = { id: 'article-1', ...payload };
    mocks.state.maybeRows = [{ data: existing, error: null }];

    const result = await createPlatformArticle(payload);

    expect(result).toEqual({ article: existing, created: false });
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it('returns an existing generated article for the same request key even if regeneration differs', async () => {
    const existing = {
      id: 'generated-1',
      ...payload,
      title: 'Previous generated title',
      content: '<p>Previously generated full content</p>',
      generation_prompt: JSON.stringify({ request_key: 'stable-generation-key' }),
    };
    mocks.state.maybeRows = [{ data: existing, error: null }];

    await expect(createPlatformArticle({
      ...payload,
      title: 'Newly regenerated title',
      generation_prompt: JSON.stringify({ request_key: 'stable-generation-key' }),
    })).resolves.toEqual({ article: existing, created: false });
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it('preserves a different existing article and returns a slug conflict', async () => {
    mocks.state.maybeRows = [{ data: { id: 'published-1', ...payload, title: 'Existing published title', status: 'published' }, error: null }];

    await expect(createPlatformArticle({ ...payload, status: 'published' })).rejects.toMatchObject({
      name: 'PlatformArticleSlugConflictError',
      articleId: 'published-1',
    });
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it('converges a concurrent unique-slug insert retry to the same stored article', async () => {
    const existing = { id: 'article-race', ...payload };
    mocks.state.maybeRows = [
      { data: null, error: null },
      { data: existing, error: null },
    ];
    mocks.state.singleResult = {
      data: null,
      error: { code: '23505', message: 'duplicate key violates unique constraint platform_articles_slug_key' },
    };

    await expect(createPlatformArticle(payload)).resolves.toEqual({ article: existing, created: false });
    expect(mocks.from).toHaveBeenCalledTimes(3);
  });

  it('rejects an update that would take another article slug without updating either row', async () => {
    mocks.state.maybeRows = [{ data: { id: 'other-article', slug: payload.slug }, error: null }];

    await expect(updatePlatformArticle('article-1', payload)).rejects.toBeInstanceOf(PlatformArticleSlugConflictError);
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });
});
