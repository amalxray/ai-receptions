import { describe, expect, it } from 'vitest';
import { articleGenerationScheduleStatusLabel } from '@/components/admin/ArticleGenerationScheduler';

describe('article generation scheduler owner UI status labels', () => {
  it('shows the persisted pending, in-progress, review-ready, failed, and cancelled states', () => {
    expect(articleGenerationScheduleStatusLabel('pending', null)).toBe('بانتظار الموعد');
    expect(articleGenerationScheduleStatusLabel('pending', '2026-12-24T08:00:00Z')).toBe('قيد التوليد');
    expect(articleGenerationScheduleStatusLabel('generated', null)).toBe('تم التوليد — قيد المراجعة');
    expect(articleGenerationScheduleStatusLabel('failed', null)).toBe('فشل التوليد');
    expect(articleGenerationScheduleStatusLabel('cancelled', null)).toBe('ملغاة');
  });

  it('distinguishes an already-published article from a pending-review draft', () => {
    expect(articleGenerationScheduleStatusLabel('generated', null, 'published'))
      .toBe('مكتمل — المقال منشور مسبقاً');
    expect(articleGenerationScheduleStatusLabel('generated', null, 'pending_review'))
      .toBe('تم التوليد — بانتظار المراجعة');
  });
});
