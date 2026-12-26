'use client';

import { useEffect, useState } from 'react';
import { GoogleAnalytics } from '@next/third-parties/google';
import {
  readAnalyticsConsent,
  saveAnalyticsConsent,
  updateGoogleAnalyticsConsent,
  type AnalyticsConsent as AnalyticsConsentValue,
} from '@/lib/analytics/ga4SessionId';

type Props = {
  gaId: string;
  locale: string;
};

export default function AnalyticsConsent({ gaId, locale }: Props) {
  const [consent, setConsent] = useState<AnalyticsConsentValue>('unknown');
  const [tagLoaded, setTagLoaded] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const isEnglish = locale === 'en';

  useEffect(() => {
    const savedConsent = readAnalyticsConsent();
    setConsent(savedConsent);
    setTagLoaded(savedConsent === 'granted');
  }, []);

  function choose(value: 'granted' | 'denied') {
    if (!saveAnalyticsConsent(value)) {
      setStorageError(true);
      return;
    }
    setStorageError(false);
    if (tagLoaded) updateGoogleAnalyticsConsent(value);
    setConsent(value);
    if (value === 'granted') setTagLoaded(true);
  }

  function openSettings() {
    if (!saveAnalyticsConsent('denied')) {
      setStorageError(true);
      return;
    }
    if (tagLoaded) updateGoogleAnalyticsConsent('denied');
    setStorageError(false);
    setConsent('unknown');
  }

  return (
    <>
      {tagLoaded ? <GoogleAnalytics gaId={gaId} /> : null}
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
        <button
          type="button"
          onClick={openSettings}
          className="fixed bottom-2 end-2 z-[90] rounded-full border border-slate-700 bg-slate-900/90 px-3 py-1.5 text-[10px] text-slate-300 shadow-lg hover:text-white"
        >
          {isEnglish ? 'Analytics settings' : 'إعدادات التحليلات'}
        </button>
      ) : null}
    </>
  );
}
