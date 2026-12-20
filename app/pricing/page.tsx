import type { Metadata } from 'next';
import { LandingContentProvider } from '@/components/landing/LandingContent';
import PricingPageContent from '@/components/landing/PricingPageContent';
import { getLandingPageContent } from '@/lib/services/landingContent';

export const metadata: Metadata = {
  title: 'الأسعار — AI-Receptions',
  description: 'قارن خطط AI-Receptions وأسعار الاشتراك للعيادات ومراكز التصوير الطبي.',
};

export default async function PricingPage() {
  const copy = await getLandingPageContent();
  return (
    <LandingContentProvider copy={copy}>
      <PricingPageContent />
    </LandingContentProvider>
  );
}
