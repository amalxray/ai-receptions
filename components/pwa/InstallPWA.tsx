'use client';

import { useCallback, useState } from 'react';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { useLocale, useTranslations } from 'next-intl';

/**
 * "أضف للشاشة" — install button that hides itself forever once the app is
 * installed (see `usePWAInstall` for the detection rules).
 *
 * Variants:
 *  • `inline`   → compact pill for headers / toolbars (/ask, dashboard).
 *  • `floating` → bottom banner with a dismiss ✕ for public pages; it sits
 *                 above the floating chat/WhatsApp bubbles.
 *
 * `appName` is the identity shown to the visitor: the CLINIC's name on a tenant
 * space (`/{slug}`, owned by the page), the platform name everywhere else.
 *
 * iOS has no `beforeinstallprompt`, and Apple allows "Add to Home Screen" in
 * Safari ONLY. Android has the native prompt but only once Chrome's engagement
 * heuristic is satisfied, so both platforms get a permanent button that uses the
 * prompt when one exists and otherwise walks the visitor through their browser's
 * own menu — inside Facebook/Instagram/WhatsApp that walkthrough starts by
 * copying the link, since those webviews offer no install option at all.
 */
export type InstallPWAProps = {
  variant?: 'inline' | 'floating';
  label?: string;
  /** App identity in the banner/instructions (clinic name on tenant pages). */
  appName?: string;
  className?: string;
};

/** Platform fallback — matches the root metadata's `applicationName`. */
const DEFAULT_APP_NAME = 'AI-Receptions';

export default function InstallPWA({
  variant = 'inline',
  label = '📱 أضف للشاشة',
  appName = DEFAULT_APP_NAME,
  className,
}: InstallPWAProps) {
  const locale = useLocale();
  const t = useTranslations('publicPage');
  const {
    mounted,
    shouldShow,
    isIOS,
    isAndroid,
    /** Non-null inside an in-app browser (فيسبوك/إنستغرام/واتساب…). */
    inAppBrowser,
    canPromptNatively,
    install,
    dismiss,
    showManualHelp,
    openManualHelp,
    closeManualHelp,
  } = usePWAInstall();
  const [busy, setBusy] = useState(false);
  const buttonLabel = locale === 'en' ? t('installButton') : label;

  const handleInstall = useCallback(async () => {
    // No native dialog means iOS (never fires) or Android whose engagement
    // heuristic has not been satisfied yet. Both still have a manual
    // "Add to Home Screen" path, so show the matching walkthrough rather than
    // a click that silently does nothing.
    if (!canPromptNatively) {
      openManualHelp();
      return;
    }
    setBusy(true);
    try {
      await install();
    } finally {
      setBusy(false);
    }
  }, [canPromptNatively, install, openManualHelp]);

  if (!mounted || !shouldShow) return null;

  /** iPhone/iPad get the Share-sheet steps; everyone else gets the ⋮ menu. */
  const manualPlatform: 'ios' | 'android' = isIOS && !isAndroid ? 'ios' : 'android';

  const pill = (
    <button
      type="button"
      onClick={handleInstall}
      disabled={busy}
      className={`inline-flex min-h-[40px] touch-manipulation items-center justify-center gap-2 rounded-full border border-emerald-400/40 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-60 ${className ?? ''}`}
    >
      {busy ? (locale === 'en' ? t('installing') : 'جارٍ التثبيت…') : buttonLabel}
    </button>
  );

  if (variant === 'inline') {
    return (
      <>
        {pill}
        {showManualHelp && (
          <ManualInstallHelp
            appName={appName}
            platform={manualPlatform}
            inAppBrowser={inAppBrowser}
            onClose={closeManualHelp}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div
        dir={locale === 'en' ? 'ltr' : 'rtl'}
        className={`fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-emerald-400/30 bg-slate-900/95 p-3 ${locale === 'en' ? 'text-left' : 'text-right'} shadow-2xl shadow-emerald-950/40 backdrop-blur sm:left-auto sm:right-6 ${className ?? ''}`}
      >
        <span aria-hidden className="text-2xl">📱</span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-white">{locale === 'en' ? t('installBannerTitle', { appName }) : `ثبّت «${appName}» على شاشتك`}</p>
          <p className="mt-0.5 truncate text-xs text-slate-300">
            {locale === 'en' ? t('installBannerDescription') : 'وصول أسرع بلمسة واحدة، ويعمل حتى بدون إنترنت.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleInstall}
          disabled={busy}
          className="shrink-0 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? (locale === 'en' ? t('installing') : 'جارٍ…') : buttonLabel}
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label={locale === 'en' ? t('dismissInstall') : 'إخفاء زر التثبيت'}
          className="shrink-0 rounded-full px-2 py-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          ✕
        </button>
      </div>
      {showManualHelp && (
        <ManualInstallHelp
          appName={appName}
          platform={manualPlatform}
          inAppBrowser={inAppBrowser}
          onClose={closeManualHelp}
        />
      )}
    </>
  );
}

/**
 * Manual install walkthrough — the path taken whenever no native dialog exists:
 * iOS (Safari exposes no install API at all) and Android before Chrome releases
 * `beforeinstallprompt` after its engagement heuristic. Both keep the option
 * inside their own browser menu, so the first step is always "open this page in
 * that browser" — inside Facebook/Instagram/WhatsApp there is no menu at all on
 * either OS, which is why the copy-link action exists.
 */
function ManualInstallHelp({
  appName,
  platform,
  inAppBrowser,
  onClose,
}: {
  appName: string;
  /** Which menu the visitor must use: the iOS Share sheet vs. Chrome's ⋮ menu. */
  platform: 'ios' | 'android';
  /** Friendly name of the in-app browser, or null in a real browser. */
  inAppBrowser: string | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  /** Webviews can block the clipboard — a failed copy must not look like success. */
  const copyLink = useCallback(async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      setCopied(false);
    }
  }, []);

  /** iOS keeps install in Safari only; Android's webviews simply have no menu. */
  const isIOSPath = platform === 'ios';
  const browserName = isIOSPath ? 'Safari' : 'Chrome';
  const iosSteps = [
    {
      icon: '🧭',
      title: 'افتح الصفحة في Safari',
      text: inAppBrowser
        ? `أنت داخل ${inAppBrowser}، وهذا التطبيق لا يسمح بالإضافة إلى الشاشة الرئيسية. اضغط زر المشاركة ثم «فتح في Safari»، أو انسخ الرابط والصقه في Safari.`
        : 'إن فتحت الرابط من Chrome أو أي تطبيق آخر على iPhone، افتحه في Safari — فمتصفح iOS لا يسمح بالإضافة إلى الشاشة الرئيسية.',
    },
    {
      icon: '⬆️',
      title: 'اضغط زر المشاركة (Share)',
      text: 'المربّع الذي فيه سهم للأعلى في شريط Safari السفلي، بجانب شريط العنوان.',
    },
    {
      icon: '➕',
      title: 'اختر «إضافة إلى الشاشة الرئيسية»',
      text: 'اسحب قائمة المشاركة للأسفل حتى يظهر الخيار، ثم اضغط عليه.',
    },
    {
      icon: '✅',
      title: 'اضغط «إضافة»',
      text: `ستظهر أيقونة «${appName}» على شاشة هاتفك وتُفتح كتطبيق مستقل بدون شريط المتصفح.`,
    },
  ];

  const androidSteps = [
    {
      icon: '⋮',
      title: `افتح قائمة ${browserName}`,
      text: inAppBrowser
        ? `أنت داخل ${inAppBrowser}، وهذا التطبيق لا يملك زر القائمة ولا خيار التثبيت أصلاً. اضغط «انسخ الرابط» ثم الصقه في ${browserName}، أو استخدم زر المشاركة واختر «فتح في ${browserName}».`
        : 'زر القائمة (ثلاث نقاط) في أعلى شريط العنوان — وفي بعض إصدارات Chrome تجده أسفل الشاشة بجانب شريط العنوان.',
    },
    {
      icon: '📌',
      title: 'اختر «تثبيت التطبيق»',
      text: 'وقد يظهر باسم «إضافة إلى الشاشة الرئيسية» أو «Install app» أو «Add to Home screen» — كلها نفس الشيء.',
    },
    {
      icon: '✅',
      title: 'أكّد الضغط على «تثبيت»',
      text: `ستظهر أيقونة «${appName}» على شاشة هاتفك وتُفتح كتطبيق مستقل بدون شريط المتصفح.`,
    },
  ];

  const steps = isIOSPath ? iosSteps : androidSteps;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`تعليمات تثبيت التطبيق على ${isIOSPath ? 'iPhone' : 'أندرويد'}`}
      className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/70 p-4 backdrop-blur-sm sm:items-center"
    >
      <div dir="rtl" className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-5 text-right shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-white">
              أضف «{appName}» إلى شاشة {isIOSPath ? 'iPhone' : 'هاتفك'}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              {inAppBrowser
                ? `الخيار مخفي في هذا المتصفح — خطوات سريعة من ${browserName}.`
                : `خطوات سريعة من قائمة ${browserName}.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التعليمات"
            className="shrink-0 rounded-full bg-white/5 px-3 py-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
          >
            ✕
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {steps.map((step, i) => (
            <li key={step.title} className="flex items-start gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
              <span className="text-xl" aria-hidden>{step.icon}</span>
              <div>
                <p className="text-sm font-bold text-slate-100">
                  {i + 1}. {step.title}
                </p>
                <p className="mt-0.5 text-xs leading-5 text-slate-400">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-3 rounded-xl bg-amber-500/10 p-3 text-xs leading-5 text-amber-200">
          {isIOSPath
            ? 'ملاحظة: Apple لا تسمح لأي موقع بإظهار نافذة تثبيت تلقائية على iPhone (بخلاف أندرويد)، فالإضافة إلى الشاشة تبقى يدوية من قائمة المشاركة — هذا طبيعي وليس خللًا في الموقع.'
            : 'ملاحظة: Chrome يُظهر خيار التثبيت بعد أن تتصفح الصفحة نحو 30 ثانية وتضغط في مكان منها، وقد لا يعرضه لفترة بعد رفض نافذته سابقًا — إن لم يظهر الخيار فتصفح قليلًا ثم أعد فتح القائمة. هذا شرط من المتصفح وليس خللًا في الموقع.'}
        </p>
        {inAppBrowser && (
          <button
            type="button"
            onClick={copyLink}
            className="mt-3 w-full rounded-full border border-emerald-400/40 bg-emerald-500/10 px-4 py-2.5 text-sm font-bold text-emerald-200 transition hover:border-emerald-400 hover:bg-emerald-500/20"
          >
            {copied
              ? `✅ تم نسخ الرابط — افتحه الآن في ${browserName}`
              : `📋 انسخ الرابط لفتحه في ${browserName}`}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full rounded-full bg-emerald-500 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-400"
        >
          فهمت، شكرًا
        </button>
      </div>
    </div>
  );
}

