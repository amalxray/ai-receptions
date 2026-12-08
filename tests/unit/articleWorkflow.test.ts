import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  generateStructuredBlogArticle: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock('@/lib/services/marketing/marketing-agent', () => ({
  generateStructuredBlogArticle: mocks.generateStructuredBlogArticle,
}));

vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    from: vi.fn(() => {
      const query = {
        select: vi.fn(),
        eq: vi.fn(),
        maybeSingle: mocks.maybeSingle,
      };
      query.select.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      return query;
    }),
  },
}));

import { generateArticleDraft } from '@/lib/services/marketing/articleWorkflow';

const generatedArticle = {
  title: 'Dental Health 101',
  excerpt: 'A helpful article about dental health.',
  content: '<h2 onclick="alert(1)">Dental health</h2><script>alert(1)</script><p><a href="javascript:alert(1)">Read more</a></p>',
  category: 'Dental health',
  tags: ['oral care'],
  seo_title: 'Dental Health Guide',
  seo_description: 'A practical guide to dental health.',
};

describe('generateArticleDraft', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.generateStructuredBlogArticle.mockResolvedValue(generatedArticle);
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
  });

  it('creates a platform draft with sanitized HTML and pending-review status', async () => {
    const draft = await generateArticleDraft({
      topic: 'Dental health',
      keywords: ['oral care'],
      destination: 'platform',
    });

    expect(draft).toMatchObject({
      title: 'Dental Health 101',
      slug: 'dental-health-101',
      category: 'Dental health',
      tags: ['oral care'],
      status: 'pending_review',
    });
    expect(draft.content).toContain('<h2>Dental health</h2>');
    expect(draft.content).not.toContain('script');
    expect(draft.content).not.toContain('onclick');
    expect(draft.content).not.toContain('javascript:');
    expect(mocks.generateStructuredBlogArticle).toHaveBeenCalledWith({
      topic: 'Dental health',
      keywords: ['oral care'],
      targetAudience: undefined,
    });
  });

  it('adds a numeric suffix when the title slug already exists', async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: { id: 'existing-article' }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });

    const draft = await generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    });

    expect(draft.slug).toBe('dental-health-101-2');
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(2);
  });

  it('creates a valid Arabic slug from an Arabic title', async () => {
    mocks.generateStructuredBlogArticle.mockResolvedValueOnce({
      ...generatedArticle,
      title: 'نصائح لصحة الأسنان',
    });

    const draft = await generateArticleDraft({
      topic: 'صحة الأسنان',
      destination: 'platform',
    });

    expect(draft.slug).toBe('نصائح-لصحة-الأسنان');
  });

  it('rejects unsupported destinations and empty safe content', async () => {
    await expect(generateArticleDraft({
      topic: 'Dental health',
      destination: 'clinic' as 'platform',
    })).rejects.toThrow('Unsupported article destination');

    mocks.generateStructuredBlogArticle.mockResolvedValueOnce({
      ...generatedArticle,
      content: '<script>alert(1)</script>',
    });
    await expect(generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    })).rejects.toThrow('no safe HTML content');
  });
});
