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

const articleWords = 'كلمة '.repeat(210);
const generatedContent = [
  '<h2 onclick="alert(1)">مقدمة</h2><p>',
  articleWords,
  '</p><h2>القسم الأول</h2><p>',
  articleWords,
  '</p><h2>القسم الثاني</h2><p>',
  articleWords,
  '</p><h2>القسم الثالث</h2><p>',
  articleWords,
  '</p><h2>الأسئلة الشائعة</h2><p>سؤال وجواب</p>',
  '<h2>الخاتمة</h2><p><a href="javascript:alert(1)">Read more</a></p><script>alert(1)</script>',
].join('');

const generatedArticle = {
  title: 'Dental Health 101',
  excerpt: 'A helpful article about dental health.',
  content: generatedContent,
  category: 'Dental health',
  tags: ['oral care'],
  seo_title: 'Dental Health Guide',
  seo_description: 'A practical guide to dental health.',
};

function articleContentWithWordCount(count: number): string {
  const disclaimer = 'هذا المحتوى توعوي ولا يغني عن استشارة طبيب الأسنان';
  const fixedWords = 7 + disclaimer.split(/\s+/).length;
  const filler = 'كلمة '.repeat(Math.max(0, count - fixedWords));
  return [
    `<h2>مقدمة</h2><p>${filler}</p>`,
    '<h2>الأول</h2><p></p>',
    '<h2>الثاني</h2><p></p>',
    '<h2>الثالث</h2><p></p>',
    `<h2>الأسئلة الشائعة</h2><p>${disclaimer}</p>`,
    '<h2>خاتمة</h2><p></p>',
  ].join('');
}

function articleContentWithH2Count(count: number): string {
  const headings = Array.from({ length: count }, (_, index) =>
    index === count - 1 ? 'الأسئلة الشائعة' : `القسم ${index + 1}`);
  const filler = 'كلمة '.repeat(850);
  return headings
    .map((heading, index) => `<h2>${heading}</h2><p>${index === 0 ? filler : ''}</p>`)
    .join('');
}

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
    expect(draft.content).toContain('<h2>مقدمة</h2>');
    expect(draft.content).not.toContain('script');
    expect(draft.content).not.toContain('onclick');
    expect(draft.content).not.toContain('javascript:');
    expect(draft.content).toContain('هذا المحتوى توعوي ولا يغني عن استشارة طبيب الأسنان');
    expect(mocks.generateStructuredBlogArticle).toHaveBeenCalledWith({
      topic: 'Dental health',
      keywords: ['oral care'],
      targetAudience: undefined,
      providerId: undefined,
    });
  });

  it('passes through the selected Groq provider for scheduled generation', async () => {
    await generateArticleDraft({
      topic: 'Dental health',
      providerId: 'groq',
      model: 'openai/gpt-oss-20b',
      destination: 'platform',
    });

    expect(mocks.generateStructuredBlogArticle).toHaveBeenCalledWith({
      topic: 'Dental health',
      keywords: [],
      targetAudience: undefined,
      providerId: 'groq',
      model: 'openai/gpt-oss-20b',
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

  it('uses the scheduled slug and category when supplied', async () => {
    const draft = await generateArticleDraft({
      topic: 'Dental health',
      category: 'صحة الفم',
      slug: 'scheduled-dental-health',
      destination: 'platform',
    });

    expect(draft).toMatchObject({
      slug: 'scheduled-dental-health',
      category: 'صحة الفم',
    });
    expect(mocks.maybeSingle).toHaveBeenCalledOnce();
  });

  it('retries a 496-word response and accepts a later 850-word response', async () => {
    mocks.generateStructuredBlogArticle
      .mockResolvedValueOnce({
        ...generatedArticle,
        content: articleContentWithWordCount(496),
      })
      .mockResolvedValueOnce({
        ...generatedArticle,
        content: articleContentWithWordCount(850),
      });

    const draft = await generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    });

    expect(draft.content).toContain('هذا المحتوى توعوي ولا يغني عن استشارة طبيب الأسنان');
    expect(mocks.generateStructuredBlogArticle).toHaveBeenCalledTimes(2);
    expect(mocks.generateStructuredBlogArticle.mock.calls[1][0].retryInstruction).toContain('496 كلمة');
    expect(mocks.generateStructuredBlogArticle.mock.calls[1][0].retryInstruction).toContain('3-4 فقرات');
  });

  it('fails after three 400-word responses', async () => {
    mocks.generateStructuredBlogArticle
      .mockResolvedValueOnce({
        ...generatedArticle,
        content: articleContentWithWordCount(400),
      })
      .mockResolvedValueOnce({
        ...generatedArticle,
        content: articleContentWithWordCount(400),
      })
      .mockResolvedValueOnce({
        ...generatedArticle,
        content: articleContentWithWordCount(400),
      });

    await expect(generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    })).rejects.toThrow('received 400 after 3 attempts');
    expect(mocks.generateStructuredBlogArticle).toHaveBeenCalledTimes(3);
  });

  it('accepts an article with four H2 headings', async () => {
    mocks.generateStructuredBlogArticle.mockResolvedValueOnce({
      ...generatedArticle,
      content: articleContentWithH2Count(4),
    });

    await expect(generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    })).resolves.toMatchObject({ status: 'pending_review' });
  });

  it('accepts an article with eight H2 headings', async () => {
    mocks.generateStructuredBlogArticle.mockResolvedValueOnce({
      ...generatedArticle,
      content: articleContentWithH2Count(8),
    });

    await expect(generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    })).resolves.toMatchObject({ status: 'pending_review' });
  });

  it('rejects an article with twelve H2 headings', async () => {
    mocks.generateStructuredBlogArticle.mockResolvedValueOnce({
      ...generatedArticle,
      content: articleContentWithH2Count(12),
    });

    await expect(generateArticleDraft({
      topic: 'Dental health',
      destination: 'platform',
    })).rejects.toThrow('received 12 H2 headings');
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
