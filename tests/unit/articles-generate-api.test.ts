import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requirePlatformAdmin: vi.fn(),
  generateArticleDraft: vi.fn(),
  createPlatformArticle: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: mocks.requirePlatformAdmin,
}));

vi.mock('@/lib/services/marketing/articleWorkflow', () => ({
  generateArticleDraft: mocks.generateArticleDraft,
}));

vi.mock('@/lib/services/platformContent', () => ({
  createPlatformArticle: mocks.createPlatformArticle,
  PlatformArticleSlugConflictError: class PlatformArticleSlugConflictError extends Error {
    articleId?: string;
  },
}));

vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));

import { POST } from '@/app/api/admin/articles/generate/route';

function request(body: unknown): Request {
  return new Request('http://localhost/api/admin/articles/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const draft = {
  title: 'Dental Health 101',
  slug: 'dental-health-101',
  excerpt: 'A helpful article.',
  content: '<p>Sanitized body</p>',
  category: 'Dental health',
  tags: ['oral care'],
  seo_title: 'Dental Health Guide',
  seo_description: 'A practical guide.',
  status: 'pending_review',
};

describe('POST /api/admin/articles/generate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requirePlatformAdmin.mockResolvedValue({ ok: true, admin: { user_id: 'admin-user' } });
    mocks.generateArticleDraft.mockResolvedValue(draft);
    mocks.createPlatformArticle.mockResolvedValue({
      article: { id: 'article-123', ...draft },
      created: true,
    });
  });

  it('generates and saves a pending-review platform article', async () => {
    const response = await POST(request({
      topic: 'Dental health',
      keywords: ['oral care'],
      targetAudience: 'Patients',
    }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toMatchObject({
      articleId: 'article-123',
      title: 'Dental Health 101',
    });
    expect(mocks.generateArticleDraft).toHaveBeenCalledWith({
      topic: 'Dental health',
      keywords: ['oral care'],
      targetAudience: 'Patients',
      destination: 'platform',
    });
    expect(mocks.createPlatformArticle).toHaveBeenCalledWith(expect.objectContaining({
      status: 'pending_review',
      ai_generated: true,
      published_at: null,
    }));
  });

  it.each([
    [{ ok: false, status: 401 }, 401],
    [{ ok: false, status: 403 }, 403],
  ])('returns %i for a non-admin request without generating content', async (authorization, status) => {
    mocks.requirePlatformAdmin.mockResolvedValue(authorization);

    const response = await POST(request({ topic: 'Dental health' }));

    expect(response.status).toBe(status);
    expect(mocks.generateArticleDraft).not.toHaveBeenCalled();
    expect(mocks.createPlatformArticle).not.toHaveBeenCalled();
  });

  it('rejects invalid input without calling the generator', async () => {
    const response = await POST(request({ topic: ' ' }));

    expect(response.status).toBe(400);
    expect(mocks.generateArticleDraft).not.toHaveBeenCalled();
    expect(mocks.createPlatformArticle).not.toHaveBeenCalled();
  });

  it('returns an error when persistence fails', async () => {
    mocks.createPlatformArticle.mockRejectedValueOnce(new Error('database unavailable'));

    const response = await POST(request({ topic: 'Dental health' }));

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: 'ARTICLE_SAVE_FAILED' });
    expect(mocks.logEvent).toHaveBeenCalledWith(
      'platform_article_persistence_failed',
      expect.objectContaining({ error: 'database unavailable' }),
      'error',
    );
  });
});
