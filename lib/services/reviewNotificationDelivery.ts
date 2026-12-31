import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { createInAppNotification } from '@/lib/notifications/inAppNotifier';

export type ReviewNotificationRecord = {
  clinicId: string;
  clinicSlug: string;
  reviewId: string;
  rating: number;
  authorName: string;
  comment: string | null;
};

type ReviewNotificationClaim = {
  review_id: string;
  lease_token: string;
};

function stars(rating: number): string {
  return '\u2B50'.repeat(Math.max(1, Math.min(5, Math.round(rating))));
}

function snippet(comment: string | null, max = 120): string {
  if (!comment) return '\u0628\u062F\u0648\u0646 \u062A\u0639\u0644\u064A\u0642';
  const text = comment.trim();
  return text.length > max ? `${text.slice(0, max)}\u2026` : text;
}

function errorText(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 1000);
}

function isClaim(value: unknown): value is ReviewNotificationClaim {
  if (!value || typeof value !== 'object') return false;
  const claim = value as Record<string, unknown>;
  return typeof claim.review_id === 'string' && typeof claim.lease_token === 'string';
}

async function claimOutbox(reviewId: string | null, limit: number): Promise<ReviewNotificationClaim[]> {
  const { data, error } = await supabaseAdmin.rpc('claim_review_notification_outbox', {
    p_review_id: reviewId,
    p_limit: Math.max(1, Math.min(limit, 25)),
  });
  if (error) throw new Error(`REVIEW_NOTIFICATION_OUTBOX_CLAIM_FAILED: ${error.message}`);
  return Array.isArray(data) ? data.filter(isClaim) : [];
}

async function scheduleRetry(reviewId: string, leaseToken: string, failure: unknown): Promise<void> {
  try {
    const { data: row, error: lookupError } = await supabaseAdmin
      .from('review_notification_outbox')
      .select('attempts')
      .eq('review_id', reviewId)
      .eq('lease_token', leaseToken)
      .is('delivered_at', null)
      .maybeSingle();
    if (lookupError || !row) throw lookupError ?? new Error('Review notification lease was lost before retry scheduling');

    const attempts = row.attempts + 1;
    const delaySeconds = Math.min(60 * 2 ** Math.min(attempts - 1, 8), 21600);
    const { data: updated, error } = await supabaseAdmin
      .from('review_notification_outbox')
      .update({
        attempts,
        next_attempt_at: new Date(Date.now() + delaySeconds * 1000).toISOString(),
        last_error: errorText(failure),
        lease_token: null,
        lease_expires_at: null,
        updated_at: new Date().toISOString(),
      })
      .eq('review_id', reviewId)
      .eq('lease_token', leaseToken)
      .is('delivered_at', null)
      .select('review_id')
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new Error('Review notification lease was lost while scheduling retry');
  } catch (error) {
    logEvent('review_notification_retry_state_failed', {
      review_id: reviewId,
      error: errorText(error),
      delivery_error: errorText(failure),
    }, 'error');
  }
}

async function deliverReviewNotification(
  record: ReviewNotificationRecord,
  claim: ReviewNotificationClaim,
): Promise<boolean> {
  try {
    const { clinicId, clinicSlug, reviewId, rating, authorName, comment } = record;
    const notification = await createInAppNotification({
      clinicId,
      sourceReviewId: reviewId,
      event: 'system',
      title: `\u2B50 \u062A\u0642\u064A\u064A\u0645 \u062C\u062F\u064A\u062F \u0645\u0646 ${authorName}`,
      body: `${stars(rating)} (${rating}/5) \u2014 ${snippet(comment)}`,
      link: `/dashboard/${clinicSlug}/reviews`,
    });
    if (!notification) throw new Error('Review notification insert returned no row');

    const now = new Date().toISOString();
    const { data: updated, error } = await supabaseAdmin
      .from('review_notification_outbox')
      .update({
        delivered_at: now,
        last_error: null,
        lease_token: null,
        lease_expires_at: null,
        updated_at: now,
      })
      .eq('review_id', reviewId)
      .eq('lease_token', claim.lease_token)
      .is('delivered_at', null)
      .select('review_id')
      .maybeSingle();
    if (error) throw error;
    if (!updated) throw new Error('Review notification lease was lost before completion');

    logEvent('review_notification_delivered', { clinic_id: clinicId, review_id: reviewId });
    return true;
  } catch (error) {
    await scheduleRetry(record.reviewId, claim.lease_token, error);
    logEvent('review_notify_inapp_failed', {
      clinic_id: record.clinicId,
      review_id: record.reviewId,
      error: errorText(error),
    }, 'error');
    return false;
  }
}

export async function enqueueAndDeliverReviewNotification(record: ReviewNotificationRecord): Promise<boolean> {
  try {
    const [claim] = await claimOutbox(record.reviewId, 1);
    return claim ? deliverReviewNotification(record, claim) : false;
  } catch (error) {
    logEvent('review_notification_claim_failed', {
      clinic_id: record.clinicId,
      review_id: record.reviewId,
      error: errorText(error),
    }, 'error');
    return false;
  }
}

async function loadReviewNotification(reviewId: string): Promise<ReviewNotificationRecord> {
  const { data: review, error: reviewError } = await supabaseAdmin
    .from('clinic_reviews')
    .select('id, clinic_id, rating, author_name, comment')
    .eq('id', reviewId)
    .maybeSingle();
  if (reviewError) throw reviewError;
  if (!review) throw new Error('Review for pending notification was not found');

  const { data: clinic, error: clinicError } = await supabaseAdmin
    .from('clinics')
    .select('slug')
    .eq('id', review.clinic_id)
    .maybeSingle();
  if (clinicError) throw clinicError;
  if (!clinic) throw new Error('Clinic for pending review notification was not found');

  return {
    clinicId: review.clinic_id,
    clinicSlug: clinic.slug,
    reviewId: review.id,
    rating: review.rating,
    authorName: review.author_name,
    comment: review.comment,
  };
}

export async function retryPendingReviewNotifications(limit = 25): Promise<{
  found: number;
  delivered: number;
  failed: number;
}> {
  const claims = await claimOutbox(null, limit);
  const result = { found: claims.length, delivered: 0, failed: 0 };
  for (const claim of claims) {
    try {
      const record = await loadReviewNotification(claim.review_id);
      if (await deliverReviewNotification(record, claim)) result.delivered++;
      else result.failed++;
    } catch (failure) {
      result.failed++;
      await scheduleRetry(claim.review_id, claim.lease_token, failure);
      logEvent('review_notification_retry_load_failed', {
        review_id: claim.review_id,
        error: errorText(failure),
      }, 'error');
    }
  }
  return result;
}