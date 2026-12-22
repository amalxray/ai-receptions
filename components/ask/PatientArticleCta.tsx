'use client';

import Link from 'next/link';
import { trackMarketingEvent } from '@/lib/analytics/marketingEvents';

export default function PatientArticleCta({ articleSlug }: { articleSlug: string }) {
  return (
    <section className="mt-10 rounded-2xl border border-teal-500/30 bg-teal-500/10 p-6">
      <h2 className="text-xl font-bold text-white">تبحث عن طبيب أو مركز أسنان؟</h2>
      <p className="mt-2 text-sm leading-7 text-slate-300">
        استكشف الدليل حسب التخصص والمدينة، ثم راجع صفحة الطبيب أو المنشأة لمعرفة خيارات الحجز المنشورة.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <Link
          href="/discover"
          onClick={() => trackMarketingEvent('patient_discovery_cta_click', { article_slug: articleSlug, destination: 'discover' })}
          className="inline-flex rounded-full bg-teal-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-teal-300"
        >
          استكشف دليل الأطباء والمراكز
        </Link>
        <Link
          href="/ask"
          onClick={() => trackMarketingEvent('patient_discovery_cta_click', { article_slug: articleSlug, destination: 'ask' })}
          className="inline-flex rounded-full border border-teal-300/40 px-5 py-3 text-sm font-bold text-teal-200 transition hover:bg-teal-300/10"
        >
          افتح مساعد سنّي
        </Link>
      </div>
    </section>
  );
}
