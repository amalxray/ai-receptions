import { beforeAll, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ generateArticleDraft: vi.fn(), sendArticleReviewEmail: vi.fn(), getEmailProvider: vi.fn() }));

vi.mock('@/lib/services/marketing/articleWorkflow', () => ({ generateArticleDraft: mocks.generateArticleDraft }));
vi.mock('@/lib/communications/email/articleReview', () => ({ sendArticleReviewEmail: mocks.sendArticleReviewEmail }));
vi.mock('@/lib/communications/email/provider', () => ({ getEmailProvider: mocks.getEmailProvider }));
vi.mock('@/lib/communications/links', () => ({ getAppBaseUrl: () => 'http://localhost:3000' }));
vi.mock('@/lib/services/platformAdmin', () => ({
  requirePlatformAdmin: vi.fn(async () => ({ ok: true, admin: { id: 'integration-owner', user_id: 'integration-owner', email: null, role: 'owner' } })),
}));

import { GET as runArticleGenerationCron } from '@/app/api/cron/generate-articles/route';
import { PATCH as rescheduleArticle } from '@/app/api/admin/articles/schedules/[id]/route';
import { supabaseAdmin } from '@/lib/supabase/admin';

const localUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
let isLocalDatabase = false;
let scheduleTableIsEmpty = false;

function isLoopbackSupabaseUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
      && parsed.port === '54321';
  } catch {
    return false;
  }
}

const localIntegrationEnabled = process.env.RUN_LOCAL_ASK_ARTICLE_INTEGRATION === '1'
  && isLoopbackSupabaseUrl(localUrl)
  && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

const describeLocalIntegration = describe.skipIf(!localIntegrationEnabled);

function skipWhenDatabaseIsNotIsolated(context: { skip: () => void }) {
  if (!scheduleTableIsEmpty) context.skip();
}

function cronRequest() {
  return new Request('http://localhost/api/cron/generate-articles', {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  });
}

async function insertDueSchedule(id: string, slug: string) {
  const { data, error } = await supabaseAdmin.from('article_generation_schedule').insert({
    id,
    topic: 'Integration test dental health article',
    category: 'Integration test',
    keywords: ['integration test'],
    target_audience: 'Integration test only',
    slug,
    scheduled_at: new Date(Date.now() - 60_000).toISOString(),
    status: 'pending',
    generated_draft: null,
    locked_at: null,
  }).select('id').single();
  if (error) throw new Error(`Could not insert local integration schedule: ${error.message}`);
  return data.id as string;
}

async function cleanup(scheduleId: string, articleIds: string[], slugs: string[]) {
  if (articleIds.length) {
    const { error } = await supabaseAdmin.from('platform_articles').delete().in('id', articleIds);
    if (error) throw new Error(`Could not clean local integration articles: ${error.message}`);
  }
  for (const slug of slugs) {
    const { data } = await supabaseAdmin.from('platform_articles').select('id').eq('slug', slug).maybeSingle();
    if (data?.id && !articleIds.includes(data.id)) {
      const { error } = await supabaseAdmin.from('platform_articles').delete().eq('id', data.id);
      if (error) throw new Error(`Could not clean local integration slug ${slug}: ${error.message}`);
      articleIds.push(data.id);
    }
  }
  for (const articleId of articleIds) {
    const { error } = await supabaseAdmin
      .from('platform_notifications')
      .delete()
      .eq('type', 'article_pending_review')
      .eq('link', `/admin/articles?articleId=${encodeURIComponent(articleId)}`);
    if (error) throw new Error(`Could not clean local integration notification: ${error.message}`);
  }
  const { error } = await supabaseAdmin.from('article_generation_schedule').delete().eq('id', scheduleId);
  if (error) throw new Error(`Could not clean local integration schedule: ${error.message}`);
}

describeLocalIntegration('local /ask scheduled article generation integration', () => {
  beforeAll(async () => {
    // A real Cron claims all due rows. Refuse to run in a local DB with any
    // existing schedules so this integration test cannot touch user data.
    const { data, error } = await supabaseAdmin
      .from('article_generation_schedule')
      .select('id, generated_draft')
      .limit(1);
    if (error) throw new Error(`Local schedule schema unavailable (apply local migrations first): ${error.message}`);
    scheduleTableIsEmpty = (data ?? []).length === 0;
  });

  beforeAll(() => {
    process.env.CRON_SECRET = 'local-article-integration-secret';
    process.env.GROQ_API_KEY = 'mocked-provider-key-no-network-call';
    mocks.getEmailProvider.mockReturnValue({ name: 'resend' });
    mocks.sendArticleReviewEmail.mockResolvedValue({ id: 'mocked-email' });
    mocks.generateArticleDraft.mockImplementation(async (input: { slug: string }) => ({
      title: 'Integration test article',
      slug: input.slug,
      excerpt: 'Local integration test draft.',
      content: '<h2>Integration test</h2><p>Complete local draft content.</p>',
      category: 'Integration test',
      tags: ['local-integration'],
      seo_title: 'Integration test article',
      seo_description: 'Local integration test draft.',
      status: 'pending_review' as const,
    }));
  });

  it('claims a due schedule, saves one pending-review article, and ignores a repeated Cron run', async (context) => {
    skipWhenDatabaseIsNotIsolated(context);
    const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const scheduleId = crypto.randomUUID();
    const slug = `local-article-due-${suffix}`;
    const articleIds: string[] = [];

    try {
      await insertDueSchedule(scheduleId, slug);
      const firstResponse = await runArticleGenerationCron(cronRequest());
      expect(firstResponse.status).toBe(200);
      await expect(firstResponse.json()).resolves.toMatchObject({ data: { generated: 1, failed: 0 } });

      const { data: savedArticles, error: articleError } = await supabaseAdmin
        .from('platform_articles')
        .select('id, slug, status, published_at, generation_prompt')
        .eq('slug', slug);
      if (articleError) throw articleError;
      expect(savedArticles).toHaveLength(1);
      articleIds.push(savedArticles[0].id);
      expect(savedArticles[0]).toMatchObject({ status: 'pending_review', published_at: null });
      expect(JSON.parse(savedArticles[0].generation_prompt).schedule_id).toBe(scheduleId);

      const { data: completed, error: scheduleError } = await supabaseAdmin
        .from('article_generation_schedule')
        .select('status, generated_article_id, generated_draft')
        .eq('id', scheduleId)
        .single();
      if (scheduleError) throw scheduleError;
      expect(completed).toMatchObject({ status: 'generated', generated_article_id: savedArticles[0].id, generated_draft: null });

      mocks.generateArticleDraft.mockClear();
      const repeatedResponse = await runArticleGenerationCron(cronRequest());
      expect(repeatedResponse.status).toBe(200);
      await expect(repeatedResponse.json()).resolves.toMatchObject({ data: { generated: 0, failed: 0 } });
      expect(mocks.generateArticleDraft).not.toHaveBeenCalled();
    } finally {
      await cleanup(scheduleId, articleIds, [slug]);
    }
  });

  it('retains a generated draft after a slug save collision and retries it once with a new slug', async (context) => {
    skipWhenDatabaseIsNotIsolated(context);
    const suffix = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
    const scheduleId = crypto.randomUUID();
    const conflictArticleId = crypto.randomUUID();
    const initialSlug = `local-article-retry-${suffix}`;
    const occupiedSlug = `local-article-occupied-${suffix}`;
    const retrySlug = `local-article-recovered-${suffix}`;
    const articleIds = [conflictArticleId];

    try {
      const { error: conflictError } = await supabaseAdmin.from('platform_articles').insert({
        id: conflictArticleId,
        title: 'Unrelated local test article',
        slug: occupiedSlug,
        content: '<p>Do not replace this test row.</p>',
        status: 'draft',
        ai_generated: false,
        published_at: null,
      });
      if (conflictError) throw conflictError;
      await insertDueSchedule(scheduleId, initialSlug);
      mocks.generateArticleDraft.mockImplementationOnce(async () => ({
        title: 'Recovered local article',
        slug: occupiedSlug,
        excerpt: 'Local integration retry draft.',
        content: '<h2>Retry</h2><p>Saved draft survives the first persistence failure.</p>',
        category: 'Integration test',
        tags: ['local-integration'],
        seo_title: 'Recovered local article',
        seo_description: 'Local retry draft.',
        status: 'pending_review',
      }));

      const firstResponse = await runArticleGenerationCron(cronRequest());
      expect(firstResponse.status).toBe(200);
      await expect(firstResponse.json()).resolves.toMatchObject({ data: { generated: 0, failed: 1 } });
      const { data: failed, error: failedError } = await supabaseAdmin
        .from('article_generation_schedule')
        .select('status, locked_at, generated_draft, last_error')
        .eq('id', scheduleId)
        .single();
      if (failedError) throw failedError;
      expect(failed).toMatchObject({ status: 'failed', locked_at: null, generated_draft: { slug: occupiedSlug } });
      expect(String(failed.last_error)).toContain('already used by another article');

      const futureDate = new Date(Date.now() + 60_000).toISOString();
      const patchResponse = await rescheduleArticle(new Request(`http://localhost/api/admin/articles/schedules/${scheduleId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scheduled_at: futureDate, slug: retrySlug }),
      }), { params: { id: scheduleId } });
      expect(patchResponse.status).toBe(200);

      // Simulate the rescheduled due time locally while keeping the product
      // API contract (UTC timestamptz) intact; no existing rows are involved.
      const { error: makeDueError } = await supabaseAdmin
        .from('article_generation_schedule')
        .update({ scheduled_at: new Date(Date.now() - 60_000).toISOString() })
        .eq('id', scheduleId)
        .eq('status', 'pending');
      if (makeDueError) throw makeDueError;
      mocks.generateArticleDraft.mockClear();

      const retryResponse = await runArticleGenerationCron(cronRequest());
      expect(retryResponse.status).toBe(200);
      await expect(retryResponse.json()).resolves.toMatchObject({ data: { generated: 1, failed: 0 } });
      expect(mocks.generateArticleDraft).not.toHaveBeenCalled();
      const { data: recovered, error: recoveredError } = await supabaseAdmin
        .from('platform_articles')
        .select('id, slug, status, published_at')
        .eq('slug', retrySlug);
      if (recoveredError) throw recoveredError;
      expect(recovered).toHaveLength(1);
      articleIds.push(recovered[0].id);
      expect(recovered[0]).toMatchObject({ slug: retrySlug, status: 'pending_review', published_at: null });

      const { data: preservedConflict, error: preservedError } = await supabaseAdmin
        .from('platform_articles')
        .select('title, slug, content')
        .eq('id', conflictArticleId)
        .single();
      if (preservedError) throw preservedError;
      expect(preservedConflict).toMatchObject({
        title: 'Unrelated local test article',
        slug: occupiedSlug,
        content: '<p>Do not replace this test row.</p>',
      });
    } finally {
      await cleanup(scheduleId, articleIds, [occupiedSlug, retrySlug]);
    }
  });
});
