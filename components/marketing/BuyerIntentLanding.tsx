import Link from 'next/link';
import BuyerIntentCta from '@/components/marketing/BuyerIntentCta';
import { getAppBaseUrl } from '@/lib/communications/links';
import type { BuyerIntentSolution } from '@/lib/marketing/buyerIntentSolutions';

function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export default function BuyerIntentLanding({
  solution,
}: {
  solution: BuyerIntentSolution;
}) {
  const base = getAppBaseUrl();
  const canonical = `${base}/solutions/${solution.slug}`;
  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'الرئيسية', item: base },
      { '@type': 'ListItem', position: 2, name: 'حلول العيادات', item: `${base}/solutions` },
      { '@type': 'ListItem', position: 3, name: solution.title, item: canonical },
    ],
  };
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: solution.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: { '@type': 'Answer', text: faq.answer },
    })),
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100" dir="rtl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbs) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(faqSchema) }}
      />
      <nav aria-label="مسار التنقل" className="mx-auto max-w-5xl px-4 pt-8 text-sm text-slate-400">
        <Link href="/" className="hover:text-cyan-200">الرئيسية</Link>
        <span className="mx-2">/</span>
        <Link href="/solutions" className="hover:text-cyan-200">حلول العيادات</Link>
      </nav>

      <section className="mx-auto max-w-5xl px-4 pb-14 pt-12 sm:pt-16">
        <p className="text-sm font-bold text-cyan-300">حلول عملية لعيادات الأسنان</p>
        <h1 className="mt-4 max-w-4xl text-3xl font-black leading-tight sm:text-5xl">
          {solution.title}
        </h1>
        <p className="mt-6 max-w-3xl text-lg leading-8 text-slate-300">{solution.intro}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <BuyerIntentCta
            solutionSlug={solution.slug}
            destination="register"
            label="ابدأ التجربة المجانية"
          />
          <BuyerIntentCta
            solutionSlug={solution.slug}
            destination="lead"
            label="اطلب عرضاً توضيحياً"
            variant="secondary"
          />
        </div>
      </section>

      <section className="border-y border-slate-800 bg-slate-900/50">
        <div className="mx-auto grid max-w-5xl gap-8 px-4 py-12 md:grid-cols-2">
          <article>
            <h2 className="text-2xl font-bold">{solution.problemTitle}</h2>
            <p className="mt-4 leading-8 text-slate-300">{solution.problem}</p>
          </article>
          <article>
            <h2 className="text-2xl font-bold">{solution.solutionTitle}</h2>
            <p className="mt-4 leading-8 text-slate-300">{solution.solution}</p>
          </article>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-14">
        <h2 className="text-2xl font-black">ما الذي يقدمه Dentairec فعلياً؟</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {solution.capabilities.map((capability) => (
            <article
              key={capability.title}
              className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5"
            >
              <h3 className="font-bold text-cyan-200">{capability.title}</h3>
              <p className="mt-3 text-sm leading-7 text-slate-300">{capability.description}</p>
            </article>
          ))}
        </div>
        <p className="mt-6 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm leading-7 text-amber-100/90">
          {solution.setupNote}
        </p>
      </section>

      <section className="border-y border-slate-800 bg-slate-900/50">
        <div className="mx-auto max-w-5xl px-4 py-12">
          <h2 className="text-2xl font-black">أسئلة شائعة</h2>
          <div className="mt-5 space-y-3">
            {solution.faqs.map((faq) => (
              <details key={faq.question} className="rounded-xl border border-slate-700 bg-slate-950/60 p-4">
                <summary className="cursor-pointer font-semibold text-slate-100">{faq.question}</summary>
                <p className="mt-3 text-sm leading-7 text-slate-300">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-12">
        <h2 className="text-xl font-bold">اكتشف الحل المرتبط باحتياج عيادتك</h2>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-3">
          {solution.slug !== 'after-hours-reception' ? (
            <Link href="/solutions/after-hours-reception" className="text-cyan-300 underline">
              استقبال استفسارات المرضى بعد الدوام
            </Link>
          ) : null}
          {solution.slug !== 'dental-appointment-booking' ? (
            <Link href="/solutions/dental-appointment-booking" className="text-cyan-300 underline">
              تنظيم حجز مواعيد عيادة الأسنان
            </Link>
          ) : null}
          <Link href="/pricing" className="text-cyan-300 underline">مراجعة الأسعار والخطط</Link>
          <Link href="/discover" className="text-cyan-300 underline">
            أنت مريض؟ استكشف العيادات والمراكز واحجز
          </Link>
        </div>
      </section>
    </main>
  );
}
