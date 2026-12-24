'use client';

import { useEffect } from 'react';
import {
  attributionFromSearch,
  resolveMarketingAttribution,
  sanitizeMarketingAttribution,
  withMarketingAttribution,
} from '@/lib/analytics/marketingAttribution';
import type { MarketingAttribution } from '@/lib/analytics/marketingAttribution';

const STORAGE_KEY = 'dentairec-marketing-attribution';

function readStoredAttribution(): unknown {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function captureCurrentMarketingAttribution(): MarketingAttribution {
  const search = window.location.search;
  const current = attributionFromSearch(search);
  if (Object.keys(current).length) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Attribution is best-effort when browser storage is unavailable.
    }
  }
  return resolveMarketingAttribution(search, readStoredAttribution());
}

export default function MarketingAnalytics() {
  useEffect(() => {
    captureCurrentMarketingAttribution();

    const handleClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest<HTMLAnchorElement>('a[href]');
      if (!anchor) return;

      const href = anchor.getAttribute('href');
      if (!href) return;
      const attributedHref = withMarketingAttribution(href, window.location.search, readStoredAttribution());
      if (attributedHref !== href) anchor.setAttribute('href', attributedHref);
    };

    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, []);

  return null;
}

export function getStoredMarketingAttribution(): MarketingAttribution {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return sanitizeMarketingAttribution(parsed);
  } catch {
    return {};
  }
}
