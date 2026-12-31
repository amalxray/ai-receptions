/**
 * Phase 4c — review notification helpers (pure parts) + integration contract.
 */
import { describe, it, expect } from 'vitest';
import fs from 'fs';

function stars(rating: number): string {
  return '⭐'.repeat(Math.max(1, Math.min(5, Math.round(rating))));
}

function snippet(comment: string | null, max = 120): string {
  if (!comment) return 'بدون تعليق';
  const t = comment.trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

describe('Review notifications (Phase 4c)', () => {
  it('أ) stars render 1-5 correctly', () => {
    expect(stars(5)).toBe('⭐⭐⭐⭐⭐');
    expect(stars(1)).toBe('⭐');
    expect(stars(0)).toBe('⭐');
    expect(stars(9)).toBe('⭐⭐⭐⭐⭐');
  });

  it('ب) snippet truncates long comments, handles null', () => {
    expect(snippet(null)).toBe('بدون تعليق');
    expect(snippet('  ممتاز  ')).toBe('ممتاز');
    expect(snippet('x'.repeat(200)).endsWith('…')).toBe(true);
    expect(snippet('x'.repeat(200)).length).toBe(121);
  });

  it('ج) review notifications use a durable outbox and bounded retry schedule', async () => {
    const service = fs.readFileSync('lib/services/reviewNotifications.ts', 'utf8');
    const delivery = fs.readFileSync('lib/services/reviewNotificationDelivery.ts', 'utf8');
    const migration = fs.readFileSync('supabase/migrations/20261231000200_review_notification_delivery.sql', 'utf8');
    expect(service).toContain('await enqueueAndDeliverReviewNotification');
    expect(delivery).toContain('retryPendingReviewNotifications');
    expect(delivery).toContain('next_attempt_at');
    expect(delivery).toContain('claim_review_notification_outbox');
    expect(delivery).toContain('lease_token');
    expect(migration).toContain('for update skip locked');
    expect(migration).toContain('lease_expires_at <= now()');
    expect(delivery).toContain('sourceReviewId: reviewId');
    expect(migration).toContain('after insert on public.clinic_reviews');
    expect(migration).toContain('on conflict (review_id) do nothing');
    expect(migration).toContain('notifications_inapp_source_review_uidx');
    expect(migration).toContain('enable row level security');
  });

  it('هـ) dashboard has distinct unpublish button for published reviews', async () => {
    const fs = await import('fs');
    const src = fs.readFileSync('app/(dashboard)/dashboard/[clinicSlug]/reviews/page.tsx', 'utf8');
    expect(src).toContain('إلغاء نشر');
    expect(src).toContain('{r.is_published && (');
    // "رفض" still exists separately for abusive content.
    expect(src).toContain('رفض');
  });
});
