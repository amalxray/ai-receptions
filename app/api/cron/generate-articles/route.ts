import { NextResponse } from 'next/server';
import { getEmailProvider } from '@/lib/communications/email/provider';
import { sendArticleReviewEmail } from '@/lib/communications/email/articleReview';
import { getAppBaseUrl } from '@/lib/communications/links';
import { generateArticleDraft, type ArticleDraft } from '@/lib/services/marketing/articleWorkflow';
import { logEvent } from '@/lib/server/logging';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GENERATION_LIMIT = 3;
const NOTIFICATION_LIMIT = 20;
const DEFAULT_ARTICLE_GROQ_MODEL = 'openai/gpt-oss-20b';

type ArticleSchedule = {
  id: string;
  topic: string;
  category: string;
  slug: string;
  keywords: string[];
  target_audience: string | null;
  locked_at?: string | null;
  generated_draft?: ArticleDraft | null;
  notification_sent_at: string | null;
  generated_article_id?: string | null;
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function generatedBySchedule(value: unknown, scheduleId: string): boolean {
  if (typeof value !== 'string') return false;
  try {
    const prompt = JSON.parse(value) as { schedule_id?: unknown };
    return prompt.schedule_id === scheduleId;
  } catch {
    return false;
  }
}

async function findExistingScheduledArticle(schedule: ArticleSchedule): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from('platform_articles')
    .select('id, generation_prompt')
    .eq('slug', schedule.slug)
    .maybeSingle();
  if (error) throw new Error(`Article lookup failed: ${error.message}`);
  if (!data) return null;
  if (!generatedBySchedule(data.generation_prompt, schedule.id)) {
    throw new Error(`The scheduled slug is already used by another article: ${schedule.slug}`);
  }
  return data.id;
}

async function markGenerationFailed(schedule: ArticleSchedule, error: unknown): Promise<void> {
  const message = errorText(error).slice(0, 2000);
  const { data, error: updateError } = await supabaseAdmin
    .from('article_generation_schedule')
    .update({
      status: 'failed',
      locked_at: null,
      last_error: message,
      updated_at: new Date().toISOString(),
    })
    .eq('id', schedule.id)
    .eq('status', 'pending')
    .eq('locked_at', schedule.locked_at)
    .select('id')
    .maybeSingle();
  if (updateError) {
    logEvent('article_schedule_failure_update_failed', {
      schedule_id: schedule.id,
      error: updateError.message,
    }, 'error');
  } else if (!data) {
    logEvent('article_schedule_failure_update_skipped', {
      schedule_id: schedule.id,
      reason: 'generation lock or pending status changed',
    }, 'warn');
  }
}

async function generateScheduledArticle(schedule: ArticleSchedule): Promise<string> {
  const existingArticleId = await findExistingScheduledArticle(schedule);
  if (existingArticleId) return existingArticleId;

  const draft = schedule.generated_draft ?? await generateArticleDraft({
    topic: schedule.topic,
    keywords: schedule.keywords ?? [],
    targetAudience: schedule.target_audience ?? undefined,
    category: schedule.category,
    slug: schedule.slug,
    providerId: 'groq',
    model: process.env.GROQ_MODEL || DEFAULT_ARTICLE_GROQ_MODEL,
    destination: 'platform',
  });
  if (!schedule.generated_draft) {
    const { data: checkpoint, error: checkpointError } = await supabaseAdmin
      .from('article_generation_schedule')
      .update({ generated_draft: draft, updated_at: new Date().toISOString() })
      .eq('id', schedule.id)
      .eq('status', 'pending')
      .eq('locked_at', schedule.locked_at)
      .select('id')
      .maybeSingle();
    if (checkpointError) throw new Error(`Article draft checkpoint failed: ${checkpointError.message}`);
    if (!checkpoint) throw new Error('Schedule generation lease changed before draft checkpoint');
  }
  const { data, error } = await supabaseAdmin
    .from('platform_articles')
    .insert({
      ...draft,
      status: 'pending_review',
      featured_image_url: null,
      ai_generated: true,
      generation_prompt: JSON.stringify({
        schedule_id: schedule.id,
        topic: schedule.topic,
        category: schedule.category,
        keywords: schedule.keywords ?? [],
        targetAudience: schedule.target_audience,
      }),
      published_at: null,
      is_featured: false,
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') {
      const existingId = await findExistingScheduledArticle(schedule);
      if (existingId) return existingId;
    }
    throw new Error(`Article save failed: ${error.message}`);
  }
  if (!data?.id || typeof data.id !== 'string') throw new Error('Article save returned no id');
  return data.id;
}

async function notifyOwner(schedule: ArticleSchedule, articleId: string): Promise<void> {
  const { data: article, error: articleError } = await supabaseAdmin
    .from('platform_articles')
    .select('title')
    .eq('id', articleId)
    .single();
  if (articleError) throw new Error(`Generated article could not be loaded for notification: ${articleError.message}`);
  if (typeof article?.title !== 'string') throw new Error('Generated article has no title');

  const { data: owner, error: ownerError } = await supabaseAdmin
    .from('platform_admins')
    .select('user_id, email')
    .eq('role', 'owner')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (ownerError) throw new Error(`Owner lookup failed: ${ownerError.message}`);
  if (!owner || typeof owner.user_id !== 'string') {
    throw new Error('The platform owner has no auth user id');
  }

  const { error: inAppError } = await supabaseAdmin
    .from('platform_notifications')
    .upsert({
      user_id: owner.user_id,
      type: 'article_pending_review',
      title: 'مقال جديد بانتظار المراجعة',
      message: article.title,
      link: `/admin/articles?articleId=${encodeURIComponent(articleId)}`,
    }, {
      onConflict: 'user_id,type,link',
      ignoreDuplicates: true,
    });
  if (inAppError) throw new Error(`In-app notification could not be saved: ${inAppError.message}`);
    if (!owner.email || typeof owner.email !== 'string') {
      throw new Error('No platform owner email is configured');
    }

  const emailProvider = getEmailProvider();
  await sendArticleReviewEmail({
    to: owner.email,
    title: article.title,
    slug: schedule.slug,
  }, emailProvider);

  const { error: updateError } = await supabaseAdmin
    .from('article_generation_schedule')
    .update({
      notification_sent_at: new Date().toISOString(),
      notification_error: null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', schedule.id)
    .eq('generated_article_id', articleId);
  if (updateError) throw new Error(`Notification state update failed: ${updateError.message}`);
}

async function recordNotificationFailure(schedule: ArticleSchedule, error: unknown): Promise<void> {
  const message = errorText(error).slice(0, 2000);
  const { error: updateError } = await supabaseAdmin
    .from('article_generation_schedule')
    .update({ notification_error: message, updated_at: new Date().toISOString() })
    .eq('id', schedule.id);
  logEvent('article_review_notification_failed', {
    schedule_id: schedule.id,
    error: updateError ? `${message}; state update failed: ${updateError.message}` : message,
  }, 'error');
}

async function retryPendingNotifications(): Promise<{ notified: number; failures: number }> {
  const { data, error } = await supabaseAdmin
    .from('article_generation_schedule')
    .select('id, topic, category, slug, keywords, target_audience, notification_sent_at, generated_article_id')
    .eq('status', 'generated')
    .is('notification_sent_at', null)
    .order('scheduled_at', { ascending: true })
    .limit(NOTIFICATION_LIMIT);
  if (error) throw new Error(`Pending article notifications could not be loaded: ${error.message}`);

  let notified = 0;
  let failures = 0;
  for (const row of data ?? []) {
    const schedule = row as ArticleSchedule;
    try {
      if (typeof row.generated_article_id !== 'string') {
        throw new Error('Generated schedule has no article id');
      }
      await notifyOwner(schedule, row.generated_article_id);
      notified += 1;
    } catch (notificationError) {
      failures += 1;
      await recordNotificationFailure(schedule, notificationError);
    }
  }
  return { notified, failures };
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: 'Cron secret is not configured' }, { status: 503 });
  }
  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (token !== cronSecret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!process.env.GROQ_API_KEY) {
    logEvent('article_generation_groq_key_missing', {}, 'error');
    return NextResponse.json({ error: 'GROQ_API_KEY is not configured' }, { status: 503 });
  }

  try {
    const notifications = await retryPendingNotifications();
    const { data: schedules, error } = await supabaseAdmin
      .rpc('claim_due_article_generation_schedule', { p_limit: GENERATION_LIMIT });
    if (error) throw new Error(`Due schedules could not be claimed: ${error.message}`);

    let generated = 0;
    let failed = 0;
    let notified = notifications.notified;
    let notificationFailures = notifications.failures;

    for (const rawSchedule of schedules ?? []) {
      const schedule = rawSchedule as ArticleSchedule;
      let articleId: string;
      try {
        articleId = await generateScheduledArticle(schedule);
      } catch (generationError) {
        failed += 1;
        await markGenerationFailed(schedule, generationError);
        logEvent('scheduled_article_generation_failed', {
          schedule_id: schedule.id,
          error: errorText(generationError),
        }, 'error');
        continue;
      }

      const { data: completedSchedule, error: updateError } = await supabaseAdmin
        .from('article_generation_schedule')
        .update({
          status: 'generated',
          generated_article_id: articleId,
          generated_draft: null,
          locked_at: null,
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', schedule.id)
        .eq('status', 'pending')
        .eq('locked_at', schedule.locked_at)
        .select('id')
        .maybeSingle();
      if (updateError) {
        logEvent('scheduled_article_status_update_failed', {
          schedule_id: schedule.id,
          article_id: articleId,
          error: updateError.message,
        }, 'error');
        failed += 1;
        await markGenerationFailed(schedule, updateError);
        continue;
      }
      if (!completedSchedule) {
        // Another worker may have reclaimed the lease or completed this exact
        // schedule. Never overwrite its status or send a duplicate notification.
        logEvent('scheduled_article_status_update_skipped', {
          schedule_id: schedule.id,
          article_id: articleId,
          reason: 'generation lock or pending status changed',
        }, 'warn');
        continue;
      }

      generated += 1;
      try {
        await notifyOwner(schedule, articleId);
        notified += 1;
      } catch (notificationError) {
        notificationFailures += 1;
        await recordNotificationFailure(schedule, notificationError);
      }
    }

    logEvent('article_generation_cron_completed', {
      generated,
      failed,
      notified,
      notification_failures: notificationFailures,
      review_url: new URL('/admin/articles', getAppBaseUrl()).toString(),
    });
    return NextResponse.json({
      data: { generated, failed, notified, notification_failures: notificationFailures },
    });
  } catch (error) {
    logEvent('article_generation_cron_failed', { error: errorText(error) }, 'error');
    return NextResponse.json({ error: 'ARTICLE_GENERATION_CRON_FAILED' }, { status: 500 });
  }
}
