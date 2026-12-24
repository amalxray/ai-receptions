import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  createPlatformArticle: vi.fn(),
  listRows: vi.fn(),
  slugify: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({ requirePlatformAdmin: mocks.requirePlatformAdmin }));
vi.mock('@/lib/services/platformContent', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/services/platformContent')>(),
  createPlatformArticle: mocks.createPlatformArticle,
  listRows: mocks.listRows,
  slugify: mocks.slugify,
}));

import { POST } from '@/app/api/admin/articles/route';
import { PlatformArticleSlugConflictError } from '@/lib/services/platformContent';

function request(body: Record<string, unknown>) {
  return new Request('http://localhost/api/admin/articles', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePlatformAdmin.mockResolvedValue({ ok: true, admin: { user_id: 'admin-user' } });
  mocks.slugify.mockReturnValue('dental-care-guide');
});

describe('POST /api/admin/articles idempotent save', () => {
  it('uses a deterministic title slug and returns an existing article for an idempotent retry', async () => {
    mocks.createPlatformArticle.mockResolvedValue({
      article: { id: 'article-1', title: 'Dental care guide', slug: 'dental-care-guide', status: 'draft' },
      created: false,
    });

    const response = await POST(request({ title: 'Dental care guide', content: '<p>Complete draft</p>' }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ idempotent: true, data: { id: 'article-1', status: 'draft' } });
    expect(mocks.createPlatformArticle).toHaveBeenCalledWith(expect.objectContaining({ slug: 'dental-care-guide' }));
  });

  it('returns a conflict without replacing an existing article at a different-content slug', async () => {
    mocks.createPlatformArticle.mockRejectedValue(new PlatformArticleSlugConflictError('ARTICLE_SLUG_CONFLICT', 'article-published'));

    const response = await POST(request({ title: 'Dental care guide', content: '<p>Different draft</p>', status: 'published' }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: 'ARTICLE_SLUG_CONFLICT', article_id: 'article-published' });
  });
});
