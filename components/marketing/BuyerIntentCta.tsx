'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { buyerIntentHref } from '@/lib/marketing/buyerIntentSolutions';
import { trackMarketingEvent } from '@/lib/analytics/marketingEvents';
import {
  isFreeAcquisitionSource,
  withMarketingAttribution,
} from '@/lib/analytics/marketingAttribution';
import { captureCurrentMarketingAttribution } from '@/components/analytics/MarketingAnalytics';

export default function BuyerIntentCta({
  solutionSlug,
  destination,
  label,
  variant = 'primary',
}: {
  solutionSlug: string;
  destination: 'register' | 'lead';
  label: string;
  variant?: 'primary' | 'secondary';
}) {
  const [href, setHref] = useState(buyerIntentHref(solutionSlug, destination));
  useEffect(() => {
    const attribution = captureCurrentMarketingAttribution();
    const source = isFreeAcquisitionSource(attribution.source)
      ? attribution.source
      : 'buyer_intent';
    setHref(withMarketingAttribution(
      buyerIntentHref(solutionSlug, destination, source),
      window.location.search,
      attribution,
    ));
  }, [solutionSlug, destination]);
  return (
    <Link
      href={href}
      onClick={() =>
        trackMarketingEvent('buyer_intent_cta_click', {
          solution: solutionSlug,
          destination,
        })
      }
      className={
        variant === 'primary'
          ? 'inline-flex items-center justify-center rounded-full bg-cyan-400 px-6 py-3 font-bold text-slate-950 transition hover:bg-cyan-300'
          : 'inline-flex items-center justify-center rounded-full border border-slate-600 px-6 py-3 font-semibold text-slate-100 transition hover:border-cyan-300 hover:text-cyan-200'
      }
    >
      {label}
    </Link>
  );
}
