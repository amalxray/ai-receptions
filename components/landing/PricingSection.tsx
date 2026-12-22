'use client';

import { useReducedMotion } from 'framer-motion';
import Link from 'next/link';
import { BlurFade } from '@/components/ui/blur-fade';
import { Magnetic } from '@/components/ui/magnetic';
import { ShineBorder } from '@/components/ui/shine-border';
import { useLandingCopy } from '@/components/landing/LandingContent';
import { trackMarketingEvent } from '@/lib/analytics/marketingEvents';
import { pricingRegistrationHref } from '@/lib/analytics/registrationFlow';

type TierId = 'basic' | 'advanced' | 'center';

type PricingTier = {
  id: TierId;
  title: string;
  monthly: string;
  note: string;
  features: string[];
  highlighted: boolean;
  buttonText: string;
};

export default function PricingSection() {
  const copy = useLandingCopy();
  const pricing = copy.pricing;
  const reducedMotion = useReducedMotion();
  const tiers = pricing.tiers as PricingTier[];

  return (
    <section id="pricing" className="relative overflow-hidden bg-[#FAFBFC] py-24">
      <div aria-hidden="true" className="pointer-events-none absolute -left-20 top-10 h-80 w-80 rounded-full bg-[#D4AF37]/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 bottom-10 h-80 w-80 rounded-full bg-[#4F46E5]/15 blur-3xl" />
      <div className="mx-auto max-w-6xl px-4">
        <BlurFade inView>
          <div className="mb-10 text-center">
            <span className="mb-4 inline-flex animate-pulse rounded-full border border-amber-300/70 bg-amber-50 px-4 py-1 text-sm font-black text-amber-700 motion-reduce:animate-none">
              ✦ {pricing.trialNote}
            </span>
            <h2 className="text-3xl font-black text-slate-900 md:text-5xl">{pricing.title}</h2>
            <p className="mx-auto mt-3 max-w-2xl text-lg text-slate-600">{pricing.trialDescription}</p>
          </div>
        </BlurFade>

        <div className="grid gap-8 md:grid-cols-3">
          {tiers.map((tier, index) => {
            return (
              <BlurFade key={tier.id} delay={reducedMotion ? 0 : index * 0.08} inView className="h-full">
                <div
                  className={`relative flex h-full flex-col overflow-hidden rounded-3xl border bg-white p-8 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl motion-reduce:transform-none motion-reduce:transition-none ${tier.highlighted ? 'ring-2 shadow-[0_0_40px_-10px_rgba(212,175,55,0.6)]' : 'border-[#E2E8F0]'}`}
                  style={tier.highlighted ? { borderColor: '#D4AF37', boxShadow: '0 0 40px -10px rgba(212,175,55,0.6)' } : undefined}
                >
                  <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1" style={{ background: index === 1 ? 'linear-gradient(90deg, #D4AF37, #4F46E5)' : index === 2 ? '#4F46E5' : '#D4AF37' }} />
                  {tier.highlighted && (
                    <>
                      <ShineBorder borderWidth={2} duration={12} shineColor={['#D4AF37', '#4F46E5', '#10B981']} />
                      <div className="absolute left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-gradient-to-l from-[#D4AF37] to-amber-500 px-4 py-1 text-sm font-black text-slate-950">حتى 3 أطباء</div>
                    </>
                  )}

                  <div className="mb-6 mt-10">
                    <h3 className="mb-2 text-2xl font-bold text-slate-900">{tier.title}</h3>
                    <div className="flex items-end gap-3">
                      <span className="text-5xl font-black text-emerald-600">{tier.monthly}</span>
                      <span className="mb-1 text-sm text-slate-500">/شهر</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">{tier.note}</p>
                  </div>

                  <ul className="mb-8 flex-1 space-y-3">
                    {tier.features.map((feature, featureIndex) => (
                      <li key={`${tier.id}-${featureIndex}`} className="flex items-start gap-3 text-slate-700">
                        <span className="font-black text-emerald-600">✓</span>
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>

                  <Magnetic>
                    <Link
                      href={pricingRegistrationHref(tier.id)}
                      onClick={() => trackMarketingEvent('pricing_plan_click', { plan_id: tier.id })}
                      className="relative block overflow-hidden rounded-full bg-gradient-to-l from-[#D4AF37] to-[#4F46E5] px-6 py-4 text-center text-lg font-black text-white transition hover:scale-[1.02] hover:shadow-[0_0_24px_rgba(79,70,229,0.3)] motion-reduce:transform-none"
                    >
                      <span aria-hidden className="pointer-events-none absolute inset-0 -translate-x-full bg-white/25" style={{ animation: tier.highlighted ? 'pricing-shimmer 2.8s linear infinite' : undefined }} />
                      <span className="relative">{tier.buttonText || 'ابدأ التجربة المجانية'}</span>
                    </Link>
                  </Magnetic>
                </div>
              </BlurFade>
            );
          })}
        </div>

        <BlurFade inView delay={0.2}>
          <p className="mt-10 text-center text-sm text-slate-600">
            {pricing.footerText}{' '}
            <Link href="/register" className="font-semibold text-indigo-700 underline hover:text-slate-900">{pricing.footerLinkText}</Link>
          </p>
        </BlurFade>
      </div>
      <style jsx global>{`@keyframes pricing-shimmer { 0% { transform: translateX(120%); } 100% { transform: translateX(-120%); } }`}</style>
    </section>
  );
}
