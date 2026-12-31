import { supabaseAdmin } from '@/lib/supabase/admin';
import { logEvent } from '@/lib/server/logging';
import { enqueueAndDeliverReviewNotification } from '@/lib/services/reviewNotificationDelivery';
import { getEmailProvider } from '@/lib/communications/email/provider';
import { getAppBaseUrl } from '@/lib/communications/links';

/**
 * New-review notification delivery with a durable retry queue.
 *
 * Called from POST /api/public/reviews after a successful insert.
 * The review is already stored before delivery is attempted. In-app failures
 * remain pending in the service-only outbox for scheduled retries.
 *
 * Two channels:
 *  1. In-app (Dashboard bell) — persisted idempotently and retried from the outbox.
 *  2. Email (Resend) — best-effort to clinic owners; not repeated by retries.
 */

export type NewReviewNotification = {
  clinicId: string;
  clinicSlug: string;
  clinicName: string;
  reviewId: string;
  rating: number;
  authorName: string;
  comment: string | null;
};

function stars(rating: number): string {
  return '⭐'.repeat(Math.max(1, Math.min(5, Math.round(rating))));
}

function snippet(comment: string | null, max = 120): string {
  if (!comment) return 'بدون تعليق';
  const t = comment.trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

async function resolveOwnerEmails(clinicId: string): Promise<string[]> {
  try {
    const { data: members, error } = await supabaseAdmin
      .from('clinic_users')
      .select('user_id')
      .eq('clinic_id', clinicId)
      .eq('role', 'owner')
      .is('deleted_at', null);
    if (error || !members?.length) return [];
    const emails: string[] = [];
    for (const m of members) {
      try {
        const { data, error: uErr } = await supabaseAdmin.auth.admin.getUserById(m.user_id);
        const email = !uErr ? data?.user?.email : null;
        if (email) emails.push(email);
      } catch {
        // One unresolvable user must not block the others.
      }
    }
    return Array.from(new Set(emails));
  } catch (err) {
    logEvent('review_notify_owners_lookup_failed', {
      clinic_id: clinicId,
      error: err instanceof Error ? err.message : String(err),
    }, 'warn');
    return [];
  }
}

export async function notifyNewReview(params: NewReviewNotification): Promise<void> {
  const { clinicId, clinicSlug, clinicName, reviewId, rating, authorName, comment } = params;
  const link = `/dashboard/${clinicSlug}/reviews`;
  await enqueueAndDeliverReviewNotification({
    clinicId,
    clinicSlug,
    reviewId,
    rating,
    authorName,
    comment,
  });

  // 2) Email to clinic owners — skipped silently when unconfigured.
  try {
    const provider = getEmailProvider();
    if (provider.name === 'noop' || provider.name === 'console') {
      logEvent('review_notify_email_skipped', { clinic_id: clinicId, provider: provider.name });
      return;
    }
    const recipients = await resolveOwnerEmails(clinicId);
    if (recipients.length === 0) {
      logEvent('review_notify_email_no_recipients', { clinic_id: clinicId });
      return;
    }
    const base = getAppBaseUrl();
    for (const to of recipients) {
      await provider.send({
        to,
        subject: `تقييم جديد في ${clinicName} — ${rating}/5 ⭐`,
        text: [
          `تقييم جديد في ${clinicName}`,
          '',
          `النجوم: ${stars(rating)} (${rating}/5)`,
          `الاسم: ${authorName}`,
          `التعليق: ${snippet(comment, 500)}`,
          '',
          `للمراجعة: ${base}${link}`,
        ].join('\n'),
      });
    }
    logEvent('review_notify_email_sent', { clinic_id: clinicId, review_id: reviewId, count: recipients.length });
  } catch (err) {
    logEvent('review_notify_email_failed', {
      clinic_id: clinicId,
      review_id: reviewId,
      error: err instanceof Error ? err.message : String(err),
    }, 'warn');
  }
}
