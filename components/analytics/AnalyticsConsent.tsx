'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import {
  hasAnalyticsConsent,
  readAnalyticsConsent,
  saveAnalyticsConsent,
  type AnalyticsConsent as AnalyticsConsentValue,
} from '@/lib/analytics/ga4SessionId';

const GA_SCRIPT_ID = 'dentairec-ga4-script';
const PAGE_QUERY_ALLOWLIST = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'source',
  'plan',
] as const;

type Props = {
  gaId: string;
  locale: string;
};

type Ga4Window = Window & {
  dataLayer?: object[];
  gtag?: (...args: unknown[]) => void;
  google_tag_manager?: unknown;
};

function safePagePath(pathname: string, search: string): string {
  const incoming = new URLSearchParams(search);
  const safe = new URLSearchParams();
  for (const key of PAGE_QUERY_ALLOWLIST) {
    for (const value of incoming.getAll(key)) {
      safe.append(key, value);
    }
  }
  const query = safe.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export default function AnalyticsConsent({ gaId, locale }: Props) {
  const [consent, setConsent] = useState<AnalyticsConsentValue>('unknown');
  const [tagLoaded, setTagLoaded] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const cleanupRef = useRef<(() => void) | null>(null);
  const lastPageViewRef = useRef<string | null>(null);
  const isEnglish = locale === 'en';
  const pathname = usePathname() ?? '/';
  const search = useSearchParams().toString();
  const pagePath = safePagePath(pathname, search);

  const startAnalytics = useCallback(() => {
    if (cleanupRef.current || !hasAnalyticsConsent()) return;
    const browserWindow = window as Ga4Window;
    const dataLayer = browserWindow.dataLayer ?? [];
    browserWindow.dataLayer = dataLayer;
    const gtag = function gtag(..._args: unknown[]) {
      if (hasAnalyticsConsent()) dataLayer.push(arguments);
    };
    browserWindow.gtag = gtag;
    gtag('js', new Date());
    gtag('config', gaId, { send_page_view: false });

    let active = true;
    const script = document.createElement('script');
    script.id = GA_SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    const onLoad = () => {
      if (active) setLoadError(false);
    };
    const onError = () => {
      if (!active) return;
      setLoadError(true);
      console.error('Dentairec GA4 script failed to load');
    };
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onError);
    document.head.appendChild(script);

    const cleanup = () => {
      active = false;
      script.removeEventListener('load', onLoad);
      script.removeEventListener('error', onError);
      script.remove();
      dataLayer.length = 0;
      if (browserWindow.gtag === gtag) delete browserWindow.gtag;
      if (browserWindow.dataLayer === dataLayer) delete browserWindow.dataLayer;
    };
    cleanupRef.current = cleanup;
    setLoadError(false);
  }, [gaId]);

  const stopAnalytics = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    lastPageViewRef.current = null;
  }, []);

  useEffect(() => {
    const savedConsent = readAnalyticsConsent();
    setConsent(savedConsent);
    if (savedConsent === 'granted') {
      setTagLoaded(true);
      startAnalytics();
    }
  }, [startAnalytics]);

  useEffect(() => {
    if (!tagLoaded) return;
    startAnalytics();
    return () => {
      stopAnalytics();
    };
  }, [startAnalytics, stopAnalytics, tagLoaded]);

  useEffect(() => {
    if (!tagLoaded || !hasAnalyticsConsent()) return;
    if (lastPageViewRef.current === null) {
      lastPageViewRef.current = pagePath;
      return;
    }
    if (lastPageViewRef.current === pagePath) return;
    const gtag = (window as Ga4Window).gtag;
    if (typeof gtag !== 'function') return;

    lastPageViewRef.current = pagePath;
    gtag('event', 'page_view', {
      page_title: document.title,
      page_location: `${window.location.origin}${pagePath}`,
      page_path: pagePath,
    });
  }, [pagePath, tagLoaded]);

  function choose(value: 'granted' | 'denied') {
    if (!saveAnalyticsConsent(value)) {
      setStorageError(true);
      return;
    }
    setStorageError(false);
    if (value === 'denied') {
      stopAnalytics();
      setTagLoaded(false);
    }
    setConsent(value);
    if (value === 'granted') {
      setLoadError(false);
      if ((window as Ga4Window).google_tag_manager) {
        window.location.reload();
        return;
      }
      startAnalytics();
      setTagLoaded(true);
    }
  }

  function openSettings() {
    if (!saveAnalyticsConsent('denied')) {
      setStorageError(true);
      return;
    }
    stopAnalytics();
    setTagLoaded(false);
    setStorageError(false);
    setConsent('unknown');
  }

  return (
    <>
      {consent === 'unknown' ? (
        <aside
          aria-labelledby="analytics-consent-title"
          className="fixed inset-x-3 bottom-3 z-[100] mx-auto max-w-3xl rounded-2xl border border-slate-700 bg-slate-950 p-4 text-slate-100 shadow-2xl sm:inset-x-6 sm:flex sm:items-center sm:gap-5 sm:p-5"
          dir={isEnglish ? 'ltr' : 'rtl'}
        >
          <div className="min-w-0 flex-1">
            <h2 id="analytics-consent-title" className="text-sm font-semibold">
              {isEnglish ? 'Analytics preferences' : 'تفضيلات التحليلات'}
            </h2>
            <p className="mt-1 text-xs leading-5 text-slate-300">
              {isEnglish
                ? 'Allow Google Analytics to measure site visits and improve Dentairec. Analytics is off unless you opt in.'
                : 'اسمح باستخدام Google Analytics لقياس زيارات الموقع وتحسين Dentairec. التحليلات متوقفة ما لم توافق.'}
            </p>
            {storageError ? (
              <p role="alert" className="mt-1 text-xs text-amber-300">
                {isEnglish
                  ? 'Your choice could not be saved in this browser.'
                  : 'تعذر حفظ اختيارك في هذا المتصفح.'}
              </p>
            ) : null}
          </div>
          <div className="mt-3 flex shrink-0 gap-2 sm:mt-0">
            <button
              type="button"
              onClick={() => choose('denied')}
              className="rounded-xl border border-slate-600 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              {isEnglish ? 'Decline' : 'رفض'}
            </button>
            <button
              type="button"
              onClick={() => choose('granted')}
              className="rounded-xl bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              {isEnglish ? 'Allow analytics' : 'السماح بالتحليلات'}
            </button>
          </div>
        </aside>
      ) : null}
      {consent !== 'unknown' ? (
        <>
          {loadError ? (
            <p role="alert" className="fixed bottom-12 end-2 z-[90] rounded-lg bg-amber-950 px-3 py-2 text-xs text-amber-100">
              {isEnglish ? 'Google Analytics could not be loaded.' : 'تعذر تحميل Google Analytics.'}
            </p>
          ) : null}
          <button
            type="button"
            onClick={openSettings}
            className="fixed bottom-2 end-2 z-[90] rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-[10px] text-slate-300 shadow-lg hover:text-white"
          >
            {isEnglish ? 'Analytics settings' : 'إعدادات التحليلات'}
          </button>
        </>
      ) : null}
    </>
  );
}
