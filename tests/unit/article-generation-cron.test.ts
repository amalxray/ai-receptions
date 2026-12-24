import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  dueSchedules: [] as Array<Record<string, unknown>>,
  schedules: [] as Array<Record<string, unknown>>,
  articles: [] as Array<Record<string, unknown>>,
  articleInsert: null as Record<string, unknown> | null,
  notificationInsert: null as Record<string, unknown> | null,
  nextArticleId: 1,
  owner: { user_id: 'owner-user', email: 'owner@example.test' } as Record<string, unknown> | null,
}));

const mocks = vi.hoisted(() => ({
  generateArticleDraft: vi.fn(),
  sendArticleReviewEmail: vi.fn(),
  getEmailProvider: vi.fn(),
  logEvent: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/services/marketing/articleWorkflow', () => ({
  generateArticleDraft: mocks.generateArticleDraft,
}));
vi.mock('@/lib/communications/email/articleReview', () => ({
  sendArticleReviewEmail: mocks.sendArticleReviewEmail,
}));
vi.mock('@/lib/communications/email/provider', () => ({
  getEmailProvider: mocks.getEmailProvider,
}));
vi.mock('@/lib/communications/links', () => ({
  getAppBaseUrl: () => 'https://www.dentairec.com',
}));
vi.mock('@/lib/server/logging', () => ({
  logEvent: mocks.logEvent,
}));
vi.mock('@/lib/supabase/admin', () => ({
  supabaseAdmin: {
    rpc: mocks.rpc,
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      let selectedColumns = '';
      let inserted: Record<string, unknown> | null = null;
      let updated: Record<string, unknown> | null = null;
      let mode: 'select' | 'insert' | 'update' = 'select';
      const query: any = {};
      query.select = (columns = '') => {
        selectedColumns = columns;
        if (mode !== 'insert' && mode !== 'update') mode = 'select';
        return query;
      };
      query.eq = (column: string, value: unknown) => {
        filters[column] = value;
        return query;
      };
      query.is = (column: string, value: unknown) => {
        filters[column] = value;
        return query;
      };
      query.order = () => query;
      query.limit = () => query;
      query.insert = (value: Record<string, unknown>) => {
        mode = 'insert';
        inserted = value;
        state.articleInsert = value;
        return query;
      };
      query.upsert = async (value: Record<string, unknown>) => {
        if (table === 'platform_notifications') state.notificationInsert = value;
        return { error: null };
      };
      query.update = (value: Record<string, unknown>) => {
        mode = 'update';
        updated = value;
        return query;
      };
      query.maybeSingle = async () => {
        if (table === 'platform_articles') {
          if (selectedColumns === 'title') {
            return {
              data: state.articles.find((row) => row.id === filters.id) ?? null,
              error: null,
            };
          }
          return {
            data: state.articles.find((row) => row.slug === filters.slug) ?? null,
            error: null,
          };
        }
        if (table === 'platform_admins') return { data: state.owner, error: null };
        if (table === 'article_generation_schedule') {
          if (mode === 'update' && updated) {
            const schedule = state.schedules.find((row) =>
              Object.entries(filters).every(([key, value]) => row[key] === value),
            );
            if (schedule) {
              Object.assign(schedule, updated);
              return { data: { id: schedule.id }, error: null };
            }
          }
          return { data: null, error: null };
        }
        return { data: null, error: null };
      };
      query.single = async () => {
        if (table === 'platform_articles' && mode === 'insert' && inserted) {
          const article = { id: `article-${state.nextArticleId++}`, ...inserted };
          state.articles.push(article);
          return { data: { id: article.id }, error: null };
        }
        if (table === 'platform_articles' && selectedColumns === 'title') {
          return {
            data: state.articles.find((row) => row.id === filters.id) ?? null,
            error: null,
          };
        }
        return { data: null, error: new Error('Unexpected single query') };
      };
      query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        let result: { data?: unknown; error: null };
        if (table === 'article_generation_schedule' && mode === 'select') {
          const rows = state.schedules.filter((row) =>
            Object.entries(filters).every(([key, value]) => row[key] === value),
          );
          result = { data: rows, error: null };
        } else {
          const schedule = state.schedules.find((row) =>
            Object.entries(filters).every(([key, value]) => row[key] === value),
          );
          if (schedule && mode === 'update' && updated) Object.assign(schedule, updated);
          result = { data: null, error: null };
        }
        return Promise.resolve(result).then(resolve, reject);
      };
      return query;
    },
  },
}));

import { GET } from '@/app/api/cron/generate-articles/route';

const scheduled = {
  id: 'schedule-1',
  topic: 'تقويم الأسنان للبالغين',
  category: 'علاجات الأسنان',
  slug: 'adult-braces-treatment-options',
  keywords: ['تقويم الأسنان'],
  target_audience: 'المرضى البالغون',
  scheduled_at: new Date(Date.now() - 60_000).toISOString(),
  status: 'pending',
  locked_at: new Date().toISOString(),
  notification_sent_at: null,
};

function cronRequest(token = 'secret') {
  return new Request('https://app.test/api/cron/generate-articles', {
    headers: { authorization: `Bearer ${token}` },
  });
}

describe('article generation cron', () => {
  beforeEach(() => {
    process.env.CRON_SECRET = 'secret';
    process.env.GROQ_API_KEY = 'test-groq-key';
    delete process.env.GROQ_MODEL;
    state.schedules = [{ ...scheduled }];
    state.dueSchedules = [{ ...scheduled }];
    state.articles = [];
    state.articleInsert = null;
    state.notificationInsert = null;
    state.nextArticleId = 1;
    state.owner = { user_id: 'owner-user', email: 'owner@example.test' };
    vi.clearAllMocks();
    mocks.rpc.mockImplementation(async () => ({ data: state.dueSchedules, error: null }));
    mocks.generateArticleDraft.mockResolvedValue({
      title: 'دليل تقويم الأسنان للبالغين',
      slug: scheduled.slug,
      excerpt: 'مقارنة خيارات تقويم الأسنان.',
      content: '<p>محتوى توعوي</p>',
      category: scheduled.category,
      tags: ['تقويم'],
      seo_title: 'تقويم الأسنان للبالغين',
      seo_description: 'خيارات التقويم.',
      status: 'pending_review',
    });
    mocks.getEmailProvider.mockReturnValue({ name: 'resend' });
    mocks.sendArticleReviewEmail.mockResolvedValue({ id: 'email-1' });
  });

  it('requires the cron secret', async () => {
    const response = await GET(cronRequest('wrong'));
    expect(response.status).toBe(401);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('does not claim schedules when Groq is not configured', async () => {
    delete process.env.GROQ_API_KEY;

    const response = await GET(cronRequest());

    expect(response.status).toBe(503);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('creates a pending-review article and emails the owner without publishing', async () => {
    const response = await GET(cronRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      data: { generated: 1, failed: 0, notified: 1, notification_failures: 0 },
    });
    expect(mocks.generateArticleDraft).toHaveBeenCalledWith({
      topic: scheduled.topic,
      keywords: scheduled.keywords,
      targetAudience: scheduled.target_audience,
      category: scheduled.category,
      slug: scheduled.slug,
      providerId: 'groq',
      model: 'openai/gpt-oss-20b',
      destination: 'platform',
    });
    expect(state.articleInsert).toMatchObject({
      status: 'pending_review',
      slug: scheduled.slug,
      featured_image_url: null,
      ai_generated: true,
      published_at: null,
      is_featured: false,
    });
    expect(state.schedules[0]).toMatchObject({
      status: 'generated',
      generated_article_id: 'article-1',
    });
    expect(state.schedules[0].notification_sent_at).toBeTruthy();
    expect(state.notificationInsert).toMatchObject({
      user_id: 'owner-user',
      type: 'article_pending_review',
      title: 'مقال جديد بانتظار المراجعة',
      message: 'دليل تقويم الأسنان للبالغين',
      link: '/admin/articles?articleId=article-1',
    });
    expect(mocks.sendArticleReviewEmail).toHaveBeenCalledWith({
      to: 'owner@example.test',
      title: 'دليل تقويم الأسنان للبالغين',
      slug: scheduled.slug,
    }, { name: 'resend' });
  });

  it('uses GROQ_MODEL when configured for scheduled generation', async () => {
    process.env.GROQ_MODEL = 'openai/gpt-oss-120b';

    const response = await GET(cronRequest());

    expect(response.status).toBe(200);
    expect(mocks.generateArticleDraft).toHaveBeenCalledWith(expect.objectContaining({
      model: 'openai/gpt-oss-120b',
    }));
  });

  it('marks a generation failure and does not send an owner notification', async () => {
    mocks.generateArticleDraft.mockRejectedValueOnce(new Error('generation failed'));

    const response = await GET(cronRequest());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { generated: 0, failed: 1 } });
    expect(state.schedules[0]).toMatchObject({ status: 'failed', last_error: 'generation failed' });
    expect(mocks.sendArticleReviewEmail).not.toHaveBeenCalled();
  });
});
