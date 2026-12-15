import type { Metadata } from 'next';
import Link from 'next/link';
import {
  BarChart3,
  Bot,
  CalendarCheck,
  FileText,
  MessageSquare,
  Receipt,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react';
import Navbar from '@/components/landing/Navbar';
import SaudiConversationDemo from '@/components/landing/SaudiConversationDemo';
import { LandingContentProvider } from '@/components/landing/LandingContent';
import { getAppBaseUrl } from '@/lib/communications/links';
import { saudiCopy } from '@/lib/landing/saudi-copy';

export const metadata: Metadata = {
  title: saudiCopy.seo.title,
  description: saudiCopy.seo.description,
  alternates: { canonical: `${getAppBaseUrl()}/saudi` },
  openGraph: {
    title: saudiCopy.seo.title,
    description: saudiCopy.seo.description,
    url: `${getAppBaseUrl()}/saudi`,
    type: 'website',
    locale: 'ar_SA',
  },
};

const DEMO_HREF = 'mailto:support@ai-receptions.com?subject=%D8%AD%D8%AC%D8%B2%20%D8%B9%D8%B1%D8%B6%20%D8%AA%D9%88%D8%B6%D9%8A%D8%AD%D9%8A%20%D9%84%D9%84%D8%B9%D9%8A%D8%A7%D8%AF%D8%A7%D8%AA%20%D9%81%D9%8A%20%D8%A7%D9%84%D8%B3%D8%B9%D9%88%D8%AF%D9%8A%D8%A9';

const FEATURE_ICONS: LucideIcon[] = [
  Bot,
  ScanLine,
  CalendarCheck,
  Receipt,
  FileText,
  MessageSquare,
  BarChart3,
  ShieldCheck,
];

const medicalOrganizationSchema = {
  '@type': 'MedicalOrganization',
  '@id': `${getAppBaseUrl()}/saudi#organization`,
  name: 'AI-Receptions',
  url: `${getAppBaseUrl()}/saudi`,
  description: saudiCopy.seo.description,
  areaServed: {
    '@type': 'Country',
    name: 'المملكة العربية السعودية',
  },
  address: {
    '@type': 'PostalAddress',
    addressCountry: 'SA',
  },
};

const faqSchema = {
  '@type': 'FAQPage',
  '@id': `${getAppBaseUrl()}/saudi#faq`,
  mainEntity: saudiCopy.faq.items.map((item) => ({
    '@type': 'Question',
    name: item.question,
    acceptedAnswer: {
      '@type': 'Answer',
      text: item.answer,
    },
  })),
};

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [medicalOrganizationSchema, faqSchema],
};

const saudiLandingContent = {
  colors: saudiCopy.colors,
  nav: saudiCopy.nav,
};

export default function SaudiLandingPage() {
  return (
    <LandingContentProvider copy={saudiLandingContent}>
      <Navbar />
      <main className="overflow-hidden bg-[#F7FAF8] text-slate-900" dir="rtl">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
        />

        <section id="hero" aria-labelledby="saudi-hero-title" className="relative isolate overflow-hidden px-4 pb-20 pt-32 sm:px-6 sm:pt-40 lg:px-8 lg:pb-28">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_15%_20%,rgba(16,185,129,0.16),transparent_32%),radial-gradient(circle_at_85%_15%,rgba(234,179,8,0.14),transparent_30%)]" />
          <div className="mx-auto grid max-w-7xl items-center gap-14 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="text-center lg:text-right">
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white/80 px-4 py-2 text-sm font-bold text-emerald-900 shadow-sm">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {saudiCopy.hero.eyebrow}
              </span>
              <h1 id="saudi-hero-title" className="mt-6 text-4xl font-black leading-tight tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
                {saudiCopy.hero.title}{' '}
                <span className="bg-gradient-to-l from-emerald-700 to-green-500 bg-clip-text text-transparent">{saudiCopy.hero.accent}</span>
              </h1>
              <p className="mx-auto mt-6 max-w-2xl text-lg leading-9 text-slate-600 lg:mx-0">
                {saudiCopy.hero.description}
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3 lg:justify-start">
                <Link href="/register" className="inline-flex min-h-12 items-center justify-center rounded-full bg-emerald-700 px-6 py-3 font-bold text-white shadow-lg shadow-emerald-900/15 transition hover:-translate-y-0.5 hover:bg-emerald-800">
                  {saudiCopy.hero.primaryCta}
                </Link>
                <a href={DEMO_HREF} className="inline-flex min-h-12 items-center justify-center rounded-full border border-emerald-800/20 bg-white px-6 py-3 font-bold text-emerald-900 transition hover:border-emerald-700 hover:bg-emerald-50">
                  {saudiCopy.hero.secondaryCta}
                </a>
              </div>
              <div className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm font-medium text-slate-500 lg:justify-start">
                {saudiCopy.hero.trustNotes.map((note) => (
                  <span key={note} className="inline-flex items-center gap-2">
                    <span className="text-emerald-700" aria-hidden="true">✓</span>{note}
                  </span>
                ))}
              </div>
            </div>
            <div className="relative mx-auto w-full max-w-xl">
              <div aria-hidden="true" className="absolute -inset-5 rounded-[2.5rem] bg-gradient-to-br from-emerald-300/45 via-lime-200/30 to-yellow-200/40 blur-2xl" />
              <div className="relative rounded-[2rem] border border-white bg-white/90 p-6 shadow-2xl shadow-emerald-950/10 sm:p-8">
                <div className="flex items-center gap-4 border-b border-slate-100 pb-5">
                  <span className="grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
                    <Stethoscope className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-bold text-slate-900">استقبال عيادتك، طوال اليوم</p>
                    <p className="mt-1 text-sm text-emerald-700">متاح للرد ومتابعة طلبات المرضى</p>
                  </div>
                </div>
                <div className="mt-6 space-y-4">
                  <div className="max-w-[88%] rounded-2xl rounded-tr-sm bg-emerald-700 px-4 py-3 text-sm leading-7 text-white">
                    هلا، ممكن أعرف مواعيدكم؟
                  </div>
                  <div className="mr-auto max-w-[88%] rounded-2xl rounded-tl-sm bg-slate-100 px-4 py-3 text-sm leading-7 text-slate-700">
                    يا هلا! أقدر أساعدك بالمواعيد. تحب أحجز لك أقرب وقت متاح؟
                  </div>
                  <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-emerald-950">
                    <span className="font-bold">طلب حجز جديد</span>
                    <span className="mr-2 text-emerald-800">· متابعة تلقائية من المساعد</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="problem" aria-labelledby="saudi-problem-title" className="bg-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-bold tracking-wide text-emerald-300">{saudiCopy.problem.eyebrow}</p>
              <h2 id="saudi-problem-title" className="mt-3 text-3xl font-black sm:text-4xl">{saudiCopy.problem.title}</h2>
              <p className="mt-4 leading-8 text-slate-300">{saudiCopy.problem.description}</p>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-2">
              <article className="rounded-3xl border border-white/10 bg-white/[0.05] p-7 text-center">
                <p className="text-4xl font-black text-emerald-300 sm:text-5xl">{saudiCopy.problem.missedCalls}</p>
                <p className="mt-3 text-slate-200">{saudiCopy.problem.missedCallsLabel}</p>
              </article>
              <article className="rounded-3xl border border-white/10 bg-white/[0.05] p-7 text-center">
                <p className="text-4xl font-black text-amber-300 sm:text-5xl">{saudiCopy.problem.patientValue}</p>
                <p className="mt-3 text-slate-200">{saudiCopy.problem.patientValueLabel}</p>
              </article>
            </div>
            <p className="mt-5 text-center text-xs text-slate-400">{saudiCopy.problem.note}</p>
          </div>
        </section>

        <section id="solution" aria-labelledby="saudi-solution-title" className="px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="text-center">
              <p className="text-sm font-bold text-emerald-700">{saudiCopy.solution.eyebrow}</p>
              <h2 id="saudi-solution-title" className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">{saudiCopy.solution.title}</h2>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {saudiCopy.solution.steps.map((step) => (
                <article key={step.number} className="rounded-3xl border border-emerald-900/10 bg-white p-7 shadow-sm">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-sm font-black text-emerald-800">{step.number}</span>
                  <h3 className="mt-5 text-xl font-bold text-slate-900">{step.title}</h3>
                  <p className="mt-3 leading-7 text-slate-600">{step.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="features" aria-labelledby="saudi-features-title" className="bg-emerald-950 px-4 py-20 text-white sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="text-center">
              <p className="text-sm font-bold text-emerald-300">{saudiCopy.features.eyebrow}</p>
              <h2 id="saudi-features-title" className="mt-3 text-3xl font-black sm:text-4xl">{saudiCopy.features.title}</h2>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {saudiCopy.features.items.map((feature, index) => {
                const Icon = FEATURE_ICONS[index];
                return (
                  <article key={feature.title} className="rounded-3xl border border-white/10 bg-white/[0.06] p-6 transition hover:-translate-y-1 hover:border-emerald-300/40 hover:bg-white/[0.09]">
                    <Icon className="h-8 w-8 text-emerald-300" aria-hidden="true" />
                    <h3 className="mt-5 font-bold">{feature.title}</h3>
                    <p className="mt-2 text-sm leading-7 text-emerald-50/70">{feature.description}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="conversation" aria-labelledby="saudi-conversation-title" className="px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto mb-10 max-w-3xl text-center">
              <p className="text-sm font-bold text-emerald-700">{saudiCopy.conversation.eyebrow}</p>
              <h2 id="saudi-conversation-title" className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">{saudiCopy.conversation.title}</h2>
              <p className="mt-3 text-slate-600">{saudiCopy.conversation.description}</p>
            </div>
            <SaudiConversationDemo />
          </div>
        </section>

        <section id="pricing" aria-labelledby="saudi-pricing-title" className="bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="text-center">
              <p className="text-sm font-bold text-emerald-700">{saudiCopy.pricing.eyebrow}</p>
              <h2 id="saudi-pricing-title" className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">{saudiCopy.pricing.title}</h2>
              <p className="mt-3 text-slate-600">{saudiCopy.pricing.description}</p>
              <p className="mx-auto mt-5 inline-flex rounded-full border border-amber-300 bg-amber-50 px-5 py-2 text-sm font-bold text-amber-900">{saudiCopy.pricing.foundingOffer}</p>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {saudiCopy.pricing.tiers.map((tier) => (
                <article key={tier.id} className={`relative flex flex-col rounded-3xl border p-7 ${'featured' in tier && tier.featured ? 'border-emerald-600 bg-emerald-50 shadow-xl shadow-emerald-900/10' : 'border-slate-200 bg-white'}`}>
                  {'featured' in tier && tier.featured && (
                    <span className="absolute -top-3 right-6 rounded-full bg-emerald-700 px-4 py-1 text-xs font-bold text-white">الأكثر طلباً</span>
                  )}
                  <h3 className="text-xl font-bold text-slate-900">{tier.name}</h3>
                  <p className="mt-5 text-5xl font-black text-emerald-800">{tier.price}<span className="mr-2 text-sm font-semibold text-slate-500">/ شهرياً</span></p>
                  <p className="mt-3 flex-1 text-sm text-slate-600">{tier.detail}</p>
                  <Link href={`/register?plan=${tier.id}`} className="mt-7 inline-flex min-h-12 items-center justify-center rounded-full bg-emerald-800 px-5 py-3 font-bold text-white transition hover:bg-emerald-900">
                    {saudiCopy.pricing.cta}
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="proof" aria-labelledby="saudi-proof-title" className="px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[1.4fr_0.8fr]">
            <article className="rounded-[2rem] bg-slate-950 p-7 text-white sm:p-10">
              <p className="text-sm font-bold text-emerald-300">{saudiCopy.socialProof.eyebrow}</p>
              <h2 id="saudi-proof-title" className="mt-3 text-2xl font-black sm:text-3xl">{saudiCopy.socialProof.title}</h2>
              <p className="mt-4 max-w-2xl leading-8 text-slate-300">{saudiCopy.socialProof.description}</p>
              <a href="https://amal-x-ray-center.dentairec.com" target="_blank" rel="noreferrer" className="mt-6 inline-flex min-h-11 items-center rounded-full border border-emerald-300/40 px-5 py-2.5 text-sm font-bold text-emerald-200 transition hover:bg-emerald-300/10">
                {saudiCopy.socialProof.linkText} <span className="mr-2" aria-hidden="true">←</span>
              </a>
            </article>
            <article className="flex flex-col justify-center rounded-[2rem] border border-dashed border-emerald-800/25 bg-emerald-50 p-7 sm:p-9">
              <p className="text-4xl" aria-hidden="true">🇸🇦</p>
              <h3 className="mt-5 text-xl font-black text-slate-900">{saudiCopy.socialProof.upcomingTitle}</h3>
              <p className="mt-3 leading-7 text-slate-600">{saudiCopy.socialProof.upcomingDescription}</p>
            </article>
          </div>
        </section>

        <section id="why-saudi" aria-labelledby="saudi-why-title" className="bg-amber-50/70 px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="text-center">
              <p className="text-sm font-bold text-emerald-800">{saudiCopy.whySaudi.eyebrow}</p>
              <h2 id="saudi-why-title" className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">{saudiCopy.whySaudi.title}</h2>
            </div>
            <div className="mt-10 grid gap-5 md:grid-cols-3">
              {saudiCopy.whySaudi.items.map((item, index) => (
                <article key={item.title} className="rounded-3xl border border-amber-900/10 bg-white p-7 shadow-sm">
                  <span className="text-sm font-black text-emerald-700">0{index + 1}</span>
                  <h3 className="mt-4 text-xl font-bold text-slate-900">{item.title}</h3>
                  <p className="mt-3 leading-7 text-slate-600">{item.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="faq" aria-labelledby="saudi-faq-title" className="px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-3xl">
            <h2 id="saudi-faq-title" className="text-center text-3xl font-black text-slate-950 sm:text-4xl">{saudiCopy.faq.title}</h2>
            <div className="mt-9 space-y-3">
              {saudiCopy.faq.items.map((item) => (
                <details key={item.question} className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold text-slate-900">
                    {item.question}
                    <span className="text-xl text-emerald-700 transition group-open:rotate-45" aria-hidden="true">+</span>
                  </summary>
                  <p className="mt-4 leading-7 text-slate-600">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section id="contact" aria-labelledby="saudi-cta-title" className="bg-emerald-950 px-4 py-20 text-white sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-4xl rounded-[2rem] border border-white/10 bg-white/[0.05] px-6 py-12 text-center sm:px-12">
            <p className="text-sm font-bold text-emerald-300">{saudiCopy.finalCta.eyebrow}</p>
            <h2 id="saudi-cta-title" className="mt-3 text-3xl font-black leading-tight sm:text-4xl">{saudiCopy.finalCta.title}</h2>
            <p className="mx-auto mt-4 max-w-2xl leading-8 text-emerald-50/75">{saudiCopy.finalCta.description}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href={DEMO_HREF} className="inline-flex min-h-12 items-center justify-center rounded-full bg-emerald-300 px-6 py-3 font-bold text-emerald-950 transition hover:bg-emerald-200">
                {saudiCopy.finalCta.demoCta}
              </a>
              <Link href="/register" className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/30 px-6 py-3 font-bold text-white transition hover:bg-white/10">
                {saudiCopy.finalCta.trialCta}
              </Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="border-t border-slate-200 bg-white px-4 py-7 text-center text-sm text-slate-500">
        <Link href="/" className="font-bold text-slate-800 hover:text-emerald-800">AI-Receptions</Link>
        <span className="mx-2" aria-hidden="true">·</span>
        <Link href="/privacy" className="hover:text-emerald-800">الخصوصية</Link>
        <p className="mt-3">{saudiCopy.footer}</p>
      </footer>
    </LandingContentProvider>
  );
}
