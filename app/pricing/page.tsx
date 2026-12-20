import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/landing/Navbar';
import PricingSection from '@/components/landing/PricingSection';
import { LandingContentProvider, useLandingCopy } from '@/components/landing/LandingContent';
import { getLandingPageContent } from '@/lib/services/landingContent';

export const metadata: Metadata = {
  title: 'الأسعار — AI-Receptions',
  description: 'قارن خطط AI-Receptions وأسعار الاشتراك للعيادات ومراكز التصوير الطبي.',
};

function PricingFooter() {
  const copy = useLandingCopy();
  return (
    <footer className="border-t border-[#E2E8F0] bg-slate-50 py-12 text-center text-slate-600">
      <div className="mx-auto flex flex-col items-center gap-4 px-4 sm:flex-row sm:justify-between sm:px-6 lg:px-8">
        <div className="flex items-center gap-2 font-heading text-lg font-bold text-slate-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-landing-indigo to-landing-violet text-sm font-black">A</span>
          {copy.brand.name}
        </div>
        <nav className="flex flex-wrap items-center gap-4" aria-label="روابط سريعة">
          <Link href="/login" className="text-sm transition hover:text-slate-900">تسجيل الدخول</Link>
          <Link href="/register" className="text-sm transition hover:text-slate-900">إنشاء حساب</Link>
          <Link href="/terms" className="text-sm transition hover:text-slate-900">شروط الخدمة</Link>
          <Link href="/privacy" className="text-sm transition hover:text-slate-900">الخصوصية</Link>
          <Link href="/refund" className="text-sm transition hover:text-slate-900">سياسة الاسترداد</Link>
          <a href="mailto:support@ai-receptions.com" className="text-sm transition hover:text-slate-900">تواصل معنا</a>
        </nav>
        <p className="text-sm text-slate-500">{copy.footer.copyright}</p>
      </div>
    </footer>
  );
}

export default async function PricingPage() {
  const copy = await getLandingPageContent();
  return (
    <LandingContentProvider copy={copy}>
      <Navbar />
      <main className="bg-landing-bg pt-16 text-landing-text">
        <header className="sr-only">
          <h1>Pricing — الأسعار</h1>
        </header>
        <PricingSection />
      </main>
      <PricingFooter />
    </LandingContentProvider>
  );
}
