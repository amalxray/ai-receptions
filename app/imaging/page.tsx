import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowLeft,
  Archive,
  Check,
  HardDrive,
  LockKeyhole,
  MessageSquare,
  Receipt,
  ScanLine,
  ShieldCheck,
  Stethoscope,
  UploadCloud,
  UserRound,
} from 'lucide-react';
import Navbar from '@/components/landing/Navbar';
import { LandingContentProvider } from '@/components/landing/LandingContent';
import { landingCopy } from '@/lib/landing/landing-copy';
import PatientFilePreview from '@/components/imaging/PatientFilePreview';
import {
  createDefaultImagingMedia,
  type LandingPageMedia,
} from '@/lib/landing/imaging-media';
import { getLandingPageMedia } from '@/lib/services/landingPageMedia';
import { logEvent } from '@/lib/server/logging';

export const metadata: Metadata = {
  title: 'إدارة صور الأشعة والملف الطبي | AI-Receptions',
  description: 'أرشفة صور الأشعة البانورامية والطبقية في ملف المريض مع وصول فوري للطبيب.',
};
export const revalidate = 30;

const setupNotes = ['بدون بطاقة', '5 دقائق إعداد', 'إلغاء في أي وقت'];
const imagingNav = {
  ...landingCopy.nav,
  links: landingCopy.nav.links.map((link) => ({
    ...link,
    href: `/${link.href}`,
  })),
};

const problems = [
  {
    icon: '🕐',
    title: 'وقت ضائع',
    description: 'دقائق في كل زيارة تذهب للبحث عن الصورة',
  },
  {
    icon: '📁',
    title: 'ملفات مبعثرة',
    description: 'لا يوجد ملف مريض واحد يجمع كل شيء',
  },
  {
    icon: '🔁',
    title: 'تكرار التصوير',
    description: 'المريض يعيد الأشعة لأن الصورة القديمة ضاعت',
  },
];

const workflow = [
  {
    number: '1',
    icon: UploadCloud,
    title: 'مركز التصوير يرفع الصورة',
    description: 'بانوراما أو CT — تُرفع مباشرة من مركز التصوير إلى المنصة، دون وسيط.',
  },
  {
    number: '2',
    icon: Archive,
    title: 'المنصة تؤرشفها في ملف المريض',
    description: 'الصورة تُربط بملف المريض تلقائياً، مع بياناتها وتقريرها.',
  },
  {
    number: '3',
    icon: Stethoscope,
    title: 'الطبيب يفتحها فوراً',
    description: 'أثناء الفحص، يفتح الطبيب الصورة من ملف المريض — على الحاسوب أو الجوال.',
  },
];

const capabilities = [
  {
    icon: UploadCloud,
    title: 'ربط مباشر مع مراكز الأشعة',
    description: 'الصور تصل من المركز إلى ملف المريض دون خطوات يدوية.',
  },
  {
    icon: ShieldCheck,
    title: 'أرشفة آمنة ومشفّرة',
    description: 'كل صورة محفوظة ومشفّرة، مع نسخ احتياطي يومي.',
  },
  {
    icon: ScanLine,
    title: 'وصول فوري للطبيب',
    description: 'الصورة متاحة أثناء الفحص — لا انتظار، لا بحث.',
  },
  {
    icon: HardDrive,
    title: 'دعم بانوراما وCT',
    description: 'صور بانورامية ومقاطع طبقيّة حتى 2 جيجابايت.',
  },
  {
    icon: UserRound,
    title: 'ملف مريض موحّد',
    description: 'كل شيء في مكان واحد: الصور، التقرير، خطة العلاج.',
  },
  {
    icon: LockKeyhole,
    title: 'عزل بيانات كامل',
    description: 'كل عيادة ترى بياناتها فقط — تشفير وعزل متعدد المستأجرين.',
  },
  {
    icon: Receipt,
    title: 'الفواتير والمدفوعات',
    description: 'أصدر فواتير، سجّل الدفعات (نقدي، بطاقة، تحويل، تأمين)، وتابع الرصيد المتبقي لكل مريض. أرفق ملفات طبية، واطبع وصل استلام من ملف المريض مباشرة.',
  },
  {
    icon: MessageSquare,
    title: 'مراسلة مباشرة بين العيادة والمركز',
    description: 'تواصل مع مركز التصوير داخل المنصة، وأرسل صور الأشعة والملفات مباشرة في المحادثة — دون واتساب أو بريد.',
  },
];

const audiences = [
  {
    icon: Stethoscope,
    title: '🦷 لعيادات الأسنان',
    description: 'استقبل صور الأشعة من أي مركز تصوير، وافتحها في ملف المريض أثناء الفحص. لا مزيد من البحث في واتساب أو البريد.',
  },
  {
    icon: ScanLine,
    title: '🩻 لمراكز التصوير',
    description: 'ارفع الصور مباشرة إلى ملف المريض في عيادة الطبيب المحوِّل. خدمة إضافية تقدمها لعملائك، دون أي عمل يدوي.',
  },
];

const questions = [
  {
    question: 'هل صور الأشعة آمنة؟',
    answer: 'نعم. كل صورة مشفّرة ومحفوظة في ملف المريض، مع نسخ احتياطي يومي وعزل كامل لبيانات كل عيادة.',
  },
  {
    question: 'هل يمكن ربط أكثر من مركز تصوير؟',
    answer: 'نعم. يمكن ربط عدة مراكز تصوير، وكل صورة تُربط بملف المريض الصحيح تلقائياً.',
  },
  {
    question: 'ما الحد الأقصى لحجم الصورة؟',
    answer: 'حتى 2 جيجابايت للصورة الواحدة — يشمل البانوراما ومقاطع CT.',
  },
  {
    question: 'هل الميزة متضمنة في جميع الباقات؟',
    answer: 'نعم. ميزة الأشعة والملف الطبي متضمنة في جميع الباقات (طبيب / عيادة / مركز).',
  },
  {
    question: 'هل تعمل مع تقويم الأسنان؟',
    answer: 'نعم. الصور تُربط بملف المريض بغض النظر عن نوع العلاج — تقويم، جراحة، أو زراعة.',
  },
];

function DemoLink({ children, className }: { children: React.ReactNode; className: string }) {
  return (
    <a
      href="mailto:support@ai-receptions.com?subject=%D8%AD%D8%AC%D8%B2%20%D8%B9%D8%B1%D8%B6%20%D8%AA%D9%88%D8%B6%D9%8A%D8%AD%D9%8A%20%D9%84%D9%85%D9%8A%D8%B2%D8%A9%20%D8%A7%D9%84%D8%A3%D8%B4%D8%B9%D8%A9"
      className={className}
    >
      {children}
    </a>
  );
}

function SetupNotes() {
  return (
    <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-sm font-semibold text-slate-600">
      {setupNotes.map((note) => (
        <span key={note} className="inline-flex items-center gap-1.5">
          <Check className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          {note}
        </span>
      ))}
    </div>
  );
}

function activeImage(media: LandingPageMedia): media is LandingPageMedia & { image_url: string } {
  return media.is_active && Boolean(media.image_url);
}

function HeroProfileIllustration() {
  return (
    <div className="mx-auto w-full max-w-xl overflow-hidden rounded-[1.75rem] border border-white bg-white shadow-2xl shadow-slate-900/10">
      <svg
        viewBox="0 0 720 540"
        role="img"
        aria-label="محاكاة افتراضية لواجهة ملف المريض أحمد سالم"
        className="block h-auto w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="imaging-hero-bg" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#f5f3ff" />
            <stop offset="1" stopColor="#ecfeff" />
          </linearGradient>
          <linearGradient id="imaging-hero-xray" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#164e63" />
            <stop offset="1" stopColor="#172554" />
          </linearGradient>
        </defs>
        <rect width="720" height="540" rx="28" fill="url(#imaging-hero-bg)" />
        <rect x="28" y="28" width="664" height="484" rx="22" fill="#fff" stroke="#e2e8f0" />
        <text x="654" y="70" textAnchor="end" direction="rtl" fontSize="16" fontWeight="700" fill="#6d28d9">ملف المريض</text>
        <text x="654" y="108" textAnchor="end" direction="rtl" fontSize="25" fontWeight="800" fill="#0f172a">أحمد سالم</text>
        <text x="58" y="105" textAnchor="start" fontSize="14" fontWeight="700" fill="#64748b">DR-0082</text>
        <rect x="535" y="122" width="125" height="30" rx="15" fill="#ecfdf5" />
        <circle cx="640" cy="137" r="5" fill="#10b981" />
        <text x="627" y="142" textAnchor="end" direction="rtl" fontSize="12" fontWeight="700" fill="#047857">نشط · اليوم</text>
        <rect x="478" y="169" width="182" height="64" rx="12" fill="#f8fafc" />
        <rect x="269" y="169" width="190" height="64" rx="12" fill="#f8fafc" />
        <rect x="58" y="169" width="193" height="64" rx="12" fill="#f8fafc" />
        <text x="640" y="194" textAnchor="end" direction="rtl" fontSize="12" fill="#64748b">العمر</text>
        <text x="640" y="218" textAnchor="end" direction="rtl" fontSize="16" fontWeight="700" fill="#0f172a">34 سنة</text>
        <text x="439" y="194" textAnchor="end" direction="rtl" fontSize="12" fill="#64748b">المصدر</text>
        <text x="439" y="218" textAnchor="end" direction="rtl" fontSize="16" fontWeight="700" fill="#0f172a">مركز تصوير</text>
        <text x="231" y="194" textAnchor="end" direction="rtl" fontSize="12" fill="#64748b">آخر مراجعة</text>
        <text x="231" y="218" textAnchor="end" direction="rtl" fontSize="16" fontWeight="700" fill="#0f172a">اليوم</text>
        <rect x="58" y="253" width="602" height="40" rx="12" fill="#f1f5f9" />
        <rect x="545" y="257" width="111" height="32" rx="9" fill="#6d28d9" />
        <text x="600" y="278" textAnchor="middle" direction="rtl" fontSize="13" fontWeight="700" fill="#fff">بانوراما</text>
        <text x="471" y="278" textAnchor="middle" direction="rtl" fontSize="13" fontWeight="700" fill="#475569">طبقي CT</text>
        <text x="345" y="278" textAnchor="middle" direction="rtl" fontSize="13" fontWeight="700" fill="#475569">تقرير</text>
        <text x="217" y="278" textAnchor="middle" direction="rtl" fontSize="13" fontWeight="700" fill="#475569">خطة علاج</text>
        <rect x="58" y="311" width="602" height="173" rx="16" fill="url(#imaging-hero-xray)" />
        <path d="M124 400c42-57 105-83 235-83s193 26 235 83c-42 57-105 83-235 83s-193-26-235-83Z" fill="none" stroke="#a5f3fc" strokeOpacity=".7" strokeWidth="3" />
        <path d="M169 400c37-35 93-51 190-51s153 16 190 51c-37 36-93 54-190 54s-153-18-190-54Z" fill="none" stroke="#cffafe" strokeOpacity=".45" strokeWidth="2" />
        <path d="M360 326v147M126 400h468" stroke="#a5f3fc" strokeOpacity=".2" strokeDasharray="5 8" />
        <text x="638" y="466" textAnchor="end" direction="rtl" fontSize="12" fontWeight="700" fill="#cffafe">معاينة توضيحية</text>
      </svg>
    </div>
  );
}

function ProblemIllustration() {
  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-slate-950">
      <svg
        viewBox="0 0 900 340"
        role="img"
        aria-label="رسم يوضح تشتت صور الأشعة بين واتساب والأقراص والبريد"
        className="block h-auto w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="imaging-problem-bg" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#020617" />
            <stop offset="1" stopColor="#2e1065" />
          </linearGradient>
        </defs>
        <rect width="900" height="340" rx="26" fill="url(#imaging-problem-bg)" />
        <rect x="610" y="46" width="230" height="240" rx="20" fill="#10b981" fillOpacity=".12" stroke="#6ee7b7" strokeOpacity=".35" />
        <rect x="335" y="46" width="230" height="240" rx="20" fill="#f59e0b" fillOpacity=".12" stroke="#fcd34d" strokeOpacity=".35" />
        <rect x="60" y="46" width="230" height="240" rx="20" fill="#8b5cf6" fillOpacity=".14" stroke="#c4b5fd" strokeOpacity=".35" />
        <rect x="690" y="77" width="70" height="105" rx="13" fill="none" stroke="#a7f3d0" strokeWidth="5" />
        <path d="M704 103h42M704 116h30" stroke="#a7f3d0" strokeWidth="4" strokeLinecap="round" />
        <circle cx="725" cy="163" r="4" fill="#a7f3d0" />
        <circle cx="450" cy="126" r="57" fill="none" stroke="#fde68a" strokeWidth="5" />
        <circle cx="450" cy="126" r="15" fill="none" stroke="#fde68a" strokeWidth="4" />
        <circle cx="450" cy="126" r="4" fill="#fde68a" />
        <path d="m92 88 83 63 83-63M92 88h166v100H92z" fill="none" stroke="#ddd6fe" strokeWidth="5" strokeLinejoin="round" />
        <text x="725" y="222" textAnchor="middle" direction="rtl" fontSize="20" fontWeight="700" fill="#ecfdf5">واتساب</text>
        <text x="450" y="222" textAnchor="middle" direction="rtl" fontSize="20" fontWeight="700" fill="#fffbeb">قرص CD</text>
        <text x="175" y="222" textAnchor="middle" direction="rtl" fontSize="20" fontWeight="700" fill="#f5f3ff">البريد</text>
        <text x="450" y="316" textAnchor="middle" direction="rtl" fontSize="14" fontWeight="600" fill="#cbd5e1">صور وملفات موزّعة — لا يوجد ملف مريض موحّد</text>
      </svg>
    </div>
  );
}

function WorkflowDiagram() {
  return (
    <div className="overflow-hidden rounded-3xl border border-white/10 bg-white/[0.05] p-3 sm:p-6">
      <svg
        viewBox="0 0 900 220"
        role="img"
        aria-label="مركز التصوير ثم المنصة ثم ملف المريض ثم الطبيب"
        className="block h-auto w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="imaging-diagram-card" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="#172554" />
            <stop offset="1" stopColor="#0f172a" />
          </linearGradient>
        </defs>
        <g fill="url(#imaging-diagram-card)" stroke="#67e8f9" strokeOpacity=".42" strokeWidth="2">
          <rect x="690" y="59" width="190" height="102" rx="18" />
          <rect x="455" y="59" width="190" height="102" rx="18" />
          <rect x="220" y="59" width="190" height="102" rx="18" />
          <rect x="15" y="59" width="165" height="102" rx="18" />
        </g>
        <g fill="#fff" fontSize="18" fontWeight="700" textAnchor="middle" direction="rtl">
          <text x="785" y="119">مركز التصوير</text>
          <text x="550" y="119">المنصة</text>
          <text x="315" y="119">ملف المريض</text>
          <text x="97" y="119">الطبيب</text>
        </g>
        <g fill="none" stroke="#67e8f9" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M686 110h-27m0 0 9-9m-9 9 9 9" />
          <path d="M451 110h-27m0 0 9-9m-9 9 9 9" />
          <path d="M216 110h-27m0 0 9-9m-9 9 9 9" />
        </g>
      </svg>
    </div>
  );
}

function PageMedia({
  media,
  className,
  sizes,
  priority = false,
}: {
  media: LandingPageMedia;
  className: string;
  sizes: string;
  priority?: boolean;
}) {
  if (!activeImage(media)) return null;
  return (
    <Image
      src={media.image_url}
      alt={media.alt_text}
      fill
      sizes={sizes}
      priority={priority}
      className={className}
    />
  );
}

function DefaultAiAnalysisIllustration() {
  return (
    <Image
      src="/imaging/imaging_ai_analysis.svg"
      alt="محاكاة اصطناعية لعلامات مرئية على صورة أشعة — ليست نتيجة فحص حقيقية"
      fill
      sizes="(max-width: 768px) 100vw, 600px"
      unoptimized
      className="object-contain p-3"
    />
  );
}

function CallToAction({ final = false }: { final?: boolean }) {
  return (
    <div className={`relative ${final ? 'text-center' : 'mt-8'}`}>
      {final && (
        <>
          <h2 className="text-3xl font-black leading-tight text-slate-950 sm:text-4xl">
            أضف الأشعة إلى ملف مريضك
          </h2>
          <p className="mx-auto mt-4 max-w-2xl text-lg leading-8 text-slate-600">
            ابدأ اليوم — جرّب المنصة مجاناً 30 يوماً، أو احجز عرضاً توضيحياً مع فريقنا.
          </p>
        </>
      )}
      <div className={`flex flex-col justify-center gap-3 sm:flex-row ${final ? 'mt-8' : ''}`}>
        <DemoLink className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-slate-950 px-7 py-3 font-bold text-white transition hover:bg-slate-800">
          احجز عرضاً توضيحياً <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </DemoLink>
        <Link
          href="/register"
          className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-violet-300 bg-white px-7 py-3 font-bold text-violet-800 transition hover:bg-violet-50"
        >
          جرّب المنصة مجاناً
        </Link>
      </div>
      <SetupNotes />
    </div>
  );
}

export default async function ImagingPage() {
  let pageMedia = createDefaultImagingMedia();
  try {
    pageMedia = await getLandingPageMedia();
  } catch (error) {
    logEvent('landing_imaging_media_fallback', {
      error: error instanceof Error ? error.message : String(error),
    }, 'warn');
  }

  return (
    <LandingContentProvider copy={{ colors: landingCopy.colors, nav: imagingNav }}>
      <Navbar />
      <main className="overflow-hidden bg-[#FAFBFC] text-slate-900">
        <section className="relative isolate px-4 pb-20 pt-32 sm:px-6 sm:pt-40 lg:px-8 lg:pb-28">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_20%_20%,rgba(34,211,238,0.12),transparent_32%),radial-gradient(circle_at_85%_15%,rgba(139,92,246,0.16),transparent_34%)]" />
          <div className="mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="text-center lg:text-start">
              <span className="inline-flex items-center gap-2 rounded-full border border-violet-200 bg-white/80 px-4 py-2 text-sm font-bold text-violet-800 shadow-sm">
                <ScanLine className="h-4 w-4" aria-hidden="true" />
                الأشعة والملف الطبي
              </span>
              <h1 className="mt-6 text-4xl font-black leading-tight tracking-tight text-slate-950 sm:text-5xl lg:text-6xl">
                ملف مريض واحد — كل شيء فيه
              </h1>
              <p className="mx-auto mt-5 max-w-2xl text-lg leading-8 text-slate-600 lg:mx-0">
                صور الأشعة البانورامية والطبقية (DICOM) تُرفع تلقائياً من مركز التصوير إلى ملف المريض، مع وصول فوري للطبيب. لا واتساب، لا أقراص CD، لا صور ضائعة.
              </p>
              <CallToAction />
            </div>
            {activeImage(pageMedia.imaging_hero) ? (
              <figure className="relative aspect-[4/3] overflow-hidden rounded-[1.75rem] border border-white bg-white shadow-2xl shadow-slate-900/10">
                <PageMedia
                  media={pageMedia.imaging_hero}
                  className="object-cover"
                  sizes="(max-width: 768px) 100vw, 560px"
                  priority
                />
              </figure>
            ) : (
              <HeroProfileIllustration />
            )}
          </div>
        </section>

        <section className="bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-bold tracking-wide text-violet-700">المشكلة</p>
              <h2 className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">
                صور الأشعة مشتتة… والطبيب يدفع الثمن
              </h2>
              <p className="mt-5 text-lg leading-8 text-slate-600">
                صورة على واتساب، أخرى في البريد، وأقراص CD تُنسى في الأدراج. الطبيب يضيع وقتاً في البحث عن صورة، والمريض يعيد التصوير لأنه لا يجد ملفه. النتيجة: تشخيص أبطأ، وتجربة مريض سيئة، وتكلفة إضافية على الجميع.
              </p>
            </div>
            <div className="mt-10">
              {activeImage(pageMedia.imaging_problem) ? (
                <div className="relative mx-auto aspect-[16/7] max-w-4xl overflow-hidden rounded-3xl border border-slate-200 bg-slate-100">
                  <PageMedia media={pageMedia.imaging_problem} className="object-cover" sizes="(max-width: 768px) 100vw, 896px" />
                </div>
              ) : (
                <ProblemIllustration />
              )}
            </div>
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {problems.map((problem) => (
                <article key={problem.title} className="rounded-3xl border border-slate-200 bg-[#FAFBFC] p-6">
                  <span className="text-3xl" aria-hidden="true">{problem.icon}</span>
                  <h3 className="mt-4 text-lg font-extrabold text-slate-950">{problem.title}</h3>
                  <p className="mt-2 leading-7 text-slate-600">{problem.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="bg-slate-950 px-4 py-20 text-white sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-bold tracking-wide text-cyan-300">الحل</p>
              <h2 className="mt-3 text-3xl font-black sm:text-4xl">
                من مركز التصوير إلى ملف المريض — تلقائياً
              </h2>
            </div>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              {workflow.map((step) => {
                const Icon = step.icon;
                return (
                  <article key={step.number} className="rounded-3xl border border-white/10 bg-white/[0.05] p-6">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-cyan-300">0{step.number}</span>
                      <Icon className="h-6 w-6 text-violet-300" aria-hidden="true" />
                    </div>
                    <h3 className="mt-5 text-lg font-extrabold">{step.title}</h3>
                    <p className="mt-3 leading-7 text-slate-300">{step.description}</p>
                  </article>
                );
              })}
            </div>
            <div className="mt-8">
              {activeImage(pageMedia.imaging_diagram) ? (
                <div className="relative mx-auto aspect-[16/6] max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-slate-900">
                  <PageMedia media={pageMedia.imaging_diagram} className="object-contain p-4" sizes="(max-width: 768px) 100vw, 1024px" />
                </div>
              ) : (
                <WorkflowDiagram />
              )}
            </div>
          </div>
        </section>

        <section className="px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-bold tracking-wide text-violet-700">المميزات التقنية</p>
              <h2 className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">
                مصمّمة لسير العمل الحقيقي
              </h2>
            </div>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {capabilities.map((capability) => {
                const Icon = capability.icon;
                return (
                  <article key={capability.title} className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-violet-50 text-violet-700">
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </span>
                    <h3 className="mt-5 font-extrabold text-slate-950">{capability.title}</h3>
                    <p className="mt-2 leading-7 text-slate-600">{capability.description}</p>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-24" aria-labelledby="imaging-root-tissue-analysis-title">
          <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
            <div>
              <p className="text-sm font-bold tracking-wide text-violet-700">تحليل بانوراما متخصص</p>
              <h2 id="imaging-root-tissue-analysis-title" className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">
                كشف آفات الجذور والأنسجة الداعمة
              </h2>
              <ul className="mt-6 space-y-3 text-base leading-7 text-slate-700">
                <li>• نموذج رؤية حاسوبية مدرّب على آلاف صور البانوراما، يكشف التهابات الأنسجة الداعمة والآفات الذروية المحيطة بالجذور.</li>
                <li>• يرسم مربعات تحديد حول المناطق المشتبه بها مع نسبة ثقة — لمساعدة الطبيب على التشخيص السريع.</li>
              </ul>
              <article className="mt-6 rounded-2xl border border-violet-200 bg-violet-50 p-5">
                <h3 className="font-extrabold text-violet-950">تحرير مرئي بمساعدة الطبيب</h3>
                <p className="mt-2 text-sm leading-7 text-violet-950">
                  أضف مربعات ودوائر وأسهمًا على مناطق المشكلة، واكتب ملاحظاتك المرئية. الطبيب يشارك في تطوير التحليل — لا يتلقاه فقط.
                </p>
              </article>
              <div className="mt-4 space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-7 text-amber-950">
                <p><strong>إخلاء مسؤولية:</strong> أداة مساعدة آلية، وليست تشخيصاً طبياً معتمداً.</p>
                <p>
                  <strong>سياسة التخزين:</strong> نتائج التحليل تُعرض للمراجعة فقط ولا تُخزَّن. الملاحظات المرئية التي تضيفها تُحفظ لتحسين دقة الأداة. الصورة الأصلية تبقى في ملف المريض.
                </p>
              </div>
            </div>
            <div className="relative aspect-[16/10] overflow-hidden rounded-3xl border border-slate-700 bg-slate-950 shadow-xl shadow-cyan-950/10">
              {activeImage(pageMedia.imaging_ai_analysis) ? (
                <PageMedia
                  media={pageMedia.imaging_ai_analysis}
                  className="object-contain"
                  sizes="(max-width: 768px) 100vw, 600px"
                />
              ) : (
                <DefaultAiAnalysisIllustration />
              )}
            </div>
          </div>
        </section>

        <section className="bg-slate-100 px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-bold tracking-wide text-violet-700">معاينة بصرية (محاكاة)</p>
              <h2 className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">
                هكذا يبدو ملف المريض
              </h2>
            </div>
            <div className="mt-10">
              <PatientFilePreview
                detailed
                previewImage={pageMedia.imaging_preview}
                panoramaPreview={pageMedia.imaging_panorama_preview}
                cbctPreview={pageMedia.imaging_cbct_preview}
                tabImages={{
                  'نظرة عامة': pageMedia.imaging_tab_overview,
                  بانوراما: pageMedia.imaging_tab_panorama,
                  'طبقي CT': pageMedia.imaging_tab_cbct,
                  تقرير: pageMedia.imaging_tab_report,
                  'خطة علاج': pageMedia.imaging_tab_treatment,
                }}
              />
            </div>
            <p className="mt-5 text-center text-sm leading-7 text-slate-600">
              الصورة تُرفع من مركز التصوير مباشرة إلى ملف المريض — دون تدخل يدوي.
            </p>
            <p className="mt-2 text-center text-sm leading-7 text-slate-600">
              بطاقات مالية فورية: إجمالي الفواتير، المدفوع، والرصيد المتبقي — مع إمكانية إصدار فاتورة أو إضافة دفعة أو إرفاق ملف.
            </p>
            <p className="mt-2 text-center text-sm leading-7 text-slate-600">
              المحادثات والملفات المرفقة تُربط بملف المريض — كل شيء في مكان واحد.
            </p>
          </div>
        </section>

        <section className="bg-white px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-6xl">
            <div className="mx-auto max-w-3xl text-center">
              <p className="text-sm font-bold tracking-wide text-violet-700">لمن هذه الميزة؟</p>
              <h2 className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">
                مصمّمة للطرفين — للعيادات ومراكز التصوير
              </h2>
            </div>
            <div className="mt-12 grid gap-5 md:grid-cols-2">
              {audiences.map((audience, index) => {
                const Icon = audience.icon;
                const image = index === 0 ? pageMedia.imaging_for_clinics : pageMedia.imaging_for_centers;
                return (
                  <article key={audience.title} className="overflow-hidden rounded-3xl border border-slate-200 bg-[#FAFBFC] p-0">
                    <div className="relative grid h-36 place-items-center overflow-hidden bg-gradient-to-br from-violet-950 via-slate-900 to-cyan-950">
                      {activeImage(image) ? (
                        <PageMedia media={image} className="object-cover" sizes="(max-width: 768px) 100vw, 600px" />
                      ) : (
                        <span className="text-6xl" aria-hidden="true">{index === 0 ? '🦷' : '🩻'}</span>
                      )}
                    </div>
                    <div className="p-7 sm:p-9">
                      <Icon className="h-8 w-8 text-violet-700" aria-hidden="true" />
                      <h3 className="mt-5 text-xl font-black text-slate-950">{audience.title}</h3>
                      <p className="mt-3 leading-8 text-slate-600">{audience.description}</p>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          <div className="mx-auto max-w-4xl">
            <div className="text-center">
              <p className="text-sm font-bold tracking-wide text-violet-700">الأسئلة الشائعة</p>
              <h2 className="mt-3 text-3xl font-black text-slate-950 sm:text-4xl">
                أسئلة متكررة
              </h2>
            </div>
            <div className="mt-10 space-y-3">
              {questions.map((item) => (
                <details key={item.question} className="group rounded-2xl border border-slate-200 bg-white p-5">
                  <summary className="cursor-pointer list-none font-bold text-slate-950 marker:hidden">
                    <span className="flex items-center justify-between gap-4">
                      {item.question}
                      <span className="text-violet-700 transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                    </span>
                  </summary>
                  <p className="mt-4 leading-8 text-slate-600">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="relative isolate overflow-hidden bg-gradient-to-br from-violet-50 via-white to-cyan-50 px-4 py-20 sm:px-6 lg:px-8 lg:py-24">
          {activeImage(pageMedia.imaging_cta_bg) && (
            <div className="pointer-events-none absolute inset-0 -z-10">
              <PageMedia media={pageMedia.imaging_cta_bg} className="object-cover opacity-15" sizes="100vw" />
            </div>
          )}
          <div className="mx-auto max-w-4xl rounded-[2rem] border border-white bg-white/80 px-6 py-12 shadow-xl shadow-violet-900/5 backdrop-blur sm:px-12">
            <CallToAction final />
          </div>
        </section>
      </main>
      <footer className="border-t border-slate-200 bg-white px-4 py-8 text-center text-sm text-slate-500">
        <Link href="/" className="font-bold text-slate-800 hover:text-violet-700">AI-Receptions</Link>
        <span className="mx-2" aria-hidden="true">·</span>
        <Link href="/privacy" className="hover:text-violet-700">الخصوصية</Link>
      </footer>
    </LandingContentProvider>
  );
}
