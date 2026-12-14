'use client';

import Image from 'next/image';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { FileImage, FileText, ScanLine } from 'lucide-react';
import SmartPatientProfile, {
  type SmartAppointment,
  type SmartPatientData,
} from '@/components/dashboard/patients/SmartPatientProfile';
import arMessages from '@/messages/ar.json';
import dashboardArMessages from '@/messages/dashboard/ar.json';
import type { LandingPageMedia } from '@/lib/landing/imaging-media';

const tabs = ['نظرة عامة', 'بانوراما', 'طبقي CT', 'تقرير', 'خطة علاج'] as const;
type PreviewTab = (typeof tabs)[number];
type PreviewImage = Pick<LandingPageMedia, 'image_url' | 'alt_text' | 'is_active'> | null;
type XrayImage = { src: string; alt: string; isFallback: boolean };

const panoramaFallback: XrayImage = {
  src: '/imaging/imaging_panorama_preview.svg',
  alt: 'محاكاة توضيحية اصطناعية لصورة أشعة بانورامية، وليست صورة تشخيصية',
  isFallback: true,
};

const cbctFallback: XrayImage = {
  src: '/imaging/imaging_cbct_preview.svg',
  alt: 'محاكاة توضيحية اصطناعية لمقطع CBCT، وليست صورة تشخيصية',
  isFallback: true,
};

function resolveXrayImage(media: PreviewImage, fallback: XrayImage): XrayImage {
  if (!media?.is_active || !media.image_url) return fallback;
  return { src: media.image_url, alt: media.alt_text, isFallback: false };
}

function TabPreviewImage({
  media,
  detailed,
}: {
  media: PreviewImage;
  detailed: boolean;
}) {
  if (!media?.is_active || !media.image_url) return null;
  return (
    <figure className={`relative aspect-[16/9] overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 ${detailed ? 'min-h-[280px] sm:min-h-[360px]' : ''}`}>
      <Image
        src={media.image_url}
        alt={media.alt_text}
        fill
        priority={detailed}
        sizes={detailed ? '(max-width: 768px) 100vw, 800px' : '(max-width: 768px) 100vw, 500px'}
        unoptimized
        className="object-contain"
      />
    </figure>
  );
}

const treatmentSteps = [
  { title: 'تنظيف عميق', status: 'مكتمل', statusClass: 'bg-emerald-100 text-emerald-800' },
  { title: 'حشوة ضرس', status: 'قيد التنفيذ', statusClass: 'bg-amber-100 text-amber-900' },
  { title: 'متابعة بعد أسبوعين', status: 'متبقٍ', statusClass: 'bg-slate-200 text-slate-700' },
];

const patient: SmartPatientData = {
  id: 'DR-0082',
  name: 'أحمد سالم',
  status: 'نشط',
  source: 'مركز تصوير',
  created_at: '2026-11-15',
  metadata: {
    date_of_birth: '1992-01-01',
    gender: 'male',
  },
};

const appointments: SmartAppointment[] = [
  {
    id: 'demo-visit-completed',
    service: 'استلام صورة بانوراما',
    appointment_date: '2026-12-08',
    appointment_time: '10:00',
    status: 'completed',
    provider_name: 'د. سارة',
  },
  {
    id: 'demo-visit-follow-up',
    service: 'مراجعة ملف الأشعة',
    appointment_date: '2026-12-12',
    appointment_time: '12:30',
    status: 'in_progress',
    provider_name: 'د. سارة',
  },
  {
    id: 'demo-visit-upcoming',
    service: 'متابعة خطة العلاج',
    appointment_date: '2026-12-17',
    appointment_time: '09:30',
    status: 'confirmed',
    provider_name: 'د. سارة',
  },
  {
    id: 'demo-visit-cancelled',
    service: 'موعد متابعة سابق',
    appointment_date: '2026-12-05',
    appointment_time: '11:00',
    status: 'cancelled',
  },
];

const profileMessages = {
  ...arMessages,
  dashboard: {
    ...arMessages.dashboard,
    ...dashboardArMessages,
  },
};

function XrayIllustration({
  detailed,
  mode,
  image,
}: {
  detailed: boolean;
  mode: 'بانوراما' | 'طبقي CT';
  image: XrayImage;
}) {
  const minHeight = detailed ? 'min-h-[280px] sm:min-h-[360px]' : 'min-h-56';
  return (
    <div
      className={`relative isolate flex ${minHeight} items-center justify-center overflow-hidden rounded-2xl border border-white/10 bg-slate-950`}
    >
      <Image
        src={image.src}
        alt={image.alt}
        fill
        priority={detailed}
        sizes={detailed ? '(max-width: 768px) 100vw, 800px' : '(max-width: 768px) 100vw, 500px'}
        unoptimized
        className="object-contain"
      />
      <span className="absolute bottom-3 right-3 rounded-full border border-white/15 bg-slate-950/75 px-3 py-1 text-[11px] font-semibold text-cyan-100">
        {mode} · {image.isFallback ? 'محاكاة افتراضية' : 'صورة مرفوعة للمعاينة'}
      </span>
    </div>
  );
}

function SmartProfileOverview() {
  const [feedback, setFeedback] = useState<string | null>(null);
  const showActivity = (label: string) => () => setFeedback(`محاكاة تفاعلية — عرض قسم ${label} من ملف أحمد سالم.`);

  return (
    <NextIntlClientProvider locale="ar" messages={profileMessages}>
      <div className="rounded-2xl bg-slate-50 p-2 sm:p-4">
        {feedback && (
          <p role="status" className="mb-3 rounded-xl border border-cyan-200 bg-cyan-50 p-3 text-sm font-semibold text-cyan-900">
            {feedback}
          </p>
        )}
        <SmartPatientProfile
          patient={patient}
          stats={{ visitsCount: 12, filesCount: 5, referralsCount: 2, invoicesCount: 4 }}
          appointments={appointments}
          onOpenVisits={showActivity('الزيارات')}
          onOpenFiles={showActivity('الملفات')}
          onOpenReferrals={showActivity('الإحالات')}
          onOpenInvoices={showActivity('الفواتير')}
          onOpenTimelineDetail={(item) => setFeedback(`محاكاة تفاعلية — ${item.title}`)}
        />
      </div>
    </NextIntlClientProvider>
  );
}

export default function PatientFilePreview({
  detailed = false,
  previewImage = null,
  panoramaPreview = null,
  cbctPreview = null,
  tabImages = {},
}: {
  detailed?: boolean;
  previewImage?: PreviewImage;
  panoramaPreview?: PreviewImage;
  cbctPreview?: PreviewImage;
  tabImages?: Partial<Record<PreviewTab, PreviewImage>>;
}) {
  const [activeTab, setActiveTab] = useState<PreviewTab>('نظرة عامة');
  const idPrefix = detailed ? 'imaging-full' : 'imaging-hero';
  const activeTabImage = tabImages[activeTab];

  return (
    <section
      aria-label="معاينة ملف المريض"
      className={`mx-auto w-full rounded-[1.75rem] border border-slate-200 bg-white p-4 shadow-2xl shadow-slate-900/10 sm:p-6 ${
        detailed ? 'max-w-5xl' : 'max-w-xl'
      }`}
    >
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-semibold text-violet-700">ملف المريض</p>
          <h2 className="mt-1 text-lg font-black text-slate-950">أحمد سالم <span className="text-sm font-semibold text-slate-500">(DR-0082)</span></h2>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
          <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
          آخر مراجعة — اليوم
        </span>
      </div>

      <div className="grid gap-3 py-4 sm:grid-cols-3">
        <div className="rounded-xl bg-slate-50 p-3">
          <span className="text-xs text-slate-500">الاسم</span>
          <p className="mt-1 text-sm font-bold text-slate-900">أحمد سالم</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <span className="text-xs text-slate-500">العمر</span>
          <p className="mt-1 text-sm font-bold text-slate-900">34 سنة</p>
        </div>
        <div className="rounded-xl bg-slate-50 p-3">
          <span className="text-xs text-slate-500">رقم الملف</span>
          <p className="mt-1 text-sm font-bold text-slate-900" dir="ltr">DR-0082</p>
        </div>
      </div>

      <div role="tablist" aria-label="محتوى الملف الطبي" className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {tabs.map((tab, index) => (
          <button
            key={tab}
            id={`${idPrefix}-tab-${index}`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`${idPrefix}-panel`}
            onClick={() => setActiveTab(tab)}
            className={`rounded-xl px-3 py-2.5 text-sm font-bold transition ${
              activeTab === tab
                ? 'bg-gradient-to-l from-violet-700 to-cyan-600 text-white shadow-sm'
                : 'bg-slate-50 text-slate-600 hover:bg-violet-50 hover:text-violet-800'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div
        id={`${idPrefix}-panel`}
        role="tabpanel"
        aria-labelledby={`${idPrefix}-tab-${tabs.indexOf(activeTab)}`}
        className="overflow-hidden rounded-2xl"
      >
        {activeTabImage?.is_active && activeTabImage.image_url ? (
          <TabPreviewImage media={activeTabImage} detailed={detailed} />
        ) : activeTab === 'نظرة عامة' ? (
          <div className="space-y-4">
            {previewImage?.is_active && previewImage.image_url && (
              <figure className="relative h-40 overflow-hidden rounded-xl border border-slate-200 sm:h-56">
                <Image
                  src={previewImage.image_url}
                  alt={previewImage.alt_text}
                  fill
                  priority={detailed}
                  sizes={detailed ? '(max-width: 768px) 100vw, 800px' : '(max-width: 768px) 100vw, 500px'}
                  className="object-cover"
                />
              </figure>
            )}
            <SmartProfileOverview />
          </div>
        ) : activeTab === 'بانوراما' || activeTab === 'طبقي CT' ? (
          <XrayIllustration
            detailed={detailed}
            mode={activeTab}
            image={activeTab === 'بانوراما'
              ? resolveXrayImage(panoramaPreview, panoramaFallback)
              : resolveXrayImage(cbctPreview, cbctFallback)}
          />
        ) : activeTab === 'تقرير' ? (
          <article className={`min-h-56 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-right sm:p-7 ${detailed ? 'sm:min-h-[360px]' : ''}`}>
            <header className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <p className="text-xs font-bold text-violet-700">تقرير تجريبي غير تشخيصي</p>
                <h3 className="mt-1 text-lg font-black text-slate-900">تقرير أشعة بانورامية</h3>
              </div>
              <FileText className="h-8 w-8 shrink-0 text-violet-700" aria-hidden="true" />
            </header>
            <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
              <div className="rounded-xl bg-white p-3">
                <dt className="text-xs text-slate-500">التاريخ</dt>
                <dd className="mt-1 font-bold text-slate-800">14 ديسمبر 2026</dd>
              </div>
              <div className="rounded-xl bg-white p-3">
                <dt className="text-xs text-slate-500">الطبيب</dt>
                <dd className="mt-1 font-bold text-slate-800">د. سارة</dd>
              </div>
            </dl>
            <div className="mt-4 rounded-xl border border-cyan-100 bg-white p-4">
              <h4 className="font-bold text-slate-900">الخلاصة</h4>
              <p className="mt-2 text-sm leading-7 text-slate-700">
                لا يوجد كسر أو تسوس عميق. كثافة العظم طبيعية. لا توجد آفات.
              </p>
            </div>
            <p className="mt-4 text-xs leading-6 text-slate-500">
              هذا نص توضيحي افتراضي، ولا يُعد تشخيصاً طبياً أو بديلاً عن مراجعة الطبيب للصورة.
            </p>
          </article>
        ) : (
          <section className={`min-h-56 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-right sm:p-7 ${detailed ? 'sm:min-h-[360px]' : ''}`}>
            <header className="flex items-center gap-3 border-b border-slate-200 pb-4">
              <FileImage className="h-8 w-8 text-violet-700" aria-hidden="true" />
              <div>
                <h3 className="font-black text-slate-900">خطة علاج تجريبية</h3>
                <p className="mt-1 text-xs text-slate-500">خطوات توضيحية لحالة افتراضية</p>
              </div>
            </header>
            <ol className="mt-4 space-y-3">
              {treatmentSteps.map((step, index) => (
                <li key={step.title} className="flex items-center justify-between gap-3 rounded-xl bg-white p-3">
                  <div className="flex items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-50 text-sm font-black text-violet-700">
                      {index + 1}
                    </span>
                    <span className="text-sm font-bold text-slate-800">{step.title}</span>
                  </div>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${step.statusClass}`}>
                    {step.status}
                  </span>
                </li>
              ))}
            </ol>
            <p className="mt-4 text-xs leading-6 text-slate-500">
              الخطة للعرض فقط، ويحدد الطبيب الخطوات المناسبة بعد التقييم السريري.
            </p>
          </section>
        )}
      </div>
      <p className="mt-3 flex items-center justify-center gap-2 text-center text-xs text-slate-500">
        <ScanLine className="h-4 w-4 text-cyan-700" aria-hidden="true" />
        بيانات المريض تجريبية — الصور للمعاينة فقط وليست للتشخيص
      </p>
    </section>
  );
}
