'use client';

import Link from 'next/link';
import { trackMarketingEvent } from '@/lib/analytics/marketingEvents';

export default function CommercialArticleCta({ articleSlug }: { articleSlug: string }) {
  return (
    <section className="mt-10 rounded-2xl border border-cyan-500/30 bg-cyan-500/10 p-6">
      <h2 className="text-xl font-bold text-white">هل تدير عيادة أسنان؟</h2>
      <p className="mt-2 text-sm leading-7 text-slate-300">
        تعرّف على استقبال Dentairec الذكي وتجربة المنصة في عيادتك.
      </p>
      <Link
        href="/register?source=ask_article"
        onClick={() => trackMarketingEvent('commercial_article_cta_click', { article_slug: articleSlug })}
        className="mt-4 inline-flex rounded-full bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-cyan-300"
      >
        ابدأ تجربة العيادة
      </Link>
    </section>
  );
}
