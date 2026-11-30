'use client';

import { useEffect, useState } from 'react';
import { format12h } from '@/lib/time/format';
import { useLocale, useTranslations } from 'next-intl';

/**
 * LIVE HOURS BADGE — "مفتوح الآن / مغلق" pill for the public page.
 * Reads /api/public/clinic/hours-status (slug-scoped, public-safe). Renders
 * nothing until data arrives, so SSR output stays stable (no hydration flash).
 */
type HoursStatus = {
  isOpen: boolean;
  todaySchedule: { start: string; end: string } | null;
  nextOpening: { day: string; time: string } | null;
  currentTime: string;
};

export default function HoursStatusBadge({ slug }: { slug: string }) {
  const locale = useLocale();
  const t = useTranslations('publicPage');
  const [status, setStatus] = useState<HoursStatus | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/public/clinic/hours-status?slug=${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (alive && b?.data) setStatus(b.data as HoursStatus);
      })
      .catch(() => {
        /* badge stays hidden on failure — hours table is still visible below */
      });
    return () => {
      alive = false;
    };
  }, [slug]);

  if (!status) return null;

  const formatTime = (time: string) => {
    if (locale !== 'en') return format12h(time);
    const match = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
    if (!match) return time;
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(2000, 0, 1, Number(match[1]), Number(match[2]))));
  };
  const arabicWeekdays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const englishWeekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const nextDayIndex = arabicWeekdays.indexOf(status.nextOpening?.day ?? '');
  const nextDay = locale === 'en' && nextDayIndex >= 0
    ? englishWeekdays[nextDayIndex]
    : status.nextOpening?.day ?? '';

  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      {status.isOpen ? (
        <>
          <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" aria-hidden />
          <span className="font-bold text-emerald-600">{t('openNow')}</span>
          {status.todaySchedule && (
            <span className="text-slate-500" dir="rtl">
              {formatTime(status.todaySchedule.start)} – {formatTime(status.todaySchedule.end)}
            </span>
          )}
        </>
      ) : (
        <>
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-500" aria-hidden />
          <span className="font-bold text-rose-600">{t('closedNow')}</span>
          {status.nextOpening && (
            <span className="text-slate-500">
              {t('opensAt', { day: nextDay, time: formatTime(status.nextOpening.time) })}
            </span>
          )}
        </>
      )}
    </div>
  );
}
