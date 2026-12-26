import type { Metadata } from 'next';
import Link from 'next/link';
import BuyerIntentCta from '@/components/marketing/BuyerIntentCta';
import { getAppBaseUrl } from '@/lib/communications/links';
import { BUYER_INTENT_SOLUTIONS } from '@/lib/marketing/buyerIntentSolutions';
import { buildBilingualHreflangLinks } from '@/lib/seo/hreflang';

const base = getAppBaseUrl();
export const metadata: Metadata = {
  title: 'استقبال ذكي وحجز مواعيد لعيادات الأسنان | Dentairec',
  description:
    'لأصحاب عيادات الأسنان: محادثة ويب تعتمد على معلومات العيادة المنشورة لتنظيم استفسارات المرضى وطلبات المواعيد. لا يشمل Dentairec استقبال المكالمات الهاتفية.',
  alternates: {
    canonical: `${base}/solutions`,
    languages: buildBilingualHreflangLinks(`${base}/solutions`, `${base}/en/solutions`),
  },
  openGraph: {
    url: `${base}/solutions`,
    title: 'استقبال ذكي وحجز مواعيد لعيادات الأسنان | Dentairec',
    description: 'محادثة ويب تعتمد على معلومات العيادة المنشورة لتنظيم استفسارات المرضى وطلبات المواعيد.',
    type: 'website',
    images: [`${base}/og-image.png`],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'استقبال ذكي وحجز مواعيد لعيادات الأسنان | Dentairec',
    description: 'محادثة ويب تعتمد على معلومات العيادة المنشورة لتنظيم استفسارات المرضى وطلبات المواعيد.',
    images: [`${base}/og-image.png`],
  },
};

export default function BuyerIntentSolutionsPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-slate-100" dir="rtl">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-bold text-cyan-300">Dentairec لعيادات الأسنان</p>
        <h1 className="mt-4 max-w-4xl text-3xl font-black leading-tight sm:text-5xl">
          استقبال ذكي وحجز مواعيد عبر المحادثة لعيادات الأسنان
        </h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 text-slate-300">
          إذا كنت تبحث عن برنامج يساعد فريق العيادة على تنظيم استفسارات المرضى وطلبات المواعيد،
        تعرّف على مساعد المحادثة عبر صفحة الويب الذي يعتمد على معلومات العيادة وإعداداتها.
          يحقق مسار الحجز التوفر ويمنع تعارض الفترة الزمنية، ويصدر تأكيداً نهائياً عند اكتمال الحجز.
          لا يستقبل Dentairec المكالمات الهاتفية.
        </p>

        <div className="mt-8 flex flex-wrap gap-3">
          <BuyerIntentCta
            solutionSlug="solutions-overview"
            destination="register"
            label="ابدأ التجربة المجانية"
          />
          <BuyerIntentCta
            solutionSlug="solutions-overview"
            destination="lead"
            label="اطلب عرضاً توضيحياً"
            variant="secondary"
          />
          <Link
            href="/demo?source=buyer_intent&utm_content=solutions-overview"
            className="inline-flex items-center justify-center rounded-full border border-cyan-400/40 px-6 py-3 font-semibold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-400/10"
          >
            شاهد العرض التجريبي
          </Link>
          <Link
            href="/pricing"
            className="inline-flex items-center justify-center rounded-full border border-slate-600 px-6 py-3 font-semibold text-slate-100 transition hover:border-cyan-300 hover:text-cyan-200"
          >
            راجع الأسعار والخطط
          </Link>
          <Link
            href="/discover"
            className="inline-flex items-center justify-center rounded-full border border-slate-600 px-6 py-3 font-semibold text-slate-100 transition hover:border-cyan-300 hover:text-cyan-200"
          >
            ابحث عن عيادة أو مركز حجز
          </Link>
        </div>

        <section className="mt-12 grid gap-5 md:grid-cols-2" aria-label="حلول حسب المشكلة">
          {BUYER_INTENT_SOLUTIONS.map((solution) => (
            <article key={solution.slug} className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6">
              <h2 className="text-xl font-bold">{solution.title}</h2>
              <p className="mt-3 text-sm leading-7 text-slate-300">{solution.intro}</p>
              <Link
                href={`/solutions/${solution.slug}`}
                className="mt-5 inline-flex font-semibold text-cyan-300 underline underline-offset-4"
              >
                اقرأ عن الحل
              </Link>
            </article>
          ))}
        </section>
      </div>
    </main>
  );
}
