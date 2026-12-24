'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';

type ArticleSchedule = {
  id: string;
  topic: string;
  category: string;
  slug: string;
  keywords: string[];
  target_audience: string | null;
  scheduled_at: string;
  status: 'pending' | 'generated' | 'cancelled' | 'failed';
  generated_article_id: string | null;
  locked_at: string | null;
  last_error: string | null;
  notification_sent_at: string | null;
  notification_error: string | null;
  article_status?: 'draft' | 'pending_review' | 'published' | 'rejected' | 'archived';
  article_published_at?: string | null;
};

const STATUS_LABEL: Record<ArticleSchedule['status'], string> = {
  pending: 'بانتظار الموعد',
  generated: 'تم التوليد — قيد المراجعة',
  cancelled: 'ملغاة',
  failed: 'فشل التوليد',
};

export function articleGenerationScheduleStatusLabel(
  status: ArticleSchedule['status'],
  lockedAt: string | null,
  articleStatus?: ArticleSchedule['article_status'],
): string {
  if (lockedAt) return 'قيد التوليد';
  if (status === 'generated' && articleStatus === 'published') {
    return 'مكتمل — المقال منشور مسبقاً';
  }
  if (status === 'generated' && articleStatus === 'pending_review') {
    return 'تم التوليد — بانتظار المراجعة';
  }
  return STATUS_LABEL[status];
}

const NOOP_REFRESH = async () => {};

function messageForError(code: string): string {
  const messages: Record<string, string> = {
    ARTICLE_SLUG_ALREADY_EXISTS: 'هذا المعرّف مستخدم بالفعل لمقال منشور.',
    SCHEDULE_SLUG_ALREADY_EXISTS: 'هذا المعرّف مستخدم في جدولة أخرى.',
    ARTICLE_SLUG_CONFLICT: 'المعرّف مستخدم لمقال موجود. غيّر Slug للموعد الفاشل ثم أعد المحاولة.',
    SCHEDULE_TIME_MUST_BE_IN_THE_FUTURE: 'اختر موعداً في المستقبل.',
    SCHEDULE_NOT_RESCHEDULABLE: 'لا يمكن تغيير موعد هذا المقال بعد بدء التوليد أو اكتماله.',
  };
  return messages[code] ?? code;
}

function localDateTimeMin(): string {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

function toLocalDateTime(value: string): string {
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export default function ArticleGenerationScheduler({
  onRefreshArticles,
}: {
  onRefreshArticles?: () => Promise<void>;
}) {
  const [schedules, setSchedules] = useState<ArticleSchedule[]>([]);
  const [topic, setTopic] = useState('');
  const [category, setCategory] = useState('');
  const [slug, setSlug] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [keywords, setKeywords] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleSlug, setRescheduleSlug] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);
  const knownStatusesRef = useRef(new Map<string, ArticleSchedule['status']>());
  const refreshArticles = onRefreshArticles ?? NOOP_REFRESH;

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/articles/schedules');
      const result = await response.json();
      if (!response.ok) throw new Error(messageForError(result.error ?? 'تعذر تحميل الجدولة.'));
      const nextSchedules = (result.data ?? []) as ArticleSchedule[];

      if (hasLoadedRef.current) {
        const newlyGenerated = nextSchedules.some((schedule) =>
          schedule.status === 'generated'
          && knownStatusesRef.current.get(schedule.id) !== 'generated',
        );
        if (newlyGenerated) await refreshArticles();
      }

      knownStatusesRef.current = new Map(
        nextSchedules.map((schedule) => [schedule.id, schedule.status]),
      );
      hasLoadedRef.current = true;
      setSchedules(nextSchedules);
      setError(null);
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر تحميل الجدولة.');
    } finally {
      setLoading(false);
    }
  }, [refreshArticles]);

  useEffect(() => {
    void load();
    const intervalId = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(intervalId);
  }, [load]);

  async function createSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const scheduledDate = new Date(scheduledAt);
      if (!scheduledAt || !Number.isFinite(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
        throw new Error('اختر موعداً صحيحاً في المستقبل.');
      }
      const response = await fetch('/api/admin/articles/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: topic.trim(),
          category: category.trim(),
          slug: slug.trim(),
          scheduled_at: scheduledDate.toISOString(),
          keywords: keywords.split(/[،,]/).map((value) => value.trim()).filter(Boolean),
          target_audience: targetAudience.trim() || null,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(messageForError(result.error ?? 'تعذر إنشاء الجدولة.'));

      setTopic('');
      setCategory('');
      setSlug('');
      setScheduledAt('');
      setKeywords('');
      setTargetAudience('');
      setNotice('تمت إضافة موعد التوليد.');
      await load();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر إنشاء الجدولة.');
    } finally {
      setBusy(false);
    }
  }

  async function cancelSchedule(scheduleId: string) {
    if (!window.confirm('إلغاء موعد توليد هذا المقال؟')) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/admin/articles/schedules/${encodeURIComponent(scheduleId)}`, {
        method: 'DELETE',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(messageForError(result.error ?? 'تعذر إلغاء الجدولة.'));
      setNotice('تم إلغاء الموعد.');
      await load();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر إلغاء الجدولة.');
    } finally {
      setBusy(false);
    }
  }

  async function reschedule(scheduleId: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const date = new Date(rescheduleDate);
      if (!rescheduleDate || !Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
        throw new Error('اختر موعداً صحيحاً في المستقبل.');
      }
      const slug = rescheduleSlug.trim();
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('أدخل Slug إنجليزياً صالحاً.');
      const response = await fetch(`/api/admin/articles/schedules/${encodeURIComponent(scheduleId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scheduled_at: date.toISOString(), slug }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(messageForError(result.error ?? 'تعذر إعادة جدولة المقال.'));
      setReschedulingId(null);
      setRescheduleDate('');
      setRescheduleSlug('');
      setNotice('تم تحديث موعد التوليد.');
      await load();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'تعذر إعادة جدولة المقال.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-slate-700 bg-slate-950/50 p-4">
      <h3 className="text-base font-semibold text-white">🗓️ جدولة توليد مقال</h3>
      <p className="mt-1 text-xs text-slate-400">
        يُولّد المقال عند حلول الموعد ويحفظ قيد المراجعة دون نشر. الوقت حسب منطقتك الزمنية ويُخزّن بتوقيت UTC.
      </p>

      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-500/10 p-2 text-sm text-rose-200">{error}</p>}
      {notice && <p role="status" className="mt-3 rounded-lg bg-emerald-500/10 p-2 text-sm text-emerald-200">{notice}</p>}

      <form onSubmit={(event) => void createSchedule(event)} className="mt-4 grid gap-3 md:grid-cols-2">
        <label className="text-xs text-slate-400">
          الموضوع *
          <input required maxLength={500} value={topic} onChange={(event) => setTopic(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
        </label>
        <label className="text-xs text-slate-400">
          الفئة *
          <input required maxLength={60} value={category} onChange={(event) => setCategory(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
        </label>
        <label className="text-xs text-slate-400">
          Slug إنجليزي *
          <input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={150} value={slug} onChange={(event) => setSlug(event.target.value)} dir="ltr" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
        </label>
        <label className="text-xs text-slate-400">
          موعد التوليد *
          <input required type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} min={localDateTimeMin()} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
        </label>
        <label className="text-xs text-slate-400">
          كلمات مفتاحية
          <input value={keywords} onChange={(event) => setKeywords(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
        </label>
        <label className="text-xs text-slate-400">
          الجمهور المستهدف
          <input maxLength={160} value={targetAudience} onChange={(event) => setTargetAudience(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100" />
        </label>
        <div className="md:col-span-2">
          <button type="submit" disabled={busy} className="rounded-full bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
            {busy ? 'جارٍ الحفظ...' : 'جدولة التوليد'}
          </button>
        </div>
      </form>

      <div className="mt-5 border-t border-slate-800 pt-4">
        <h4 className="text-sm font-semibold text-slate-200">المواعيد المجدولة</h4>
        {loading ? (
          <p className="mt-2 text-xs text-slate-500">جارٍ التحميل...</p>
        ) : schedules.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">لا توجد مواعيد بعد.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-800">
            {schedules.map((schedule) => (
              <li key={schedule.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-200">{schedule.topic}</p>
                  <p className="text-xs text-slate-500" dir="ltr">
                    {schedule.slug} · {new Date(schedule.scheduled_at).toLocaleString()}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {articleGenerationScheduleStatusLabel(schedule.status, schedule.locked_at, schedule.article_status)}
                  </p>
                  {schedule.last_error && <p className="mt-1 text-xs text-rose-300">{schedule.last_error}</p>}
                  {schedule.notification_error && (
                    <p className="mt-1 text-xs text-amber-300">تعذر إرسال إشعار المالك: {schedule.notification_error}</p>
                  )}
                  {schedule.generated_article_id
                    && schedule.article_status === 'pending_review'
                    && (
                      <p className="mt-1 text-xs text-emerald-300">تم التوليد — بانتظار المراجعة.</p>
                    )}
                </div>
                  <div className="flex flex-wrap gap-2">
                    {(schedule.status === 'pending' || schedule.status === 'failed')
                      && !schedule.locked_at && !schedule.generated_article_id && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setReschedulingId(schedule.id);
                            setRescheduleDate(toLocalDateTime(schedule.scheduled_at));
                            setRescheduleSlug(schedule.slug);
                          }}
                          className="rounded-full border border-violet-500/40 px-3 py-1 text-xs text-violet-200 hover:bg-violet-500/10 disabled:opacity-50"
                        >
                          إعادة جدولة
                        </button>
                      )}
                    {schedule.status === 'pending' && !schedule.locked_at && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void cancelSchedule(schedule.id)}
                        className="rounded-full border border-rose-500/40 px-3 py-1 text-xs text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        إلغاء الموعد
                      </button>
                    )}
                  </div>
                  {reschedulingId === schedule.id && (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void reschedule(schedule.id);
                      }}
                      className="flex basis-full flex-wrap items-end gap-2"
                    >
                      <label className="text-xs text-slate-400">
                        Slug المقال
                        <input
                          required
                          pattern="[a-z0-9]+(-[a-z0-9]+)*"
                          maxLength={150}
                          value={rescheduleSlug}
                          onChange={(event) => setRescheduleSlug(event.target.value)}
                          dir="ltr"
                          className="mt-1 block rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
                        />
                      </label>
                      <label className="text-xs text-slate-400">
                        الموعد الجديد
                        <input
                          required
                          type="datetime-local"
                          min={localDateTimeMin()}
                          value={rescheduleDate}
                          onChange={(event) => setRescheduleDate(event.target.value)}
                          className="mt-1 block rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-100"
                        />
                      </label>
                      <button type="submit" disabled={busy} className="rounded-full bg-violet-600 px-3 py-2 text-xs text-white disabled:opacity-50">
                        حفظ الموعد
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setReschedulingId(null);
                          setRescheduleDate('');
                          setRescheduleSlug('');
                        }}
                        className="rounded-full border border-slate-600 px-3 py-2 text-xs text-slate-300 disabled:opacity-50"
                      >
                        إلغاء
                      </button>
                    </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
