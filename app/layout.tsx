import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import { Tajawal } from 'next/font/google';
import Script from 'next/script';
import { headers } from 'next/headers';
import AnalyticsConsent from '@/components/analytics/AnalyticsConsent';
import MarketingAnalytics from '@/components/analytics/MarketingAnalytics';
import { getAppBaseUrl } from '@/lib/communications/links';
import { PLATFORM_VIEWPORT } from '@/lib/services/pwaManifest';
import PublicClinicLocaleProvider from '@/components/public/PublicClinicLocaleProvider';
import './globals.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';


const tajawal = Tajawal({
  subsets: ['arabic'],
  weight: ['400', '500', '700', '800', '900'],
  variable: '--font-tajawal',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(getAppBaseUrl()),
  title: 'AI-Receptions — موظفة الاستقبال الرقمية لعيادتك',
  description: 'مساعد محادثة لعيادات الأسنان يجيب عن استفسارات المرضى وفق معلومات العيادة ويوجه طلبات المواعيد بحسب إعداداتها.',
  // Bing Webmaster verification → renders <meta name="msvalidate.01" content="…">
  // PWA - installable app: web manifest, iOS standalone meta and icons.
  manifest: '/manifest.json',
  applicationName: 'AI-Receptions',
  appleWebApp: { capable: true, title: 'AI-Receptions', statusBarStyle: 'default' },
  icons: {
    icon: [
      { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-64.png', sizes: '64x64', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  openGraph: {
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'AI-Receptions — موظفة الاستقبال الرقمية لعيادتك',
      },
    ],
  },
  formatDetection: { telephone: false },
  verification: {
    other: {
      'msvalidate.01': 'F245B3D50E3DF72EF83E1C005CDB46B2',
      'facebook-domain-verification': '9y4qsfipauvr9qcgibd5ei4r2ez6tf',
    },
  },
};

// #40 — mobile viewport: explicit device-width, no layout-breaking zoom lock
// (maximumScale keeps pinch-zoom accessible), safe-area aware for notched phones.
// PWA per-clinic identity: single-sourced in `lib/services/pwaManifest`
// (PLATFORM_VIEWPORT). The tenant space re-uses it and swaps ONLY `themeColor`
// for the clinic's color, so the two can never drift apart.
export const viewport: Viewport = PLATFORM_VIEWPORT;

/** AEO/GEO — platform-level Organization entity (answer engines + AI crawlers). */
function OrganizationJsonLd() {
  const base = getAppBaseUrl();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'AI-Receptions',
    alternateName: ['Dentairec', 'سنّي'],
    url: base,
    logo: `${base}/icons/icon-512.png`,
    description:
      'منصة موظفة استقبال ذكية للعيادات ومراكز التصوير الطبي في فلسطين والسعودية والإمارات والأردن والكويت — حجز مواعيد تلقائي وإدارة مرضى 24/7.',
    areaServed: [
      { '@type': 'AdministrativeArea', name: 'فلسطين' },
      { '@type': 'AdministrativeArea', name: 'الأردن' },
      { '@type': 'AdministrativeArea', name: 'السعودية' },
      { '@type': 'AdministrativeArea', name: 'الإمارات' },
      { '@type': 'AdministrativeArea', name: 'الكويت' },
    ],
    knowsLanguage: ['ar', 'en'],
  };
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
    />
  );
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = headers().get('x-dentairec-locale') === 'en' ? 'en' : 'ar';

  return (
    <html lang={locale} dir={locale === 'en' ? 'ltr' : 'rtl'} className={tajawal.variable}>
      <head>
        <link id="dynamic-favicon" rel="icon" href="/icons/icon-32.png" />
      </head>
      <body>
        <OrganizationJsonLd />
        {process.env.NEXT_PUBLIC_GA_ID ? (
          <Suspense fallback={null}>
            <AnalyticsConsent gaId={process.env.NEXT_PUBLIC_GA_ID} locale={locale} />
          </Suspense>
        ) : null}
        <MarketingAnalytics />
        <PublicClinicLocaleProvider>
          {children}
        </PublicClinicLocaleProvider>
        {/* PWA - stash `beforeinstallprompt` the moment Chrome fires it. The event
            is never replayed, and the install button lives in a client component
            that attaches its own listener after hydration, so a prompt that
            arrives early would be lost. `usePWAInstall` adopts this copy.
            No preventDefault() here: Chrome's own infobar stays a valid path. */}
        <Script id="pwa-prompt-capture" strategy="beforeInteractive">
          {`window.addEventListener('beforeinstallprompt', function (e) { window.__pwaInstallPrompt = e; });`}
        </Script>
        {/* PWA - register the offline shell worker once per page load. */}
        <Script id="pwa-sw-register" strategy="afterInteractive">
          {`if ('serviceWorker' in navigator) { window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); }); }`}
        </Script>
      </body>
    </html>
  );
}
